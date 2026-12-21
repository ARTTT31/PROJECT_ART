"""Admin endpoints for trashed accounts and pending registration approvals."""

import math
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import get_current_admin_user
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.utils import utcnow
from app.models.user import User
from app.schemas.response import ResponseModel
from app.schemas.user import UserResponse, UserTrashResponse
from app.services import email_service
from app.services.audit_service import AuditService
from app.services.user_service import UserService, purge_at

router = APIRouter()
_GENERAL_LIMIT = f"{settings.RATE_LIMIT_GENERAL_PER_MINUTE}/minute"


@router.get("/deleted", response_model=List[UserTrashResponse])
@limiter.limit(_GENERAL_LIMIT)
async def list_deleted_users(
    request: Request,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
    current_user: User = Depends(get_current_admin_user),
    db: AsyncSession = Depends(get_db),
):
    """List deleted accounts still inside the restore window (Admin only)."""
    user_service = UserService(db)
    await user_service.purge_expired_users()

    users = await user_service.get_deleted_users(skip=skip, limit=limit)
    now = utcnow()

    deleted: List[UserTrashResponse] = []
    for user in users:
        if user.deleted_at is None:
            continue
        expires = purge_at(user.deleted_at)
        deleted.append(
            UserTrashResponse(
                **UserResponse.model_validate(user).model_dump(),
                days_remaining=max(0, math.ceil((expires - now).total_seconds() / 86400)),
                purge_at=expires,
            )
        )

    return deleted


@router.get("/pending", response_model=List[UserResponse])
@limiter.limit(_GENERAL_LIMIT)
async def list_pending_users(
    request: Request,
    response: Response,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
    current_user: User = Depends(get_current_admin_user),
    db: AsyncSession = Depends(get_db),
):
    """List sign-up requests waiting for a decision (Admin only)."""
    user_service = UserService(db)
    users = await user_service.get_pending_users(skip=skip, limit=limit)
    response.headers["X-Total-Count"] = str(await user_service.count_pending_users())
    return users


@router.post("/{user_id}/approve", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def approve_user(
    user_id: int,
    request: Request,
    current_user: User = Depends(get_current_admin_user),
    db: AsyncSession = Depends(get_db),
):
    """Approve a sign-up request (Admin only)."""
    user_service = UserService(db)
    approved = await user_service.approve_user(user_id)

    if approved is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="ไม่พบคำขอสมัครที่รออนุมัติสำหรับบัญชีนี้",
        )

    await AuditService(db).log_action(
        action="ADMIN_USER_APPROVE",
        user_id=current_user.id,
        details=(
            f"Admin approved sign-up request: "
            f"{approved.email or approved.username or approved.name} (ID: {user_id})"
        ),
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    if approved.email:
        await email_service.get_email_service().send(
            email_service.account_approved_email(
                approved.email,
                approved.name or "",
                f"{settings.FRONTEND_BASE_URL}/login",
            )
        )

    return ResponseModel(
        result="success",
        message="อนุมัติบัญชีผู้ใช้สำเร็จ",
        data={"user_id": approved.id, "status": approved.status},
    )


@router.post("/{user_id}/reject", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def reject_user(
    user_id: int,
    request: Request,
    current_user: User = Depends(get_current_admin_user),
    db: AsyncSession = Depends(get_db),
):
    """Refuse a sign-up request (Admin only)."""
    user_service = UserService(db)
    rejected = await user_service.reject_user(user_id)

    if rejected is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="ไม่พบคำขอสมัครที่รออนุมัติสำหรับบัญชีนี้",
        )

    await AuditService(db).log_action(
        action="ADMIN_USER_REJECT",
        user_id=current_user.id,
        details=(
            f"Admin rejected sign-up request: "
            f"{rejected.email or rejected.username or rejected.name} (ID: {user_id})"
        ),
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    if rejected.email:
        await email_service.get_email_service().send(
            email_service.account_rejected_email(rejected.email, rejected.name or "")
        )

    return ResponseModel(
        result="success",
        message="ปฏิเสธคำขอสมัครแล้ว",
        data={"user_id": rejected.id, "status": rejected.status},
    )


@router.post("/{user_id}/restore", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def restore_user(
    user_id: int,
    request: Request,
    current_user: User = Depends(get_current_admin_user),
    db: AsyncSession = Depends(get_db),
):
    """Restore a deleted account from the trash (Admin only)."""
    user_service = UserService(db)
    restored = await user_service.restore_user(user_id)

    if restored is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="ไม่พบบัญชีนี้ในถังขยะ",
        )

    await AuditService(db).log_action(
        action="ADMIN_USER_RESTORE",
        user_id=current_user.id,
        details=(
            f"Admin restored user: {restored.email or restored.username} (ID: {user_id})"
        ),
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    return ResponseModel(
        result="success",
        message="กู้คืนผู้ใช้สำเร็จ",
        data={"user_id": restored.id, "is_active": restored.is_active},
    )
