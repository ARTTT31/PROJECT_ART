"""Session endpoints: CSRF bootstrap, token refresh, the session probe and logout.

Split out of ``auth.py``; the paths and behaviour are unchanged.
"""

import logging
import secrets
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.cookies import COOKIE_OPTIONS
from app.core.database import get_db
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.security import decode_token
from app.core.utils import encode_user_cookie, user_cookie_payload
from app.api.dependencies import load_profile_columns, resolve_user_from_token
from app.models.session import UserSession
from app.schemas.response import ResponseModel
from app.services.audit_service import AuditService
from app.services.auth_service import AuthService
from app.services.user_service import UserService

from app.api.v1.endpoints.auth_shared import _AUTH_LIMIT

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/csrf")
async def get_csrf_token(request: Request):
    """Issue (or echo) the CSRF token used for double-submit validation.

    The token lives in a readable ``csrf_token`` cookie so the backend can compare
    it against the ``X-CSRF-Token`` header. The cookie cannot always be read by
    the browser (cross-site deployments), so the same value is returned in the
    body and cached by the client.
    """
    token = request.cookies.get("csrf_token") or secrets.token_urlsafe(32)
    response = JSONResponse(
        content={"result": "success", "data": {"csrf_token": token}}
    )
    response.set_cookie(
        key="csrf_token",
        value=token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
        httponly=False,
        **COOKIE_OPTIONS,
    )
    return response


@router.post("/refresh", response_model=ResponseModel)
@limiter.limit(_AUTH_LIMIT)
async def refresh_token(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """
    Refresh access token using refresh token from cookies (or body fallback)
    """
    auth_service = AuthService(db)

    # 1. Try to get refresh token from cookies
    refresh_token_val = request.cookies.get("refresh_token")

    # 2. Try to get it from request body if not in cookies
    if not refresh_token_val:
        try:
            body = await request.json()
            refresh_token_val = body.get("refresh_token")
        except Exception:
            pass

    if not refresh_token_val:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="ไม่พบ Refresh Token",
        )

    try:
        new_tokens = await auth_service.refresh_access_token(
            refresh_token_val, client_ip=get_real_client_ip(request)
        )

        resp = ResponseModel(
            result="success",
            message="รีเฟรชโทเค็นสำเร็จ",
            data={"token_type": "bearer"},
        )
        from fastapi.responses import JSONResponse

        response = JSONResponse(content=resp.model_dump())

        # Cookie attributes are environment-configurable for production HTTPS and local HTTP.
        response.set_cookie(
            key="access_token",
            value=new_tokens.access_token,
            max_age=settings.ACCESS_COOKIE_MAX_AGE,
            httponly=True,
            **COOKIE_OPTIONS,
        )
        if new_tokens.refresh_token:
            response.set_cookie(
                key="refresh_token",
                value=new_tokens.refresh_token,
                max_age=settings.REFRESH_COOKIE_MAX_AGE,
                httponly=True,
                **COOKIE_OPTIONS,
            )

        # Set user cookie so frontend has consistent state
        try:
            payload = decode_token(refresh_token_val)
            user_id = payload.get("user_id") if payload else None
            user_service = UserService(db)
            user = None
            if user_id:
                user = await user_service.get_user_by_id(user_id)
            elif payload and payload.get("sub"):
                sub_val = payload.get("sub")
                if isinstance(sub_val, str):
                    user = await user_service.get_user_by_email(sub_val)

            if user:
                user_data = {
                    "id": user.id,
                    "email": user.email,
                    "name": user.name or "User",
                    "role": user.role,
                    "two_factor_enabled": user.two_factor_enabled,
                    "avatar": getattr(user, "avatar", None),
                    "quick_links": getattr(user, "quick_links", None),
                    "main_menu": getattr(user, "main_menu", None),
                    "accessible_pages": getattr(user, "accessible_pages", None),
                }
                response.set_cookie(
                    key="user",
                    value=encode_user_cookie(user_cookie_payload(user_data)),
                    max_age=settings.REFRESH_COOKIE_MAX_AGE,
                    httponly=False,
                    **COOKIE_OPTIONS,
                )
        except Exception:
            pass

        return response

    except HTTPException as e:
        raise e
    except Exception:
        logger.exception("Unhandled error during token refresh")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="เกิดข้อผิดพลาดภายในระบบ กรุณาลองอีกครั้งภายหลัง",
        )


@router.get("/session")
async def get_session(request: Request, db: AsyncSession = Depends(get_db)):
    """
    Get current user session from HTTP-only cookies.
    Used by frontend after OAuth redirect to read tokens securely.

    The answer is ALWAYS derived from the signed JWT plus the DB — never from
    the client-writable ``user`` cookie — so an attacker cannot forge a role,
    and revoked / locked / disabled accounts are re-checked on every call
    (resolve_user_from_token also rejects refresh tokens).
    """
    access_token = request.cookies.get("access_token")

    if not access_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="ไม่พบ session กรุณาเข้าสู่ระบบใหม่",
        )

    try:
        user = await resolve_user_from_token(access_token, db)
    except HTTPException:
        raise

    # The auth lookup defers the large profile columns; this endpoint serves the
    # avatar and quick links, so they are re-selected here.
    await load_profile_columns(db, user, "avatar", "quick_links", "main_menu")

    user_data = {
        "id": user.id,
        "email": user.email,
        "name": user.name or "User",
        "role": user.role,
        "two_factor_enabled": user.two_factor_enabled,
        "avatar": getattr(user, "avatar", None),
        "quick_links": getattr(user, "quick_links", None),
        "main_menu": getattr(user, "main_menu", None),
        "accessible_pages": getattr(user, "accessible_pages", None),
    }

    return ResponseModel(
        result="success",
        message="พบ session ปัจจุบัน",
        data={
            "user": user_data,
        },
    )


class LogoutRequest(BaseModel):
    session_id: Optional[str] = None


@router.post("/logout", response_model=ResponseModel)
async def logout(
    request: Request,
    session_id: Optional[str] = None,
    body: Optional[LogoutRequest] = Body(None),
    db: AsyncSession = Depends(get_db),
):
    """
    Logout and invalidate session, clearing HTTP-only cookies.

    The session may be named in the body (never the query string, which is
    written to access logs) or omitted entirely, in which case the caller's own
    ``sid`` from the access-token cookie is revoked.
    """
    auth_service = AuthService(db)
    audit_service = AuditService(db)
    client_ip = get_real_client_ip(request)
    user_agent = request.headers.get("user-agent")

    # Identify the caller from their own cookies. Revoking whatever session id
    # arrives in the query string let anyone sign another account out if they
    # learned its id (ids appear in URLs and logs).
    caller_id: Optional[int] = None
    caller_sid: Optional[str] = None
    for cookie_name in ("access_token", "refresh_token"):
        payload = decode_token(request.cookies.get(cookie_name) or "")
        if not payload:
            continue
        raw_id = payload.get("user_id")
        try:
            caller_id = int(raw_id) if raw_id is not None else None
        except (TypeError, ValueError):
            caller_id = None
        raw_sid = payload.get("sid")
        caller_sid = raw_sid if isinstance(raw_sid, str) and raw_sid else None
        if caller_id is not None:
            break

    requested_session = session_id or (body.session_id if body else None)
    target_session = requested_session or caller_sid

    from fastapi.responses import JSONResponse

    response = JSONResponse(content={"result": "success", "message": "ออกจากระบบสำเร็จ"})

    # Clear cookies (must match the same samesite/secure attributes used when setting them)
    response.delete_cookie("access_token", **COOKIE_OPTIONS)
    response.delete_cookie("refresh_token", **COOKIE_OPTIONS)
    response.delete_cookie("user", **COOKIE_OPTIONS)
    # Drop the CSRF token too so the next login starts from a clean state.
    response.delete_cookie("csrf_token", **COOKIE_OPTIONS)

    # The step-up proof is scoped to this session and minutes-long; a sign-out
    # must not leave it behind for whatever runs next in this browser.
    # (`trusted_device` is intentionally preserved across sign-out so the
    # 30-day "Trust this device" preference works on the next login; users can
    # still revoke any trusted browser from Profile → Security.)
    response.delete_cookie("step_up", **COOKIE_OPTIONS)

    # Invalidate session in DB if session_id is provided
    try:
        if target_session:
            stmt = select(UserSession).where(UserSession.session_id == target_session)
            result = await db.execute(stmt)
            session_obj = result.scalar_one_or_none()

            if session_obj is None:
                # Already revoked (or invented): logout stays idempotent.
                return response

            if caller_id is None or session_obj.user_id != caller_id:
                logger.warning(
                    "Refusing to revoke session that does not belong to the caller"
                )
                return response

            await auth_service.logout(target_session)
            await audit_service.log_action(
                action="LOGOUT",
                user_id=session_obj.user_id,
                details="Logged out the caller's own session",
                ip_address=client_ip,
                user_agent=user_agent,
            )
            await db.commit()

        return response

    except Exception as e:
        logger.info("[LOGOUT] Error: %s", e)
        return response
