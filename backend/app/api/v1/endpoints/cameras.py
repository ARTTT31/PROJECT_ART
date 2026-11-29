"""Per-account RTSP camera management and MediaMTX stream provisioning."""

import secrets
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import require_page_access
from app.core.database import get_db
from app.core.secret_box import decrypt_secret, encrypt_secret
from app.core.url_safety import UnsafeURLError, ensure_public_rtsp_url
from app.models.user import User
from app.models.user_camera import UserCamera
from app.schemas.camera import (
    CameraCreateRequest,
    CameraProbeResponse,
    CameraShareRequest,
    RtspConnectionInput,
    UserCameraResponse,
)
from app.services.cctv_service import (
    build_hls_url,
    build_rtsp_url,
    delete_mediamtx_path,
    mask_rtsp_host,
    mediamtx_configured,
    probe_rtsp_stream,
    sync_mediamtx_path,
)

router = APIRouter()

CameraUserDep = Annotated[User, Depends(require_page_access("camera"))]
DbDep = Annotated[AsyncSession, Depends(get_db)]

_MAX_CAMERAS_PER_USER = 20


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
    )


@router.get("", response_model=dict)
async def list_cameras(current_user: CameraUserDep, db: DbDep):
    """List only the signed-in user's RTSP cameras."""
    result = await db.execute(
        select(UserCamera)
        .where(UserCamera.user_id == current_user.id)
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
async def list_share_targets(current_user: CameraUserDep, db: DbDep, q: str = ""):
    """Accounts a camera can be shared with (id, username, display name).

    Deliberately small and identifier-free: no email address is returned, and an
    account registered with only a username is just as selectable as one with an
    email, because the share call takes the id.
    """
    stmt = select(User).where(User.is_active.is_(True), User.id != current_user.id)
    needle = q.strip().lower()
    if needle:
        pattern = f"%{needle}%"
        stmt = stmt.where(
            or_(
                func.lower(User.username).like(pattern),
                func.lower(User.name).like(pattern),
                func.lower(func.coalesce(User.display_name, "")).like(pattern),
                func.lower(func.coalesce(User.email, "")).like(pattern),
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
async def probe_camera(payload: RtspConnectionInput, current_user: CameraUserDep):
    """Test RTSP connectivity, credentials, and codec without saving."""
    _ = current_user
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
async def create_camera(
    payload: CameraCreateRequest,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Encrypt and save a per-account RTSP camera and register its MediaMTX path."""
    rtsp_url = await _resolve_and_validate_rtsp(payload)

    existing_count = (
        await db.execute(select(UserCamera.id).where(UserCamera.user_id == current_user.id))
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


@router.post("/{camera_id}/activate", response_model=dict)
async def activate_camera(
    camera_id: int,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Ensure the user's MediaMTX path is registered before playback starts."""
    result = await db.execute(
        select(UserCamera).where(
            UserCamera.id == camera_id,
            UserCamera.user_id == current_user.id,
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
async def share_camera(
    camera_id: int,
    payload: CameraShareRequest,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Copy this camera into another account (picked user or typed email).

    The recipient gets their own row (fresh MediaMTX stream key) holding the
    same encrypted connection, so they can watch the same camera without
    re-typing host/credentials. The owner keeps theirs; later edits do not
    propagate, which matches "add it for me once" rather than a live share.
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

    target_count = (
        await db.execute(select(UserCamera.id).where(UserCamera.user_id == target.id))
    ).scalars().all()
    if len(target_count) >= _MAX_CAMERAS_PER_USER:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"บัญชีปลายทางมีกล้องครบ {_MAX_CAMERAS_PER_USER} ตัวแล้ว",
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
    )
    db.add(shared)
    await db.commit()
    await db.refresh(shared)

    await sync_mediamtx_path(stream_key, rtsp_url)
    return {
        "message": (
            f"แชร์กล้อง \"{camera.name}\" ให้ "
            f"{target.display_name or target.name or target.username or target.email} เรียบร้อย"
        ),
        "data": {
            "email": target.email or "",
            "username": target.username or "",
            "name": target.display_name or target.name or target.username or "ผู้ใช้",
            "camera_id": shared.id,
        },
    }


@router.delete("/{camera_id}", response_model=dict)
async def delete_camera(
    camera_id: int,
    current_user: CameraUserDep,
    db: DbDep,
):
    """Delete a camera owned by the current user and remove its MediaMTX path."""
    result = await db.execute(
        select(UserCamera).where(
            UserCamera.id == camera_id,
            UserCamera.user_id == current_user.id,
        )
    )
    camera = result.scalar_one_or_none()
    if camera is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบกล้องนี้")

    stream_key = camera.stream_key
    await db.delete(camera)
    await db.commit()
    await delete_mediamtx_path(stream_key)
    return {"message": "ลบกล้องเรียบร้อย"}
