"""Shared dependencies, constants, and helpers for the camera endpoints."""

from datetime import timezone
from typing import Annotated
from urllib.parse import unquote, urlsplit

from fastapi import Depends, HTTPException, status
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import require_page_access
from app.core.database import get_db
from app.core.url_safety import UnsafeURLError, ensure_public_rtsp_url
from app.core.utils import utcnow
from app.models.notification_log import NotificationLog
from app.models.user import User
from app.models.user_camera import UserCamera
from app.schemas.camera import (
    CameraProbeRequest,
    CameraUpdateRequest,
    RtspConnectionInput,
    UserCameraResponse,
)
from app.services.cctv_service import build_hls_url, build_rtsp_url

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


def is_share_expired(camera: UserCamera) -> bool:
    """True when a shared copy has passed its optional expiration time."""
    expires_at = camera.share_expires_at
    if expires_at is None:
        return False
    now = utcnow()
    if expires_at.tzinfo is not None:
        expires_at = expires_at.astimezone(timezone.utc).replace(tzinfo=None)
    if now.tzinfo is not None:
        now = now.astimezone(timezone.utc).replace(tzinfo=None)
    return expires_at <= now


def _to_response(camera: UserCamera, mediamtx_ready: bool = False) -> UserCameraResponse:
    return UserCameraResponse(
        id=camera.id,
        stream_key=camera.stream_key,
        name=camera.name,
        location=camera.location,
        preset=camera.preset,
        masked_host="" if camera.shared_by_name else camera.masked_host,
        hls_url=build_hls_url(camera.stream_key),
        codec=camera.codec,
        resolution=camera.resolution,
        fps=camera.fps,
        mediamtx_ready=mediamtx_ready,
        shared_by=camera.shared_by_name,
        share_expires_at=camera.share_expires_at.isoformat() if camera.share_expires_at else None,
    )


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
