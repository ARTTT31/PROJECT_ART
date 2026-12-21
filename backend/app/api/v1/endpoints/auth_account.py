"""Account-email endpoints: password recovery, email verification and the
public registration-policy probe.

Split out of ``auth.py``; the paths and behaviour are unchanged.
"""

import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.database import get_db
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.security import get_password_hash
from app.core.utils import utcnow as utils_utcnow
from app.models.session import UserSession
from app.models.user import User
from app.schemas.response import ResponseModel
from app.schemas.user import (
    ForgotPasswordRequest,
    ResendVerificationRequest,
    ResetPasswordRequest,
    VerifyEmailRequest,
)
from app.services import account_emails
from app.services.audit_service import AuditService
from app.services.registration_policy import get_effective_registration_mode
from app.services.user_service import UserService

from app.api.v1.endpoints.auth_shared import (
    _AUTH_LIMIT,
    _GENERAL_LIMIT,
    _GENERIC_EMAIL_SENT_MESSAGE,
    _VERIFY_EMAIL_INVALID_MESSAGE,
    _send_verification_email,
)

router = APIRouter()
logger = logging.getLogger(__name__)


@router.post("/forgot-password", response_model=ResponseModel)
@limiter.limit(_AUTH_LIMIT)
async def forgot_password(
    request: Request,
    payload: ForgotPasswordRequest,
    db: AsyncSession = Depends(get_db),
):
    """Mail a single-use reset link.

    Answers the same message whether or not the address exists, so the endpoint
    cannot be used to enumerate accounts. Inactive (pending/rejected) and
    deleted accounts get no mail — an admin still owns those decisions.
    """
    user = (
        await db.execute(
            select(User).where(func.lower(User.email) == str(payload.email).lower())
        )
    ).scalar_one_or_none()

    if user is not None and user.is_active and user.deleted_at is None and user.email:
        await account_emails.send_password_reset_email(db, user)
        await AuditService(db).log_action(
            action="PASSWORD_RESET_REQUESTED",
            user_id=user.id,
            details="Self-service password reset requested",
            ip_address=get_real_client_ip(request),
            user_agent=request.headers.get("user-agent"),
        )
        await db.commit()

    return ResponseModel(
        result="success",
        message="หากอีเมลนี้มีบัญชีอยู่ เราได้ส่งลิงก์ตั้งรหัสผ่านใหม่ให้แล้ว",
    )


@router.post("/reset-password", response_model=ResponseModel)
@limiter.limit(_AUTH_LIMIT)
async def reset_password(
    request: Request,
    payload: ResetPasswordRequest,
    db: AsyncSession = Depends(get_db),
):
    """Redeem a reset link, then invalidate every existing session."""
    token = await account_emails.consume_token(
        db, account_emails.PURPOSE_PASSWORD_RESET, payload.token
    )
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ลิงก์ตั้งรหัสผ่านไม่ถูกต้องหรือหมดอายุแล้ว",
        )

    user = await db.get(User, token.user_id)
    if user is None or user.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ลิงก์ตั้งรหัสผ่านไม่ถูกต้องหรือหมดอายุแล้ว",
        )

    user.hashed_password = get_password_hash(payload.password)
    user.failed_login_attempts = 0
    user.is_locked = False
    user.locked_until = None
    # A reset is also the remedy for a suspected compromise: every device has
    # to sign in again with the new password.
    await db.execute(
        update(UserSession)
        .where(UserSession.user_id == user.id, UserSession.is_active.is_(True))
        .values(is_active=False)
    )
    await AuditService(db).log_action(
        action="PASSWORD_RESET_COMPLETED",
        user_id=user.id,
        details="Password reset completed; all sessions revoked",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    return ResponseModel(
        result="success",
        message="ตั้งรหัสผ่านใหม่สำเร็จ กรุณาเข้าสู่ระบบอีกครั้ง",
    )


@router.get("/registration-mode")
@limiter.limit(_GENERAL_LIMIT)
async def get_registration_mode(request: Request, db: AsyncSession = Depends(get_db)):
    """Report how this deployment handles sign-ups.

    Public on purpose: the login page has to know whether to offer a sign-up
    form, and whether to promise immediate access or an admin's approval. It
    exposes the policy, never any data.
    """
    mode = await get_effective_registration_mode(db)
    return {
        "result": "success",
        "data": {"registration_mode": mode},
    }


@router.post("/verify-email", response_model=ResponseModel)
@limiter.limit(_AUTH_LIMIT)
async def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Confirm an address from the link in the verification email."""
    token = await account_emails.consume_token(
        db, account_emails.PURPOSE_EMAIL_VERIFY, payload.token
    )
    user = await UserService(db).get_user_by_id(token.user_id) if token else None
    if token is None or user is None or user.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=_VERIFY_EMAIL_INVALID_MESSAGE
        )

    user.email_verified_at = utils_utcnow()
    user.updated_at = utils_utcnow()
    await AuditService(db).log_action(
        action="EMAIL_VERIFIED",
        user_id=user.id,
        details=f"Email verified: {user.email}",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    return ResponseModel(result="success", message="ยืนยันอีเมลสำเร็จ เข้าสู่ระบบได้แล้ว")


@router.post("/resend-verification", response_model=ResponseModel)
@limiter.limit(_AUTH_LIMIT)
async def resend_verification(
    payload: ResendVerificationRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Send a fresh verification link, answering the same way for every address."""
    audit_service = AuditService(db)
    client_ip = get_real_client_ip(request)
    user_agent = request.headers.get("user-agent")

    user = await UserService(db).get_user_by_email(payload.email)
    if user is not None and user.deleted_at is None and user.email_verified_at is None:
        await audit_service.log_action(
            action="EMAIL_VERIFICATION_RESENT",
            user_id=user.id,
            details=f"Verification email re-sent to {user.email}",
            ip_address=client_ip,
            user_agent=user_agent,
        )
        await _send_verification_email(db, user)
    await db.commit()

    return ResponseModel(
        result="success", message=_GENERIC_EMAIL_SENT_MESSAGE, data={"sent": True}
    )
