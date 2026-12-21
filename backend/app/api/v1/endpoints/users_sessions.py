"""Admin live-session listing and revocation endpoints."""

from datetime import timedelta
from typing import Any, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import get_current_admin_user
from app.api.v1.endpoints.websockets import manager
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.utils import as_utc, utcnow
from app.models.session import UserSession
from app.models.user import User
from app.schemas.response import ResponseModel
from app.schemas.user import ActiveSessionResponse
from app.services.audit_service import AuditService

router = APIRouter()
_GENERAL_LIMIT = f"{settings.RATE_LIMIT_GENERAL_PER_MINUTE}/minute"


@router.get("/sessions", response_model=List[ActiveSessionResponse])
@limiter.limit(_GENERAL_LIMIT)
async def list_active_sessions(
    request: Request,
    response: Response,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    q: Optional[str] = Query(None, max_length=100, description="ค้นหาชื่อ/อีเมล/อุปกรณ์/IP"),
    active_only: bool = Query(True, description="แสดงเฉพาะ session ที่ยังไม่ถูกเพิกถอน"),
    role: Optional[Literal["user", "admin"]] = Query(None, description="กรองตามบทบาท"),
    current_user: User = Depends(get_current_admin_user),
    db: AsyncSession = Depends(get_db),
):
    """Who is signed in right now, and from which device (Admin only)."""
    now = utcnow()
    filters: list[Any] = []
    if active_only:
        filters.append(UserSession.is_active.is_(True))
        filters.append(or_(UserSession.expires_at.is_(None), UserSession.expires_at > now))
    if role:
        filters.append(User.role == role)
    if q:
        pattern = f"%{q.strip()}%"
        filters.append(
            or_(
                User.email.ilike(pattern),
                User.username.ilike(pattern),
                User.name.ilike(pattern),
                UserSession.device_label.ilike(pattern),
                UserSession.ip_address.ilike(pattern),
            )
        )

    base = select(UserSession, User).join(User, User.id == UserSession.user_id)
    count_stmt = select(func.count()).select_from(UserSession).join(
        User, User.id == UserSession.user_id
    )
    if filters:
        base = base.where(*filters)
        count_stmt = count_stmt.where(*filters)

    total = (await db.execute(count_stmt)).scalar_one()
    rows = (
        await db.execute(
            base.order_by(UserSession.last_activity.desc()).offset(skip).limit(limit)
        )
    ).all()

    response.headers["X-Total-Count"] = str(total)
    recent_cutoff = now - timedelta(minutes=5)
    return [
        ActiveSessionResponse(
            id=session.id,
            session_id=session.session_id,
            user_id=session.user_id,
            email=user.email,
            username=user.username,
            name=user.name,
            role=user.role,
            device_label=session.device_label,
            user_agent=session.user_agent,
            ip_address=session.ip_address,
            is_active=session.is_active,
            is_online=bool(
                session.session_id in manager.get_user_session_ids(session.user_id)
                or (
                    session.is_active
                    and session.last_activity
                    and session.last_activity >= recent_cutoff
                    and (session.expires_at is None or session.expires_at > now)
                )
            ),
            last_activity=as_utc(session.last_activity),
            created_at=as_utc(session.created_at),
            expires_at=as_utc(session.expires_at),
        )
        for session, user in rows
    ]


@router.delete("/sessions/{session_id}", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def revoke_active_session(
    session_id: str,
    request: Request,
    reason: Optional[str] = Query(
        None, max_length=200, description="เหตุผลการบังคับออกจากระบบ (ไม่บังคับ)"
    ),
    current_user: User = Depends(get_current_admin_user),
    db: AsyncSession = Depends(get_db),
):
    """Force a signed-in device out (Admin only)."""
    session = (
        await db.execute(
            select(UserSession).where(UserSession.session_id == session_id)
        )
    ).scalar_one_or_none()
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="ไม่พบ session ที่ระบุ",
        )

    session.is_active = False
    own_session = session.user_id == current_user.id
    details = f"Admin signed out their own session {session_id[:8]}… from the device list"
    target_user_id = None
    if not own_session:
        target_user_id = session.user_id
        target = (
            await db.execute(select(User).where(User.id == session.user_id))
        ).scalar_one_or_none()
        if target is None:
            target_label = f"deleted account #{session.user_id}"
        else:
            target_label = target.name or target.email or f"user {session.user_id}"
            if target.email and target.email != target_label:
                target_label = f"{target_label} ({target.email})"
        device = (
            session.device_label
            or (session.user_agent or "").strip()[:120]
            or "unknown device"
        )
        details = (
            f"Admin revoked session {session_id[:8]}… of {target_label} on {device}"
        )
    note = (reason or "").strip()
    if note:
        details = f"{details} — Reason: {note}"

    await AuditService(db).log_action(
        action="LOGOUT" if own_session else "ADMIN_REVOKE_SESSION",
        user_id=current_user.id,
        target_user_id=target_user_id,
        details=details,
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    return ResponseModel(
        result="success",
        message="ยกเลิก session ของอุปกรณ์นั้นแล้ว",
        data={"session_id": session_id, "user_id": session.user_id},
    )
