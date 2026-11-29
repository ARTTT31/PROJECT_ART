"""Values shared by the auth endpoint modules.

The auth router was one 1,660-line file. The login/registration flows, the
Google OAuth flows, the session endpoints and the account-email flows now live
in their own modules; everything more than one of them needs (the rate-limit
strings, the user-facing messages, the masked audit identifier and the small
session/email helpers) is defined here exactly once.
"""

import logging
import uuid
from datetime import timedelta
from typing import Any, Optional
from urllib.parse import urlencode

from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.rate_limit import AUTH_RATE_LIMIT
from app.core.utils import utcnow as utils_utcnow
from app.models.session import UserSession
from app.services import account_emails, email_service

logger = logging.getLogger(__name__)

# SlowAPI "limit" strings are static decorator values, so we build them up-front.
_AUTH_LIMIT = AUTH_RATE_LIMIT
_GENERAL_LIMIT = f"{settings.RATE_LIMIT_GENERAL_PER_MINUTE}/minute"

# ── Self-registration policy (REGISTRATION_MODE) ─────────────────────────
# Defined once so the API, the login page and the audit trail all describe the
# same rule with the same words.
_REGISTRATION_CLOSED_MESSAGE = (
    "ระบบปิดรับสมัครสมาชิกใหม่ กรุณาติดต่อผู้ดูแลระบบเพื่อขอสิทธิ์เข้าใช้งาน"
)
_REGISTRATION_PENDING_MESSAGE = (
    "ส่งคำขอสมัครแล้ว — บัญชีจะใช้งานได้หลังผู้ดูแลระบบอนุมัติ"
)
_SIGNIN_PENDING_MESSAGE = "บัญชีของคุณอยู่ระหว่างรอผู้ดูแลระบบอนุมัติ"
_SIGNIN_REJECTED_MESSAGE = "คำขอสมัครบัญชีนี้ถูกปฏิเสธ กรุณาติดต่อผู้ดูแลระบบ"
_SIGNIN_UNVERIFIED_MESSAGE = (
    "กรุณายืนยันอีเมลของคุณก่อนเข้าสู่ระบบ — ขออีเมลยืนยันใหม่ได้ที่หน้าล็อกอิน"
)
_GENERIC_EMAIL_SENT_MESSAGE = "ถ้าอีเมลนี้มีอยู่ในระบบ เราได้ส่งลิงก์ให้แล้ว กรุณาตรวจสอบกล่องจดหมาย"
_VERIFY_EMAIL_INVALID_MESSAGE = "ลิงก์ยืนยันอีเมลไม่ถูกต้องหรือหมดอายุ กรุณาติดต่อผู้ดูแลระบบ"
_CAPTCHA_REQUIRED_MESSAGE = "กรุณายืนยันว่าไม่ใช่โปรแกรมอัตโนมัติ (CAPTCHA) แล้วลองอีกครั้ง"


def _login_page_url(frontend_redirect: str, error: str | None = None) -> str:
    """Build the frontend login URL, optionally carrying a readable reason."""
    base = (frontend_redirect or "http://localhost:3000").rstrip("/")
    if not error:
        return f"{base}/login"
    return f"{base}/login?{urlencode({'google_error': error})}"


def _google_error_redirect(frontend_redirect: str, message: str) -> RedirectResponse:
    """Send a refused Google callback back to the login page instead of JSON.

    ``/google/callback`` is reached by a full-page navigation from Google, so an
    ``HTTPException`` raised there leaves the person on the API origin staring at
    raw JSON with no way back.
    """
    response = RedirectResponse(url=_login_page_url(frontend_redirect, message))
    response.delete_cookie(
        "oauth_state", samesite="lax", secure=settings.COOKIE_SECURE, path="/"
    )
    return response


async def _create_user_session(
    db: AsyncSession,
    user: Any,
    ip_address: Optional[str],
    user_agent: Optional[str],
    refresh_jti: str,
) -> str:
    """Create an active UserSession row and return its id.

    ``refresh_jti`` is recorded on the row so the refresh token issued with it
    is the one this session accepts (rotation/reuse detection, T19).
    """
    session_id = str(uuid.uuid4())
    db.add(
        UserSession(
            session_id=session_id,
            user_id=user.id,
            user_agent=user_agent,
            ip_address=ip_address,
            refresh_jti=refresh_jti,
            expires_at=utils_utcnow()
            + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
        )
    )
    await db.commit()
    return session_id


async def _send_verification_email(db: AsyncSession, user: Any) -> None:
    """Issue a fresh verification token and mail the link."""
    await account_emails.send_verification_email(db, user)


async def _send_new_device_notice(
    email: str, name: str, device: str, ip_address: Optional[str]
) -> None:
    """Best-effort security notice; a mail failure must not fail the login."""
    try:
        await email_service.get_email_service().send(
            email_service.new_device_login_email(
                email,
                name,
                device,
                ip_address or "ไม่ทราบ",
                utils_utcnow().strftime("%d/%m/%Y %H:%M UTC"),
            )
        )
    except Exception:
        logger.warning("new-device notice could not be sent", exc_info=True)


async def _send_trusted_device_notice(
    email: str, name: str, device: str, ip_address: Optional[str], days: int
) -> None:
    """Best-effort notice that a browser may now skip the 2FA prompt."""
    try:
        await email_service.get_email_service().send(
            email_service.trusted_device_added_email(
                email,
                name,
                device,
                ip_address or "ไม่ทราบ",
                days,
                utils_utcnow().strftime("%d/%m/%Y %H:%M UTC"),
            )
        )
    except Exception:
        logger.warning("trusted-device notice could not be sent", exc_info=True)


def _mask_identifier(value: Optional[str]) -> str:
    """Mask a user-supplied login identifier for the audit log (T14).

    Emails keep their domain but hide the local part ("au***@domain"); other
    strings are trimmed to a small prefix/suffix. Prevents PII leakage and
    unbounded text injection into audit_logs.details.
    """
    value = value or ""
    if "@" in value:
        local, _, domain = value.partition("@")
        shown = local[:2]
        return f"{shown}***@{domain[:100]}"
    if len(value) > 6:
        return value[:3] + "***" + value[-2:]
    return "***"
