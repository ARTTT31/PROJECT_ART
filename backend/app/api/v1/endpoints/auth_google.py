"""Google OAuth endpoints: the consent redirect, the id_token exchange and the
authorization-code callback.

Split out of ``auth.py``; the paths and behaviour are unchanged. All three
endpoints share the provisioning rules, so they live together.
"""

import json
import logging
import os
import secrets
from typing import Any, List
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from google.oauth2 import id_token as google_id_token
    from google.auth.transport import requests as google_requests

    _GOOGLE_AUTH_AVAILABLE = True
except ImportError:
    google_id_token = None  # type: ignore[assignment]
    google_requests = None  # type: ignore[assignment]
    _GOOGLE_AUTH_AVAILABLE = False

from app.core.config import settings
from app.core.cookies import COOKIE_OPTIONS
from app.core.database import get_db
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.security import (
    create_access_token,
    create_refresh_token,
    get_user_2fa_salt,
    new_refresh_jti,
    read_trusted_device_token,
)
from app.core.totp import (
    load_recovery_hashes,
    match_recovery_code,
    verify as verify_totp,
)
from app.core.utils import encode_user_cookie, user_cookie_payload, utcnow as utils_utcnow
from app.models.trusted_device import TrustedDevice
from app.schemas.user import UserCreate
from app.services.user_service import UserService

from app.api.v1.endpoints.auth_shared import (
    _AUTH_LIMIT,
    _REGISTRATION_CLOSED_MESSAGE,
    _SIGNIN_PENDING_MESSAGE,
    _SIGNIN_REJECTED_MESSAGE,
    _create_user_session,
    _google_error_redirect,
)

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/google")
async def google_login(request: Request):
    """Redirect to Google's OAuth 2.0 consent screen"""
    try:
        client_id = settings.require_google_client_id()
    except RuntimeError as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(e),
        )
    redirect_uri = settings.get_google_redirect_uri()

    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "access_type": "offline",
        "prompt": "select_account",
        # OAuth CSRF protection: verified in /google/callback via compare_digest.
        "state": secrets.token_urlsafe(32),
    }

    url = f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"
    response = RedirectResponse(url)
    response.set_cookie(
        key="oauth_state",
        value=params["state"],
        max_age=600,  # state is single-use for ~the login round-trip (10 min)
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        path="/",
    )
    return response


def _get_valid_client_ids() -> List[str]:
    """Return the list of accepted Google client IDs from the environment.

    Configured via the comma-separated ``GOOGLE_VALID_CLIENT_IDS`` env var so that
    valid Web/Android client IDs are not hardcoded in source. Falls back to the
    single primary client ID if the multi-ID list is not set.
    """
    multi = os.getenv("GOOGLE_VALID_CLIENT_IDS", "").strip()
    ids = [cid.strip() for cid in multi.split(",") if cid.strip()]
    if not ids:
        try:
            ids = [settings.require_google_client_id()]
        except RuntimeError:
            ids = []
    return ids


def _get_allowed_google_domains() -> List[str]:
    """Domains allowed for Google AUTO-PROVISIONING (owner policy, T13).

    Read at call time from ``GOOGLE_ALLOWED_DOMAINS`` (comma-separated). An
    empty list means no domain restriction; that is only acceptable when
    ``GOOGLE_SIGNUP_ENABLED`` is intentionally on for an open deployment.
    """
    # The settings accessor falls back to .env; reading os.getenv() directly
    # silently ignored a value that only existed in the dotenv file.
    multi = settings.GOOGLE_ALLOWED_DOMAINS
    return [d.strip().lower() for d in multi.split(",") if d.strip()]


def _check_google_provisioning_domain(
    email: str, verified_info: dict, allowed_domains: List[str]
) -> None:
    """Reject provisioning for emails outside the allowed hosted domains.

    The email domain must be in the allow-list, and when the token carries an
    ``hd`` claim (Workspace accounts) that claim must agree with the list too,
    so a Workspace user cannot claim an address whose domain merely LOOKS allowed.
    Empty ``allowed_domains`` means the deployment has no domain policy.
    """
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
    """Create the account a first Google sign-in implies.

    With ``GOOGLE_SIGNUP_ENABLED`` true the account is created usable, whatever
    ``REGISTRATION_MODE`` says. The default (false) makes creation follow the
    mode: ``approval`` creates the row inactive and pending so the caller refuses
    to sign in and the admin sees the request, and ``closed`` never reaches here
    (the caller refused it first).

    The insert can lose a race with a concurrent sign-in for the same address,
    in which case the lookup is retried instead of failing the login.
    """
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
    # Google already verified the address before we ever saw it, so the account
    # is born verified and never passes through the verification flow.
    created.email_verified_at = utils_utcnow()
    await user_service.db.commit()
    await user_service.db.refresh(created)
    return created


def _assert_google_provisioning_allowed() -> None:
    """Refuse to CREATE an account from a Google sign-in when signups are off.

    Only consulted for a first sign-in (no account exists yet). The default
    (``GOOGLE_SIGNUP_ENABLED=false``) makes Google creation follow
    ``REGISTRATION_MODE`` (``closed`` refuses, ``approval`` queues the request);
    set it to true only when Google-driven signup is intended. Existing accounts
    can always sign in, in every mode.
    """
    if settings.GOOGLE_SIGNUP_ENABLED:
        return
    if settings.REGISTRATION_MODE == "closed":
        logger.warning("GOOGLE_AUTH: provisioning refused (REGISTRATION_MODE=closed)")
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_REGISTRATION_CLOSED_MESSAGE,
        )


def _assert_signin_allowed(user: Any) -> None:
    """Refuse to hand tokens to an account that may not sign in.

    ``AuthService.login`` applies these rules to password logins, but both Google
    entry points used to issue cookies first and leave the rejection to the next
    API call — so a suspended or still-unapproved account could finish the OAuth
    round trip and only then meet a bare 403.
    """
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


@router.post("/google/verify-token")
@limiter.limit(_AUTH_LIMIT)
async def google_verify_token(
    token_request: dict, request: Request, db: AsyncSession = Depends(get_db)
):
    """Verify a Google id_token and issue JWT via HTTP-only cookies.

    🔒 SECURITY: the token *audience* must be one of the configured
    GOOGLE_VALID_CLIENT_IDS — a token issued to any other OAuth client is
    rejected with 401 even when its signature and email are valid.
    The legacy ``access_token``/userinfo login path was removed: userinfo
    responses carry no verifiable audience, so any client's token could be
    replayed here to sign in as the token's owner.
    """
    id_token_jwt = token_request.get("id_token")

    if not id_token_jwt:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Missing id_token from request"
        )

    valid_client_ids = _get_valid_client_ids()
    if not valid_client_ids:
        # Fail closed: without an allow-list we cannot validate the audience,
        # so Google login is intentionally disabled instead of accepting any.
        logger.error("GOOGLE_AUTH: GOOGLE_VALID_CLIENT_IDS not configured")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Google login is not configured",
        )

    verified_info = None

    # 1. Try local verification via google-auth library
    if _GOOGLE_AUTH_AVAILABLE:
        try:
            request_adapter = google_requests.Request()
            verified_info = google_id_token.verify_oauth2_token(
                id_token_jwt,
                request_adapter,
                clock_skew_in_seconds=30,
            )
        except Exception as e:
            logger.info(f"[GOOGLE_AUTH] Local verification error, trying Google API fallback: {e}")

    # 2. Fallback: Verify directly with Google's official tokeninfo REST API
    if not verified_info:
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                tokeninfo_resp = await client.get(
                    "https://oauth2.googleapis.com/tokeninfo",
                    params={"id_token": id_token_jwt},
                )
            if tokeninfo_resp.status_code == 200:
                verified_info = tokeninfo_resp.json()
            else:
                try:
                    error_detail = tokeninfo_resp.json().get("error_description", "Invalid ID token")
                except Exception:
                    error_detail = "Invalid ID token"
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"Google token verification failed: {error_detail}",
                )
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Google token verification network error: {type(e).__name__}",
            )

    if not verified_info:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not verify Google token",
        )

    # 🔒 SECURITY: mandatory audience check — fail closed, always.
    token_aud = verified_info.get("aud")
    token_azp = verified_info.get("azp")
    if token_aud not in valid_client_ids and token_azp not in valid_client_ids:
        logger.warning(
            "GOOGLE_AUTH: token audience '%s' (azp: '%s') not in configured "
            "client IDs: %s",
            token_aud,
            token_azp,
            valid_client_ids,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token audience mismatch",
        )

    # Extract verified user info
    email = verified_info.get("email")
    name = verified_info.get("name") or verified_info.get("given_name") or "Google User"

    if not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Google account must have a verified email address",
        )

    # Ensure email is verified per Google
    email_verified = str(verified_info.get("email_verified", "")).lower() in ("true", "1")
    if not email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Google email not verified"
        )

    # Find or create user — provisioning is domain-restricted (owner policy, T13)
    # and gated by REGISTRATION_MODE: a closed deployment creates nothing here.
    # Find or create the account. The provisioning gates apply ONLY when no
    # account exists yet: an existing account must always be able to sign in
    # (running the gates first used to refuse even accounts that exist).
    try:
        user_service = UserService(db)
        user = await user_service.get_user_by_email(email)
        if not user:
            _check_google_provisioning_domain(
                email, verified_info, _get_allowed_google_domains()
            )
            _assert_google_provisioning_allowed()
            user = await _provision_google_user(user_service, email, name)

        if not user:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to create or retrieve user",
            )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Error during Google token verify user fetch")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="เกิดข้อผิดพลาดภายในระบบ กรุณาลองอีกครั้งภายหลัง",
        )

    # Only an approved, active account may complete the round trip.
    _assert_signin_allowed(user)

    if getattr(user, "totp_enabled", False):
        trusted = await _is_trusted_google_device(
            db, user, request.cookies.get("trusted_device")
        )
        if not trusted:
            totp_code = str(token_request.get("totp_code") or "").strip() or None
            recovery_code = str(token_request.get("recovery_code") or "").strip() or None
            if not totp_code and not recovery_code:
                return {
                    "result": "totp_required",
                    "message": "กรอกรหัส 6 หลักจากแอป Authenticator เพื่อเข้าสู่ระบบ",
                    "data": {"totp_required": True},
                }
            _verify_google_second_factor(user, totp_code, recovery_code)

    # Issue tokens — with a real UserSession row + sid so logout/revoke works.
    client_ip_tok = get_real_client_ip(request)
    user_agent_tok = request.headers.get("user-agent")
    refresh_jti = new_refresh_jti()
    session_id = await _create_user_session(
        db, user, client_ip_tok, user_agent_tok, refresh_jti
    )
    access_jwt = create_access_token(
        data={"sub": user.email, "user_id": user.id, "sid": session_id}
    )
    refresh_jwt = create_refresh_token(
        data={"sub": user.email, "user_id": user.id, "sid": session_id},
        jti=refresh_jti,
    )

    # Create response
    user_data = {
        "id": user.id,
        "email": user.email,
        "name": name or user.name or "User",
        "role": user.role,
        "two_factor_enabled": user.two_factor_enabled,
        "avatar": user.avatar,
        "quick_links": user.quick_links,
        "main_menu": getattr(user, "main_menu", None),
        "accessible_pages": getattr(user, "accessible_pages", None),
    }

    response = JSONResponse(content={"result": "success", "data": {"user": user_data}})

    response.set_cookie(
        key="access_token",
        value=access_jwt,
        max_age=settings.ACCESS_COOKIE_MAX_AGE,
        httponly=True,
        **COOKIE_OPTIONS,
    )
    response.set_cookie(
        key="refresh_token",
        value=refresh_jwt,
        max_age=settings.REFRESH_COOKIE_MAX_AGE,
        httponly=True,
        **COOKIE_OPTIONS,
    )
    response.set_cookie(
        key="user",
        value=encode_user_cookie(user_cookie_payload(user_data)),
        max_age=settings.REFRESH_COOKIE_MAX_AGE,
        httponly=False,
        **COOKIE_OPTIONS,
    )
    response.set_cookie(
        key="csrf_token",
        value=secrets.token_urlsafe(32),
        max_age=settings.REFRESH_COOKIE_MAX_AGE,
        httponly=False,
        **COOKIE_OPTIONS,
    )

    return response


async def _finish_google_callback(
    *,
    request: Request,
    code: str,
    client_id: str,
    client_secret: str,
    redirect_uri: str,
    frontend_redirect: str,
    db: AsyncSession,
) -> RedirectResponse:
    """Exchange the code, verify the id_token, then sign the user in."""
    # Exchange code for tokens
    token_url = "https://oauth2.googleapis.com/token"
    data = {
        "code": code,
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": redirect_uri,
        "grant_type": "authorization_code",
    }

    # httpx (async) instead of sync `requests`: this endpoint runs inside the
    # event loop, and a blocking call would stall every concurrent request.
    async with httpx.AsyncClient(timeout=10) as client:
        token_resp = await client.post(token_url, data=data)
    if token_resp.status_code != 200:
        logger.warning(
            "Google token exchange failed: status=%s body=%s",
            token_resp.status_code,
            token_resp.text[:200],
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to exchange code for token",
        )

    token_json = token_resp.json()
    id_token_jwt = token_json.get("id_token")

    if not id_token_jwt:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No id_token received from Google",
        )

    # ✅ SECURE: Verify id_token signature and audience using google-auth library
    try:
        request_adapter = google_requests.Request()
        verified_info = google_id_token.verify_oauth2_token(
            id_token_jwt,
            request_adapter,
            client_id,
            clock_skew_in_seconds=30,  # Allow up to 30s clock skew
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Google token verification failed: {str(e)}",
        )

    if verified_info.get("aud") != client_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token audience mismatch",
        )

    email = verified_info.get("email")
    name = verified_info.get("name") or verified_info.get("given_name") or "Google User"

    if not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Google account must have a verified email address",
        )

    if not verified_info.get("email_verified", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Google email not verified"
        )

    # Find or create user — provisioning is domain-restricted (owner policy, T13)
    # and gated by REGISTRATION_MODE: a closed deployment creates nothing here.
    # Provisioning gates apply only to a first sign-in (see /google/verify-token).
    user_service = UserService(db)
    user = await user_service.get_user_by_email(email)
    if not user:
        _check_google_provisioning_domain(
            email, verified_info, _get_allowed_google_domains()
        )
        _assert_google_provisioning_allowed()
        user = await _provision_google_user(user_service, email, name)

    if not user:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create or retrieve user",
        )

    # Only an approved, active account may complete the round trip.
    _assert_signin_allowed(user)

    if getattr(user, "totp_enabled", False):
        trusted = await _is_trusted_google_device(
            db, user, request.cookies.get("trusted_device")
        )
        if not trusted:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    "บัญชีนี้เปิดใช้งานการยืนยันสองขั้นตอน (2FA) "
                    "กรุณาเข้าสู่ระบบด้วยอีเมลและรหัสผ่านเพื่อกรอกรหัส OTP"
                ),
            )

    # Issue tokens — with a real UserSession row + sid so logout/revoke works.
    refresh_jti = new_refresh_jti()
    session_id = await _create_user_session(
        db, user,
        get_real_client_ip(request),
        request.headers.get("user-agent"),
        refresh_jti,
    )
    access_jwt = create_access_token(
        data={"sub": user.email, "user_id": user.id, "sid": session_id}
    )
    refresh_jwt = create_refresh_token(
        data={"sub": user.email, "user_id": user.id, "sid": session_id},
        jti=refresh_jti,
    )

    user_data = {
        "id": user.id,
        "email": user.email,
        "name": name or user.name or "User",
        "role": user.role,
        "two_factor_enabled": user.two_factor_enabled,
        "avatar": user.avatar,
        "quick_links": user.quick_links,
        "main_menu": getattr(user, "main_menu", None),
        "accessible_pages": getattr(user, "accessible_pages", None),
    }

    redirect_url = f"{frontend_redirect}/login-success"
    response = RedirectResponse(url=redirect_url)
    # The single-use state cookie is consumed on success.
    response.delete_cookie(
        "oauth_state", samesite="lax", secure=settings.COOKIE_SECURE, path="/"
    )

    response.set_cookie(
        key="access_token",
        value=access_jwt,
        max_age=settings.ACCESS_COOKIE_MAX_AGE,
        httponly=True,
        **COOKIE_OPTIONS,
    )
    response.set_cookie(
        key="refresh_token",
        value=refresh_jwt,
        max_age=settings.REFRESH_COOKIE_MAX_AGE,
        httponly=True,
        **COOKIE_OPTIONS,
    )
    response.set_cookie(
        key="user",
        value=encode_user_cookie(user_cookie_payload(user_data)),
        max_age=settings.REFRESH_COOKIE_MAX_AGE,
        httponly=False,
        **COOKIE_OPTIONS,
    )
    response.set_cookie(
        key="csrf_token",
        value=secrets.token_urlsafe(32),
        max_age=settings.REFRESH_COOKIE_MAX_AGE,
        httponly=False,
        **COOKIE_OPTIONS,
    )
    return response


@router.get("/google/callback")
async def google_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Finish the Google authorization-code flow and set the session cookies.

    Every refusal a person can reach is turned into a redirect to the login page
    carrying ``google_error`` — this URL is the browser's landing page, so an
    ``HTTPException`` here used to strand the user on raw JSON with no way back.
    The missing / mismatched ``state`` case stays a 400: it means the callback
    did not come from the flow this browser started, and no code is exchanged.
    """
    frontend_redirect = os.getenv("FRONTEND_URL", "http://localhost:3000")

    if not _GOOGLE_AUTH_AVAILABLE:
        logger.error("GOOGLE_AUTH: google-auth library not installed")
        return _google_error_redirect(
            frontend_redirect,
            "ระบบยังไม่พร้อมให้เข้าสู่ระบบด้วย Google กรุณาติดต่อผู้ดูแลระบบ",
        )
    try:
        client_id = settings.require_google_client_id()
        client_secret = settings.require_google_client_secret()
    except RuntimeError as e:
        logger.error("GOOGLE_AUTH: callback misconfigured: %s", e)
        return _google_error_redirect(
            frontend_redirect,
            "ระบบยังไม่พร้อมให้เข้าสู่ระบบด้วย Google กรุณาติดต่อผู้ดูแลระบบ",
        )
    redirect_uri = settings.get_google_redirect_uri()

    # 🔒 OAuth CSRF protection: the state must match the one we issued in
    # /google and stored in the oauth_state cookie. Reject BEFORE exchanging
    # the code, so an attacker-supplied code is never redeemed.
    cookie_state = request.cookies.get("oauth_state") or ""
    query_state = state or ""
    if (
        not cookie_state
        or not query_state
        or not secrets.compare_digest(cookie_state, query_state)
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing or invalid OAuth state",
        )

    # "Cancel" on the consent screen comes back as ?error=access_denied with no
    # code; a code-less callback without it is simply malformed. Either way this
    # is the user's own browser, so it returns to the login page with a message.
    if error or not code:
        logger.info("GOOGLE_AUTH: callback without a code (error=%s)", error)
        return _google_error_redirect(
            frontend_redirect, "การเข้าสู่ระบบด้วย Google ถูกยกเลิก กรุณาลองอีกครั้ง"
        )

    try:
        return await _finish_google_callback(
            request=request,
            code=code,
            client_id=client_id,
            client_secret=client_secret,
            redirect_uri=redirect_uri,
            frontend_redirect=frontend_redirect,
            db=db,
        )
    except HTTPException as exc:
        logger.warning(
            "GOOGLE_AUTH: callback refused (%s): %s", exc.status_code, exc.detail
        )
        return _google_error_redirect(frontend_redirect, str(exc.detail))
    except Exception:
        logger.exception("GOOGLE_AUTH: unexpected error during callback")
        return _google_error_redirect(
            frontend_redirect, "เกิดข้อผิดพลาดในระบบ กรุณาลองอีกครั้งภายหลัง"
        )
