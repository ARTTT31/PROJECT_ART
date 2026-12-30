"""Camera sharing endpoints: targets, offers, accept/decline, and revoke."""

from datetime import timedelta
import logging
import secrets

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, status
from sqlalchemy import func, or_, select

from app.api.v1.endpoints.cameras_shared import (
    CameraUserDep,
    DbDep,
    _MAX_CAMERAS_PER_USER,
    _mark_share_notification_read,
    _to_response,
    is_share_expired,
)
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.secret_box import decrypt_secret, encrypt_secret
from app.core.utils import utcnow
from app.models.notification_log import NotificationLog
from app.models.user import User
from app.models.user_camera import UserCamera
from app.schemas.camera import CameraShareRequest
from app.services.audit_service import AuditService
from app.services.notification_dispatcher import dispatch_external_config

router = APIRouter()
logger = logging.getLogger(__name__)


def _cameras_module():
    """Return ``app.api.v1.endpoints.cameras`` lazily so test monkeypatches apply."""
    from app.api.v1.endpoints import cameras

    return cameras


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

    stmt = select(User).where(
        User.is_active.is_(True),
        User.deleted_at.is_(None),
        User.id != current_user.id,
    )
    needle = q.strip().lower()
    if needle and len(needle) < 2:
        return {"data": {"users": []}}
    if needle:
        escaped = needle.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        stmt = stmt.where(
            or_(
                func.lower(User.username).like(pattern, escape="\\"),
                func.lower(User.name).like(pattern, escape="\\"),
                func.lower(func.coalesce(User.display_name, "")).like(pattern, escape="\\"),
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


@router.get("/shares", response_model=dict)
async def list_camera_shares(current_user: CameraUserDep, db: DbDep):
    """Camera shares waiting for this account to accept or decline."""
    result = await db.execute(
        select(UserCamera)
        .where(UserCamera.user_id == current_user.id, UserCamera.status == "pending")
        .order_by(UserCamera.id.asc())
    )
    rows = [row for row in result.scalars().all() if not is_share_expired(row)]
    return {
        "data": {
            "shares": [
                {
                    "id": row.id,
                    "name": row.name,
                    "location": row.location,
                    "shared_by": row.shared_by_name or "ผู้ใช้",
                    "created_at": row.created_at.isoformat() if row.created_at else None,
                    "expires_at": row.share_expires_at.isoformat() if row.share_expires_at else None,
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
    if is_share_expired(share):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="คำขอแชร์นี้หมดอายุแล้ว"
        )

    rtsp_url = decrypt_secret(share.rtsp_url_encrypted)
    if not rtsp_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ไม่สามารถถอดรหัสการเชื่อมต่อกล้องได้ กรุณาปฏิเสธแล้วขอใหม่",
        )

    active_count = (
        await db.execute(
            select(UserCamera.id).where(
                UserCamera.user_id == current_user.id,
                UserCamera.status == "active",
            )
        )
    ).scalars().all()
    if len(active_count) >= _MAX_CAMERAS_PER_USER:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"เพิ่มกล้องได้สูงสุด {_MAX_CAMERAS_PER_USER} ตัวต่อบัญชี",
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
    # Reuse the owner's local RTSP stream so MediaMTX does not pull the same
    # physical camera multiple times.
    source_url = rtsp_url
    if share.shared_from_id is not None:
        owner = await db.get(UserCamera, share.shared_from_id)
        if owner is not None and owner.status == "active":
            from app.services.cctv_service import build_loopback_rtsp_url

            source_url = build_loopback_rtsp_url(owner.stream_key)
    ready = await _cameras_module().sync_mediamtx_path(share.stream_key, source_url)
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
    if is_share_expired(share):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="คำขอแชร์นี้หมดอายุแล้ว"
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
            UserCamera.status == "active",
        )
    )
    camera = result.scalar_one_or_none()
    if camera is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบกล้องนี้")

    if payload.user_id is not None:
        target = await db.get(User, payload.user_id)
        if target is not None and (not target.is_active or target.deleted_at is not None):
            target = None
        missing_detail = "ไม่พบผู้ใช้ที่เลือก"
    else:
        email = (payload.email or "").strip().lower()
        target_result = await db.execute(
            select(User).where(
                func.lower(User.email) == email,
                User.is_active.is_(True),
                User.deleted_at.is_(None),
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
            select(UserCamera.status).where(
                UserCamera.user_id == target.id,
                UserCamera.shared_from_id == camera.id,
                UserCamera.status.in_(("pending", "active")),
            )
        )
    ).scalar_one_or_none()
    if already_offered == "active":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ผู้ใช้นี้รับกล้องตัวนี้ไปแล้ว",
        )
    if already_offered == "pending":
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
    expires_at = (
        utcnow() + timedelta(hours=payload.expires_in_hours)
        if payload.expires_in_hours is not None
        else None
    )
    shared = UserCamera(
        user_id=target.id,
        stream_key=stream_key,
        name=camera.name,
        location=camera.location,
        preset=camera.preset,
        rtsp_url_encrypted=encrypt_secret(rtsp_url),
        masked_host="",
        codec=camera.codec,
        resolution=camera.resolution,
        fps=camera.fps,
        status="pending",
        shared_from_id=camera.id,
        share_expires_at=expires_at,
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

    cam_mod = _cameras_module()
    try:
        await cam_mod.broadcast_bus.publish(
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
        await cam_mod.send_web_push_to_user(db, target, share_title, share_body, url="/camera")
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
                    "expires_at": copy.share_expires_at.isoformat() if copy.share_expires_at else None,
                    "expired": is_share_expired(copy),
                }
                for copy, user in rows
            ]
        }
    }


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
    if not await _cameras_module().delete_mediamtx_path(stream_key):
        logger.warning("MediaMTX path %s survived the revoke of share %s", stream_key, share_id)
    return {"message": "ยกเลิกการแชร์แล้ว"}
