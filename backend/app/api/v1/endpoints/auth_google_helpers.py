"""Provisioning, domain-policy and 2FA helpers for Google OAuth endpoints."""

import json
import logging
import os
import secrets
from typing import Any, List

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.auth_shared import (
    _REGISTRATION_CLOSED_MESSAGE,
    _SIGNIN_PENDING_MESSAGE,
    _SIGNIN_REJECTED_MESSAGE,
)
from app.core.config import settings
from app.core.security import get_user_2fa_salt, read_trusted_device_token
from app.core.totp import (
    load_recovery_hashes,
    match_recovery_code,
    verify as verify_totp,
)
from app.core.utils import utcnow as utils_utcnow
from app.models.trusted_device import TrustedDevice
from app.schemas.user import UserCreate
from app.services.user_service import UserService

logger = logging.getLogger(__name__)


def _get_valid_client_ids() -> List[str]:
    """Return the list of accepted Google client IDs from the environment."""
    multi = os.getenv("GOOGLE_VALID_CLIENT_IDS", "").strip()
    ids = [cid.strip() for cid in multi.split(",") if cid.strip()]
    if not ids:
        try:
            ids = [settings.require_google_client_id()]
        except RuntimeError:
            ids = []
    return ids


def _get_allowed_google_domains() -> List[str]:
    """Domains allowed for Google AUTO-PROVISIONING (owner policy, T13)."""
    multi = settings.GOOGLE_ALLOWED_DOMAINS
    return [d.strip().lower() for d in multi.split(",") if d.strip()]


def _check_google_provisioning_domain(
    email: str, verified_info: dict, allowed_domains: List[str]
) -> None:
    """Reject provisioning for emails outside the allowed hosted domains."""
    if not allowed_domains:
        return
    email_domain = email.rsplit("@", 1)[-1].lower()
    token_hd = (verified_info.get("hd") or "").lower()
    if token_hd and token_hd not in allowed_domains:
        logger.warning("GOOGLE_AUTH: provisioning refused (hd %s not allowed)", token_hd)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="อีเมลของคุณไม่อยู่ในโดเมนที่อนุญาตให้ลงทะเบียนผ่าน Google",
        )
    if email_domain not in allowed_domains:
        logger.warning(
            "GOOGLE_AUTH: provisioning refused (domain %s not allowed)", email_domain
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="อีเมลของคุณไม่อยู่ในโดเมนที่อนุญาตให้ลงทะเบียนผ่าน Google",
        )


async def _provision_google_user(
    user_service: UserService, email: str, name: str
) -> Any:
    """Create the account a first Google sign-in implies."""
    if settings.GOOGLE_SIGNUP_ENABLED:
        pending = False
    else:
        pending = settings.REGISTRATION_MODE == "approval"
    user_create = UserCreate(
        email=email, password=secrets.token_urlsafe(16), name=name, role="user"
    )
    try:
        created = await user_service.create_user(
            user_create,
            role="user",
            is_active=not pending,
            status="pending" if pending else None,
        )
    except IntegrityError:
        await user_service.db.rollback()
        return await user_service.get_user_by_email(email)
    created.email_verified_at = utils_utcnow()
    await user_service.db.commit()
    await user_service.db.refresh(created)
    return created


def _assert_google_provisioning_allowed() -> None:
    """Refuse to CREATE an account from a Google sign-in when signups are off."""
    if settings.GOOGLE_SIGNUP_ENABLED:
        return
    if settings.REGISTRATION_MODE == "closed":
        logger.warning("GOOGLE_AUTH: provisioning refused (REGISTRATION_MODE=closed)")
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_REGISTRATION_CLOSED_MESSAGE,
        )


def _assert_signin_allowed(user: Any) -> None:
    """Refuse to hand tokens to an account that may not sign in."""
    if getattr(user, "deleted_at", None) is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="บัญชีนี้ถูกลบแล้ว กรุณาติดต่อผู้ดูแลระบบ",
        )
    if user.status == "pending":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=_SIGNIN_PENDING_MESSAGE
        )
    if user.status == "rejected":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=_SIGNIN_REJECTED_MESSAGE
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="บัญชีถูกปิดการใช้งาน"
        )
    if user.is_locked:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="บัญชีถูกล็อก กรุณาลองใหม่ภายหลัง",
        )


async def _is_trusted_google_device(
    db: AsyncSession, user: Any, trusted_device_token: str | None
) -> bool:
    """True when the request carries a valid, non-expired trusted-device cookie."""
    if not trusted_device_token:
        return False
    salt = get_user_2fa_salt(user.hashed_password, user.totp_secret)
    parsed = read_trusted_device_token(trusted_device_token, user.id, salt)
    token_id = parsed.get("jti") if parsed else None
    if not isinstance(token_id, str) or not token_id:
        return False
    now = utils_utcnow()
    row = (
        await db.execute(
            select(TrustedDevice).where(
                TrustedDevice.user_id == user.id,
                TrustedDevice.token_id == token_id,
                TrustedDevice.salt_version == salt,
                TrustedDevice.revoked_at.is_(None),
                TrustedDevice.expires_at > now,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        return False
    row.last_used_at = now
    return True


def _verify_google_second_factor(
    user: Any, totp_code: str | None, recovery_code: str | None
) -> None:
    """Validate a TOTP or single-use recovery code for a 2FA-enabled account."""
    if totp_code:
        if not verify_totp(user.totp_secret or "", totp_code):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="รหัสยืนยันไม่ถูกต้อง",
            )
        return
    if recovery_code:
        hashes = load_recovery_hashes(user.totp_recovery_codes)
        index = match_recovery_code(recovery_code, hashes)
        if index is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="รหัสสำรองไม่ถูกต้องหรือถูกใช้ไปแล้ว",
            )
        hashes.pop(index)
        user.totp_recovery_codes = json.dumps(hashes)
        return
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="กรุณากรอกรหัสยืนยันสองขั้นตอน",
    )
