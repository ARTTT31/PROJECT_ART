"""Google OAuth endpoints: the consent redirect, the id_token exchange and the
authorization-code callback.

Provisioning, domain-policy and second-factor helpers live in
``auth_google_helpers.py`` and are re-exported here for callers and tests.
"""

import logging
import os
import secrets
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token as google_id_token

    _GOOGLE_AUTH_AVAILABLE = True
except ImportError:
    google_id_token = None  # type: ignore[assignment]
    google_requests = None  # type: ignore[assignment]
    _GOOGLE_AUTH_AVAILABLE = False

from app.api.v1.endpoints.auth_google_helpers import (
    _assert_google_provisioning_allowed,
    _assert_signin_allowed,
    _check_google_provisioning_domain,
    _get_allowed_google_domains,
    _get_valid_client_ids,
    _is_trusted_google_device,
    _provision_google_user,
    _verify_google_second_factor,
)
from app.api.v1.endpoints.auth_shared import (
    _AUTH_LIMIT,
    _create_user_session,
    _google_error_redirect,
)
from app.core.config import settings
from app.core.cookies import COOKIE_OPTIONS
from app.core.database import get_db
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.security import (
    create_access_token,
    create_refresh_token,
    new_refresh_jti,
)
from app.core.utils import encode_user_cookie, user_cookie_payload
from app.services.user_service import UserService

router = APIRouter()
logger = logging.getLogger(__name__)

__all__ = [
    "router",
    "_GOOGLE_AUTH_AVAILABLE",
    "google_id_token",
    "google_requests",
    "_get_valid_client_ids",
    "_get_allowed_google_domains",
    "_check_google_provisioning_domain",
    "_provision_google_user",
    "_assert_google_provisioning_allowed",
    "_assert_signin_allowed",
    "_is_trusted_google_device",
    "_verify_google_second_factor",
]


def _set_auth_cookies(
    response: JSONResponse | RedirectResponse,
    access_jwt: str,
    refresh_jwt: str,
    user_data: dict,
) -> None:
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


def _user_payload(user, name: str) -> dict:
    return {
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


@router.get("/google")
async def google_login(request: Request):
    """Redirect to Google's OAuth 2.0 consent screen."""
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
        "state": secrets.token_urlsafe(32),
    }

    url = f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"
    response = RedirectResponse(url)
    response.set_cookie(
        key="oauth_state",
        value=params["state"],
        max_age=600,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        path="/",
    )
    return response


@router.post("/google/verify-token")
@limiter.limit(_AUTH_LIMIT)
async def google_verify_token(
    token_request: dict, request: Request, db: AsyncSession = Depends(get_db)
):
    """Verify a Google id_token and issue JWT via HTTP-only cookies."""
    id_token_jwt = token_request.get("id_token")
    if not id_token_jwt:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Missing id_token from request"
        )

    valid_client_ids = _get_valid_client_ids()
    if not valid_client_ids:
        logger.error("GOOGLE_AUTH: GOOGLE_VALID_CLIENT_IDS not configured")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Google login is not configured",
        )

    verified_info = None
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

    token_aud = verified_info.get("aud")
    token_azp = verified_info.get("azp")
    if token_aud not in valid_client_ids and token_azp not in valid_client_ids:
        logger.warning(
            "GOOGLE_AUTH: token audience '%s' (azp: '%s') not in configured client IDs: %s",
            token_aud,
            token_azp,
            valid_client_ids,
        )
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

    email_verified = str(verified_info.get("email_verified", "")).lower() in ("true", "1")
    if not email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Google email not verified"
        )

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

    refresh_jti = new_refresh_jti()
    session_id = await _create_user_session(
        db, user, get_real_client_ip(request), request.headers.get("user-agent"), refresh_jti
    )
    access_jwt = create_access_token(
        data={"sub": user.email, "user_id": user.id, "sid": session_id}
    )
    refresh_jwt = create_refresh_token(
        data={"sub": user.email, "user_id": user.id, "sid": session_id},
        jti=refresh_jti,
    )
    user_data = _user_payload(user, name)
    response = JSONResponse(content={"result": "success", "data": {"user": user_data}})
    _set_auth_cookies(response, access_jwt, refresh_jwt, user_data)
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
    async with httpx.AsyncClient(timeout=10) as client:
        token_resp = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            },
        )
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

    id_token_jwt = token_resp.json().get("id_token")
    if not id_token_jwt:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No id_token received from Google",
        )

    try:
        request_adapter = google_requests.Request()
        verified_info = google_id_token.verify_oauth2_token(
            id_token_jwt,
            request_adapter,
            client_id,
            clock_skew_in_seconds=30,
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

    refresh_jti = new_refresh_jti()
    session_id = await _create_user_session(
        db, user, get_real_client_ip(request), request.headers.get("user-agent"), refresh_jti
    )
    access_jwt = create_access_token(
        data={"sub": user.email, "user_id": user.id, "sid": session_id}
    )
    refresh_jwt = create_refresh_token(
        data={"sub": user.email, "user_id": user.id, "sid": session_id},
        jti=refresh_jti,
    )
    user_data = _user_payload(user, name)
    response = RedirectResponse(url=f"{frontend_redirect}/login-success")
    response.delete_cookie(
        "oauth_state", samesite="lax", secure=settings.COOKIE_SECURE, path="/"
    )
    _set_auth_cookies(response, access_jwt, refresh_jwt, user_data)
    return response


@router.get("/google/callback")
async def google_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Finish the Google authorization-code flow and set the session cookies."""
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
