"""Per-account RTSP camera management and MediaMTX stream provisioning.

Sharing routes live in ``cameras_shares.py`` and shared helpers in
``cameras_shared.py``; this module keeps the core CRUD, probe, activate and
playback endpoints and mounts the share sub-router so public paths stay intact.
"""

import asyncio
import logging
import secrets
from datetime import datetime

from fastapi import APIRouter, HTTPException, Query, Request, status
from sqlalchemy import select

from app.api.v1.endpoints import cameras_shares
from app.api.v1.endpoints.cameras_shared import (
    CameraUserDep,
    DbDep,
    _BANGKOK,
    _MAX_CAMERAS_PER_USER,
    _has_connection_update,
    _mark_share_notification_read,
    _merge_camera_rtsp_url,
    _playback_window,
    _resolve_and_validate_rtsp,
    _to_response,
)
from app.core.rate_limit import limiter
from app.core.secret_box import decrypt_secret, encrypt_secret
from app.models.user_camera import UserCamera
from app.schemas.camera import (
    CameraCreateRequest,
    CameraProbeRequest,
    CameraProbeResponse,
    CameraUpdateRequest,
)
from app.services.cctv_service import (
    build_loopback_rtsp_url,
    build_playback_url,
    delete_mediamtx_path,
    invalidate_mediamtx_cache,
    list_playback_segments,
    mask_rtsp_host,
    mediamtx_configured,
    probe_rtsp_stream,
    sync_mediamtx_path,
)
from app.services.web_push_service import send_web_push_to_user
from app.services.ws_bus import broadcast_bus

router = APIRouter()
logger = logging.getLogger(__name__)

# Re-exported for callers/tests that patch or import from this module.
__all__ = [
    "router",
    "_playback_window",
    "probe_rtsp_stream",
    "sync_mediamtx_path",
    "delete_mediamtx_path",
    "list_playback_segments",
    "broadcast_bus",
    "send_web_push_to_user",
]


@router.get("", response_model=dict)
@limiter.limit("120/minute")
async def list_cameras(request: Request, current_user: CameraUserDep, db: DbDep):
    """List the signed-in user's cameras; a pending share is not one yet."""
    result = await db.execute(
        select(UserCamera)
        .where(UserCamera.user_id == current_user.id, UserCamera.status == "active")
        .order_by(UserCamera.id.asc())
    )
    rows = result.scalars().all()
    return {
        "data": {
            "cameras": [_to_response(cam) for cam in rows],
            "mediamtx_configured": mediamtx_configured(),
        }
    }


@router.post("/probe", response_model=dict)
@limiter.limit("10/minute")
async def probe_camera(
    payload: CameraProbeRequest,
    request: Request,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Test RTSP connectivity, credentials, and codec without saving.

    Rate-limited: each call opens a socket to an arbitrary public host, so an
    unthrottled endpoint is a port scanner that happens to return JSON.
    """
    _ = request
    if payload.camera_id is not None:
        result = await db.execute(
            select(UserCamera).where(
                UserCamera.id == payload.camera_id,
                UserCamera.user_id == current_user.id,
                UserCamera.status == "active",
            )
        )
        camera = result.scalar_one_or_none()
        if camera is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบกล้องนี้")
        if camera.shared_by_name:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="กล้องที่ถูกแชร์แก้ไขไม่ได้ แสดงข้อมูลทั่วไปเท่านั้น",
            )
        existing_rtsp = decrypt_secret(camera.rtsp_url_encrypted)
        rtsp_url = await _merge_camera_rtsp_url(existing_rtsp, payload)
    else:
        rtsp_url = await _resolve_and_validate_rtsp(payload)
    probe = await probe_rtsp_stream(rtsp_url)
    return {
        "data": CameraProbeResponse(
            reachable=probe.reachable,
            authenticated=probe.authenticated,
            codec=probe.codec,
            resolution=probe.resolution,
            warning=probe.warning,
            error=probe.error,
        )
    }


@router.post("", response_model=dict, status_code=status.HTTP_201_CREATED)
@limiter.limit("20/hour")
async def create_camera(
    payload: CameraCreateRequest,
    request: Request,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Encrypt and save a per-account RTSP camera and register its MediaMTX path."""
    rtsp_url = await _resolve_and_validate_rtsp(payload)

    existing_count = (
        await db.execute(
            select(UserCamera.id).where(
                UserCamera.user_id == current_user.id, UserCamera.status == "active"
            )
        )
    ).scalars().all()
    if len(existing_count) >= _MAX_CAMERAS_PER_USER:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"เพิ่มกล้องได้สูงสุด {_MAX_CAMERAS_PER_USER} ตัวต่อบัญชี",
        )

    probe = await probe_rtsp_stream(rtsp_url)
    stream_key = f"cam_{secrets.token_hex(12)}"
    camera = UserCamera(
        user_id=current_user.id,
        stream_key=stream_key,
        name=payload.name.strip(),
        location=payload.location.strip(),
        preset=payload.preset,
        rtsp_url_encrypted=encrypt_secret(rtsp_url),
        masked_host=mask_rtsp_host(rtsp_url),
        codec=probe.codec,
        resolution=probe.resolution,
        fps=payload.fps,
    )
    db.add(camera)
    await db.commit()
    await db.refresh(camera)

    ready = await sync_mediamtx_path(stream_key, rtsp_url)
    return {
        "data": {
            "camera": _to_response(camera, mediamtx_ready=ready),
            "probe": CameraProbeResponse(
                reachable=probe.reachable,
                authenticated=probe.authenticated,
                codec=probe.codec,
                resolution=probe.resolution,
                warning=probe.warning,
                error=probe.error,
            ),
        }
    }


# Mount sharing routes before ``/{camera_id}`` so static paths like
# ``/share-targets`` and ``/shares`` are matched first.
router.include_router(cameras_shares.router)


@router.patch("/{camera_id}", response_model=dict)
@limiter.limit("30/minute")
async def update_camera(
    camera_id: int,
    payload: CameraUpdateRequest,
    request: Request,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Update a saved camera's details and optionally its RTSP connection.

    A received share stays read-only: its owner owns the name and connection.
    When connection fields (host/IP, port, path, credentials, or rtsp_url)
    change, the backend preserves any omitted username/password from the saved
    camera, re-probes the stream, updates MediaMTX in place (keeping the same
    ``stream_key``), and propagates the new connection to active shared copies.
    """
    _ = request
    result = await db.execute(
        select(UserCamera).where(
            UserCamera.id == camera_id,
            UserCamera.user_id == current_user.id,
            UserCamera.status == "active",
        )
    )
    camera = result.scalar_one_or_none()
    if camera is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบกล้องนี้")
    if camera.shared_by_name:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="กล้องที่ถูกแชร์แก้ไขไม่ได้ แสดงข้อมูลทั่วไปเท่านั้น",
        )

    supplied = payload.model_fields_set
    if payload.name is not None and "name" in supplied:
        camera.name = payload.name.strip()
    if "location" in supplied:
        camera.location = (payload.location or "").strip()
    if payload.preset is not None and "preset" in supplied:
        camera.preset = payload.preset
    if payload.fps is not None and "fps" in supplied:
        camera.fps = payload.fps

    connection_changed = _has_connection_update(payload)
    probe_result = None
    new_rtsp_url: str | None = None
    shared_copies: list[UserCamera] = []

    if connection_changed:
        existing_rtsp = decrypt_secret(camera.rtsp_url_encrypted)
        new_rtsp_url = await _merge_camera_rtsp_url(existing_rtsp, payload)
        probe_result = await probe_rtsp_stream(new_rtsp_url)
        encrypted = encrypt_secret(new_rtsp_url)
        masked = mask_rtsp_host(new_rtsp_url)
        camera.rtsp_url_encrypted = encrypted
        camera.masked_host = masked
        if probe_result.codec is not None:
            camera.codec = probe_result.codec
        if probe_result.resolution is not None:
            camera.resolution = probe_result.resolution

        copies_result = await db.execute(
            select(UserCamera).where(UserCamera.shared_from_id == camera.id)
        )
        shared_copies = list(copies_result.scalars().all())
        for copy in shared_copies:
            copy.rtsp_url_encrypted = encrypted
            copy.masked_host = masked
            copy.preset = camera.preset
            if probe_result.codec is not None:
                copy.codec = probe_result.codec
            if probe_result.resolution is not None:
                copy.resolution = probe_result.resolution

    await db.commit()
    await db.refresh(camera)

    ready = False
    if connection_changed and new_rtsp_url is not None:
        invalidate_mediamtx_cache(camera.stream_key)
        ready = await sync_mediamtx_path(camera.stream_key, new_rtsp_url)
        active_copies = [copy for copy in shared_copies if copy.status == "active"]
        if active_copies:
            loopback_url = build_loopback_rtsp_url(camera.stream_key)
            for copy in active_copies:
                invalidate_mediamtx_cache(copy.stream_key)
            await asyncio.gather(
                *(sync_mediamtx_path(copy.stream_key, loopback_url) for copy in active_copies),
                return_exceptions=True,
            )

    data: dict[str, object] = {"camera": _to_response(camera, mediamtx_ready=ready)}
    if probe_result is not None:
        data["probe"] = CameraProbeResponse(
            reachable=probe_result.reachable,
            authenticated=probe_result.authenticated,
            codec=probe_result.codec,
            resolution=probe_result.resolution,
            warning=probe_result.warning,
            error=probe_result.error,
        )

    return {
        "message": "อัปเดตข้อมูลกล้องเรียบร้อย",
        "data": data,
    }


@router.post("/{camera_id}/activate", response_model=dict)
@limiter.limit("60/minute")
async def activate_camera(
    camera_id: int,
    request: Request,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Ensure the user's MediaMTX path is registered before playback starts."""
    result = await db.execute(
        select(UserCamera).where(
            UserCamera.id == camera_id,
            UserCamera.user_id == current_user.id,
            UserCamera.status == "active",
        )
    )
    camera = result.scalar_one_or_none()
    if camera is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบกล้องนี้")

    rtsp_url = decrypt_secret(camera.rtsp_url_encrypted)
    if not rtsp_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ไม่สามารถถอดรหัสการเชื่อมต่อกล้องได้ กรุณาลบแล้วเพิ่มใหม่",
        )

    source_url = rtsp_url
    if camera.shared_from_id is not None:
        owner = await db.get(UserCamera, camera.shared_from_id)
        if owner is not None and owner.status == "active":
            source_url = build_loopback_rtsp_url(owner.stream_key)

    ready = await sync_mediamtx_path(camera.stream_key, source_url)
    return {
        "data": {
            "camera": _to_response(camera, mediamtx_ready=ready),
        }
    }


@router.delete("/{camera_id}", response_model=dict)
@limiter.limit("30/minute")
async def delete_camera(
    camera_id: int,
    request: Request,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Delete a camera owned by the current user and remove its MediaMTX path."""
    result = await db.execute(
        select(UserCamera).where(
            UserCamera.id == camera_id,
            UserCamera.user_id == current_user.id,
            UserCamera.status == "active",
        )
    )
    camera = result.scalar_one_or_none()
    if camera is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบกล้องนี้")

    stream_key = camera.stream_key
    shared_copies = (
        await db.execute(
            select(UserCamera).where(UserCamera.shared_from_id == camera.id)
        )
    ).scalars().all()
    shared_keys = [copy.stream_key for copy in shared_copies]
    for copy in shared_copies:
        await _mark_share_notification_read(db, copy.user_id, copy.id)
        await db.delete(copy)
    await db.delete(camera)
    await db.commit()
    # A failed removal used to be silent, which left MediaMTX still pulling a
    # camera the account no longer owns. It cannot block the delete, but it has
    # to be visible in the log.
    keys = [stream_key, *shared_keys]
    results = await asyncio.gather(
        *(delete_mediamtx_path(key) for key in keys),
        return_exceptions=True,
    )
    for key, removed in zip(keys, results):
        if removed is not True:
            logger.warning(
                "MediaMTX path %s was left behind after deleting camera %s",
                key,
                camera_id,
            )
    return {"message": "ลบกล้องเรียบร้อย"}


@router.get("/{camera_id}/playback", response_model=dict)
@limiter.limit("60/minute")
async def list_camera_playback(
    camera_id: int,
    request: Request,
    current_user: CameraUserDep,
    db: DbDep,
    raw_day: str = Query(..., alias="date", description="วันที่ต้องการดู (YYYY-MM-DD)"),
):
    """Recorded segments for one day, so the wall can be replayed, not only watched.

    Recording is the MediaMTX edge's job (``record: yes`` in mediamtx/start.sh);
    this endpoint only asks its playback server what exists and hands the browser
    a manifest URL per segment. Nothing is stored here, so a workspace whose edge
    has recording off answers ``400`` with the reason instead of an empty list
    that reads as "nothing was recorded".
    """
    _ = request
    result = await db.execute(
        select(UserCamera).where(
            UserCamera.id == camera_id,
            UserCamera.user_id == current_user.id,
            UserCamera.status == "active",
        )
    )
    camera = result.scalar_one_or_none()
    if camera is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบกล้องนี้")

    if not mediamtx_configured():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="เซิร์ฟเวอร์กล้องยังไม่ได้ตั้งค่า จึงยังไม่มีภาพย้อนหลัง",
        )

    try:
        day = datetime.strptime(raw_day, "%Y-%m-%d").date()
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="รูปแบบวันที่ต้องเป็น YYYY-MM-DD",
        ) from exc

    day_start, day_end = _playback_window(day)
    segments = await list_playback_segments(
        camera.stream_key, day_start.isoformat(), day_end.isoformat()
    )
    if segments is None:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="อ่านรายการภาพย้อนหลังจากเซิร์ฟเวอร์กล้องไม่สำเร็จ",
        )

    # One URL for the whole day, so the wall can be watched back continuously
    # instead of one 10-minute clip at a time. A day that has not happened yet
    # (or a future clock) has nothing to stream.
    played_until = min(day_end, datetime.now(_BANGKOK))
    stream_seconds = max(0.0, (played_until - day_start).total_seconds())

    return {
        "data": {
            "camera_id": camera.id,
            "date": day.isoformat(),
            "segments": segments,
            "stream_url": (
                build_playback_url(camera.stream_key, day_start.isoformat(), stream_seconds)
                if stream_seconds > 0
                else ""
            ),
        }
    }
