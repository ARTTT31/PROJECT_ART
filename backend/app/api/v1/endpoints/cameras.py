"""Per-account RTSP camera management and MediaMTX stream provisioning."""

import logging
import secrets
from datetime import date, datetime, time as dt_time, timedelta
from typing import Annotated
from urllib.parse import unquote, urlsplit
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import require_page_access
from app.core.database import get_db
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.secret_box import decrypt_secret, encrypt_secret
from app.core.utils import utcnow
from app.models.notification_log import NotificationLog
from app.services.audit_service import AuditService
from app.services.notification_dispatcher import dispatch_external_config
from app.services.web_push_service import send_web_push_to_user
from app.services.ws_bus import broadcast_bus
from app.core.url_safety import UnsafeURLError, ensure_public_rtsp_url
from app.models.user import User
from app.models.user_camera import UserCamera
from app.schemas.camera import (
    CameraCreateRequest,
    CameraProbeRequest,
    CameraProbeResponse,
    CameraShareRequest,
    CameraUpdateRequest,
    RtspConnectionInput,
    UserCameraResponse,
)
from app.services.cctv_service import (
    build_hls_url,
    build_playback_url,
    build_rtsp_url,
    delete_mediamtx_path,
    list_playback_segments,
    mask_rtsp_host,
    mediamtx_configured,
    probe_rtsp_stream,
    sync_mediamtx_path,
)

router = APIRouter()
logger = logging.getLogger(__name__)

CameraUserDep = Annotated[User, Depends(require_page_access("camera"))]
DbDep = Annotated[AsyncSession, Depends(get_db)]

_MAX_CAMERAS_PER_USER = 20

# The date a user picks is their own calendar day. This workspace runs on Bangkok
# time (the digest, market and oil endpoints do too), so the window handed to
# MediaMTX is a Bangkok day, not UTC midnight — reading it as UTC shifted it by
# seven hours and "today" listed nothing before 07:00 local.
_BANGKOK = ZoneInfo("Asia/Bangkok")


def _playback_window(day: date) -> tuple[datetime, datetime]:
    """The picked day as a half-open ``[start, end)`` Bangkok window."""
    start = datetime.combine(day, dt_time.min, tzinfo=_BANGKOK)
    return start, start + timedelta(days=1)


async def _resolve_and_validate_rtsp(payload: RtspConnectionInput) -> str:
    """Build (if structured) and SSRF-validate a public RTSP URL."""
    if payload.rtsp_url and payload.rtsp_url.strip():
        raw = payload.rtsp_url.strip()
    else:
        raw = build_rtsp_url(
            host=payload.host or "",
            port=payload.port,
            username=payload.username,
            password=payload.password,
            path=payload.path,
        )
    try:
        return await ensure_public_rtsp_url(raw)
    except UnsafeURLError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


async def _merge_camera_rtsp_url(
    existing_rtsp_url: str | None,
    payload: CameraUpdateRequest | CameraProbeRequest,
) -> str:
    """Merge edited RTSP fields with the camera's saved credentials and validate."""
    if payload.rtsp_url and payload.rtsp_url.strip():
        raw = payload.rtsp_url.strip()
    else:
        parts = urlsplit(existing_rtsp_url) if existing_rtsp_url else None
        host = (payload.host or "").strip() or (parts.hostname if parts and parts.hostname else "")
        if not host:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="กรุณาระบุ rtsp_url หรือ host ของกล้อง",
            )
        port = payload.port if payload.port is not None else (parts.port if parts and parts.port else 554)
        username = (
            payload.username
            if payload.username is not None and payload.username != ""
            else unquote(parts.username or "") if parts else ""
        )
        password = (
            payload.password
            if payload.password is not None and payload.password != ""
            else unquote(parts.password or "") if parts else ""
        )
        existing_path = "/stream2"
        if parts:
            existing_path = parts.path or "/stream2"
            if parts.query:
                existing_path = f"{existing_path}?{parts.query}"
        path = (payload.path or "").strip() or existing_path
        scheme = parts.scheme if parts and parts.scheme else "rtsp"
        raw = build_rtsp_url(
            host=host,
            port=port,
            username=username,
            password=password,
            path=path,
            scheme=scheme,
        )
    try:
        return await ensure_public_rtsp_url(raw)
    except UnsafeURLError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


def _has_connection_update(payload: CameraUpdateRequest) -> bool:
    """True when the PATCH payload intends to change the camera's RTSP connection."""
    supplied = payload.model_fields_set
    if payload.rtsp_url is not None and "rtsp_url" in supplied and payload.rtsp_url.strip():
        return True
    if payload.host is not None and "host" in supplied and payload.host.strip():
        return True
    if payload.port is not None and "port" in supplied:
        return True
    if payload.username is not None and "username" in supplied and payload.username != "":
        return True
    if payload.password is not None and "password" in supplied and payload.password != "":
        return True
    if payload.path is not None and "path" in supplied and payload.path.strip():
        return True
    return False


def _to_response(camera: UserCamera, mediamtx_ready: bool = False) -> UserCameraResponse:
    return UserCameraResponse(
        id=camera.id,
        stream_key=camera.stream_key,
        name=camera.name,
        location=camera.location,
        preset=camera.preset,
        masked_host=camera.masked_host,
        hls_url=build_hls_url(camera.stream_key),
        codec=camera.codec,
        resolution=camera.resolution,
        fps=camera.fps,
        mediamtx_ready=mediamtx_ready,
        shared_by=camera.shared_by_name,
    )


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


@router.get("/share-targets", response_model=dict)
@limiter.limit("60/minute")
async def list_share_targets(
    request: Request, current_user: CameraUserDep, db: DbDep, q: str = ""
):
    """Accounts a camera can be shared with (id, username, display name).

    Only an account that already owns a camera (or an admin) may browse the
    directory, and never by email: searching addresses turned this list into an
    oracle for "does this person have an account?". Two characters are required
    so the full directory cannot be harvested one letter at a time.
    """
    owns_camera = (
        await db.execute(
            select(UserCamera.id)
            .where(UserCamera.user_id == current_user.id, UserCamera.status == "active")
            .limit(1)
        )
    ).first()
    if owns_camera is None and current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="ต้องมีกล้องในบัญชีก่อนจึงจะแชร์ให้ผู้อื่นได้",
        )

    stmt = select(User).where(User.is_active.is_(True), User.id != current_user.id)
    needle = q.strip().lower()
    if needle and len(needle) < 2:
        return {"data": {"users": []}}
    if needle:
        pattern = f"%{needle}%"
        stmt = stmt.where(
            or_(
                func.lower(User.username).like(pattern),
                func.lower(User.name).like(pattern),
                func.lower(func.coalesce(User.display_name, "")).like(pattern),
            )
        )
    stmt = stmt.order_by(func.lower(func.coalesce(User.username, User.name)).asc()).limit(20)
    rows = (await db.execute(stmt)).scalars().all()
    return {
        "data": {
            "users": [
                {
                    "id": user.id,
                    "username": user.username or "",
                    "name": user.display_name or user.name or user.username or "ผู้ใช้",
                }
                for user in rows
            ]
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
        ready = await sync_mediamtx_path(camera.stream_key, new_rtsp_url)
        for copy in shared_copies:
            if copy.status == "active":
                await sync_mediamtx_path(copy.stream_key, new_rtsp_url)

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

    ready = await sync_mediamtx_path(camera.stream_key, rtsp_url)
    return {
        "data": {
            "camera": _to_response(camera, mediamtx_ready=ready),
        }
    }


@router.post("/{camera_id}/share", response_model=dict)
@limiter.limit("20/minute")
async def share_camera(
    camera_id: int,
    payload: CameraShareRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Offer this camera to another account (picked user or typed email).

    Nothing appears on the recipient's wall until they accept: the row is
    created as ``pending`` and only ``POST /shares/{id}/accept`` provisions its
    MediaMTX path and makes it active. The recipient then holds their own copy
    (fresh stream key) for viewing; it is not editable or re-shareable.
    """
    result = await db.execute(
        select(UserCamera).where(
            UserCamera.id == camera_id,
            UserCamera.user_id == current_user.id,
        )
    )
    camera = result.scalar_one_or_none()
    if camera is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบกล้องนี้")

    if payload.user_id is not None:
        target = await db.get(User, payload.user_id)
        if target is not None and not target.is_active:
            target = None
        missing_detail = "ไม่พบผู้ใช้ที่เลือก"
    else:
        email = (payload.email or "").strip().lower()
        target_result = await db.execute(
            select(User).where(
                func.lower(User.email) == email,
                User.is_active.is_(True),
            )
        )
        target = target_result.scalar_one_or_none()
        missing_detail = "ไม่พบผู้ใช้ที่ใช้อีเมลนี้"

    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=missing_detail,
        )
    if target.id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ไม่สามารถแชร์กล้องให้บัญชีของตัวเองได้",
        )
    if camera.shared_by_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="กล้องที่ได้รับแชร์มาไม่สามารถแชร์ต่อได้",
        )

    already_offered = (
        await db.execute(
            select(UserCamera.id).where(
                UserCamera.user_id == target.id,
                UserCamera.shared_from_id == camera.id,
                UserCamera.status == "pending",
            )
        )
    ).first()
    if already_offered is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ส่งคำขอแชร์กล้องนี้ให้ผู้ใช้คนนี้ไปแล้ว รอผู้รับตอบรับ",
        )

    target_count = (
        await db.execute(
            select(UserCamera.id).where(
                UserCamera.user_id == target.id, UserCamera.status == "active"
            )
        )
    ).scalars().all()
    pending_count = (
        await db.execute(
            select(UserCamera.id).where(
                UserCamera.user_id == target.id, UserCamera.status == "pending"
            )
        )
    ).scalars().all()
    if len(target_count) + len(pending_count) >= _MAX_CAMERAS_PER_USER:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"บัญชีปลายทางมีกล้องครบ {_MAX_CAMERAS_PER_USER} ตัวแล้ว "
                "หรือมีคำขอแชร์ที่ยังไม่ตอบรับเต็มจำนวน"
            ),
        )

    rtsp_url = decrypt_secret(camera.rtsp_url_encrypted)
    if not rtsp_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ไม่สามารถถอดรหัสการเชื่อมต่อกล้องได้ กรุณาลบแล้วเพิ่มใหม่",
        )

    stream_key = f"cam_{secrets.token_hex(12)}"
    shared = UserCamera(
        user_id=target.id,
        stream_key=stream_key,
        name=camera.name,
        location=camera.location,
        preset=camera.preset,
        rtsp_url_encrypted=encrypt_secret(rtsp_url),
        masked_host=camera.masked_host,
        codec=camera.codec,
        resolution=camera.resolution,
        fps=camera.fps,
        status="pending",
        shared_from_id=camera.id,
        shared_by_name=current_user.display_name
        or current_user.name
        or current_user.username
        or "ผู้ใช้",
    )
    db.add(shared)
    await db.flush()
    await AuditService(db).log_action(
        action="SHARE_CAMERA",
        user_id=current_user.id,
        target_user_id=target.id,
        details=f"ส่งคำขอแชร์กล้อง id={camera.id} \"{camera.name}\" (รอผู้รับตอบรับ)",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    share_title = "มีคำขอแชร์กล้อง"
    share_body = (
        f"{shared.shared_by_name} แชร์กล้อง \"{camera.name}\" ให้คุณ "
        "— เปิดหน้ากล้องเพื่อกดรับหรือปฏิเสธ"
    )
    client_id = f"camera-share-{shared.id}"
    db.add(
        NotificationLog(
            user_id=target.id,
            client_id=client_id,
            type="system",
            level="info",
            title=share_title,
            body=share_body,
            occurred_at=utcnow(),
        )
    )
    await db.commit()
    await db.refresh(shared)

    try:
        await broadcast_bus.publish(
            {
                "target_user_id": target.id,
                "id": client_id,
                "type": "system",
                "level": "info",
                "title": share_title,
                "body": share_body,
            }
        )
    except Exception as exc:
        logger.warning("WebSocket push for camera share failed for user %s: %s", target.id, exc)

    try:
        await send_web_push_to_user(db, target, share_title, share_body, url="/camera")
    except Exception as exc:
        logger.warning("Web push for camera share failed for user %s: %s", target.id, exc)

    if target.external_notifications:
        background_tasks.add_task(
            dispatch_external_config,
            target.external_notifications,
            share_title,
            share_body,
        )

    return {
        "message": (
            f"ส่งคำขอแชร์กล้อง \"{camera.name}\" ให้ "
            f"{target.display_name or target.name or target.username or 'ผู้ใช้'} แล้ว "
            "รอผู้รับกดรับ"
        ),
        "data": {
            "share_id": shared.id,
            "username": target.username or "",
            "name": target.display_name or target.name or target.username or "ผู้ใช้",
        },
    }


@router.get("/{camera_id}/shares", response_model=dict)
@limiter.limit("60/minute")
async def list_camera_recipients(
    camera_id: int, request: Request, current_user: CameraUserDep, db: DbDep
):
    """Who holds a copy of this camera (the sender's own view).

    Copies point back through ``shared_from_id``. A share created before that
    column existed cannot be listed — it answers with an empty list instead of
    inventing a recipient.
    """
    _ = request
    owned = (
        await db.execute(
            select(UserCamera.id).where(
                UserCamera.id == camera_id,
                UserCamera.user_id == current_user.id,
            )
        )
    ).first()
    if owned is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบกล้องนี้")

    rows = (
        await db.execute(
            select(UserCamera, User)
            .join(User, User.id == UserCamera.user_id)
            .where(UserCamera.shared_from_id == camera_id)
            .order_by(UserCamera.id.asc())
        )
    ).all()
    return {
        "data": {
            "recipients": [
                {
                    "share_id": copy.id,
                    "user_id": user.id,
                    "username": user.username or "",
                    "name": user.display_name or user.name or user.username or "ผู้ใช้",
                    "status": copy.status,
                }
                for copy, user in rows
            ]
        }
    }


async def _mark_share_notification_read(
    db: AsyncSession, user_id: int, share_id: int
) -> None:
    """Clear the unread bell state once a share request is resolved."""
    await db.execute(
        update(NotificationLog)
        .where(
            NotificationLog.user_id == user_id,
            NotificationLog.client_id == f"camera-share-{share_id}",
            NotificationLog.read_at.is_(None),
        )
        .values(read_at=utcnow())
    )


@router.delete("/{camera_id}/shares/{share_id}", response_model=dict)
@limiter.limit("30/minute")
async def revoke_camera_share(
    camera_id: int,
    share_id: int,
    request: Request,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Withdraw a share: the recipient's copy and its MediaMTX path go away.

    Without this the recipient kept a working copy — and the camera's RTSP
    credentials — forever, even after the owner changed the password.
    """
    owned = (
        await db.execute(
            select(UserCamera.id).where(
                UserCamera.id == camera_id,
                UserCamera.user_id == current_user.id,
            )
        )
    ).first()
    copy = (
        await db.execute(
            select(UserCamera).where(
                UserCamera.id == share_id,
                UserCamera.shared_from_id == camera_id,
            )
        )
    ).scalar_one_or_none()
    if owned is None or copy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบการแชร์นี้")

    stream_key = copy.stream_key
    target_user_id = copy.user_id
    await db.delete(copy)
    await _mark_share_notification_read(db, target_user_id, share_id)
    await AuditService(db).log_action(
        action="REVOKE_CAMERA_SHARE",
        user_id=current_user.id,
        target_user_id=target_user_id,
        details=f"ยกเลิกการแชร์กล้อง id={camera_id} (สำเนา id={share_id})",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    if not await delete_mediamtx_path(stream_key):
        logger.warning("MediaMTX path %s survived the revoke of share %s", stream_key, share_id)
    return {"message": "ยกเลิกการแชร์แล้ว"}


@router.get("/shares", response_model=dict)
async def list_camera_shares(current_user: CameraUserDep, db: DbDep):
    """Camera shares waiting for this account to accept or decline."""
    result = await db.execute(
        select(UserCamera)
        .where(UserCamera.user_id == current_user.id, UserCamera.status == "pending")
        .order_by(UserCamera.id.asc())
    )
    rows = result.scalars().all()
    return {
        "data": {
            "shares": [
                {
                    "id": row.id,
                    "name": row.name,
                    "location": row.location,
                    "shared_by": row.shared_by_name or "ผู้ใช้",
                    "created_at": row.created_at.isoformat() if row.created_at else None,
                }
                for row in rows
            ]
        }
    }


@router.post("/shares/{share_id}/accept", response_model=dict)
@limiter.limit("30/minute")
async def accept_camera_share(
    share_id: int, request: Request, current_user: CameraUserDep, db: DbDep
):
    """Turn a pending share into a working camera for this account."""
    result = await db.execute(
        select(UserCamera).where(
            UserCamera.id == share_id,
            UserCamera.user_id == current_user.id,
            UserCamera.status == "pending",
        )
    )
    share = result.scalar_one_or_none()
    if share is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบคำขอแชร์นี้"
        )

    rtsp_url = decrypt_secret(share.rtsp_url_encrypted)
    if not rtsp_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ไม่สามารถถอดรหัสการเชื่อมต่อกล้องได้ กรุณาปฏิเสธแล้วขอใหม่",
        )

    share.status = "active"
    await _mark_share_notification_read(db, current_user.id, share_id)
    await AuditService(db).log_action(
        action="ACCEPT_CAMERA_SHARE",
        user_id=current_user.id,
        details=f"รับกล้องที่แชร์ให้ id={share.id} \"{share.name}\"",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    await db.refresh(share)

    # Provision after the row is usable: a MediaMTX hiccup leaves an active
    # camera the page can wake later instead of a share that never accepts.
    ready = await sync_mediamtx_path(share.stream_key, rtsp_url)
    return {
        "message": f"รับกล้อง \"{share.name}\" เรียบร้อย",
        "data": {"camera": _to_response(share, mediamtx_ready=ready)},
    }


@router.delete("/shares/{share_id}", response_model=dict)
@limiter.limit("30/minute")
async def decline_camera_share(
    share_id: int, request: Request, current_user: CameraUserDep, db: DbDep
):
    """Discard a share this account does not want."""
    result = await db.execute(
        select(UserCamera).where(
            UserCamera.id == share_id,
            UserCamera.user_id == current_user.id,
            UserCamera.status == "pending",
        )
    )
    share = result.scalar_one_or_none()
    if share is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบคำขอแชร์นี้"
        )

    await _mark_share_notification_read(db, current_user.id, share_id)
    await AuditService(db).log_action(
        action="DECLINE_CAMERA_SHARE",
        user_id=current_user.id,
        details=f"ปฏิเสธคำขอแชร์กล้อง id={share.id} \"{share.name}\"",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.delete(share)
    await db.commit()
    return {"message": "ปฏิเสธคำขอแชร์แล้ว"}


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
    for key in [stream_key, *shared_keys]:
        if not await delete_mediamtx_path(key):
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
