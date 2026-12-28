"""Login and self-registration endpoints.

The rest of the old 1,660-line module lives beside this one: Google OAuth in
``auth_google.py``, the session/CSRF endpoints in ``auth_session.py`` and the
account-email flows in ``auth_account.py``. Each module owns its own router and
they are mounted together here, so the public paths are unchanged.
"""

import logging
import secrets

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.cookies import COOKIE_OPTIONS
from app.core.database import get_db
from app.core.disposable_email import is_disposable_email
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.turnstile import verify_turnstile
from app.core.utils import encode_user_cookie, user_cookie_payload
from app.schemas.response import ResponseModel
from app.schemas.user import UserLogin, UserRegister
from app.services import email_service
from app.services.audit_service import AuditService
from app.services.auth_service import AuthService
from app.services.registration_policy import get_effective_registration_mode
from app.services.user_service import UserService

from app.api.v1.endpoints import auth_account, auth_google, auth_session
from app.api.v1.endpoints.auth_shared import (
    _AUTH_LIMIT,
    _CAPTCHA_REQUIRED_MESSAGE,
    _REGISTRATION_CLOSED_MESSAGE,
    _REGISTRATION_PENDING_MESSAGE,
    _mask_identifier,
    _send_new_device_notice,
    _send_trusted_device_notice,
    _send_verification_email,
)

router = APIRouter()
logger = logging.getLogger(__name__)


async def _collect_admin_targets(db: AsyncSession) -> list[tuple[str, str]]:
    """Snapshot active admin email addresses while the request DB session is open."""
    targets: list[tuple[str, str]] = []
    for admin in await UserService(db).get_active_admins():
        if admin.email:
            targets.append((admin.email, admin.name or ""))
    return targets


async def _send_admin_request_notices(
    targets: list[tuple[str, str]],
    applicant_email: str,
    review_url: str,
) -> None:
    """Best-effort admin email notifications run in BackgroundTasks (no DB session)."""
    service = email_service.get_email_service()
    for admin_email, admin_name in targets:
        try:
            await service.send(
                email_service.admin_new_request_email(
                    admin_email, admin_name, applicant_email, review_url
                )
            )
        except Exception:
            logger.warning("admin new-request notice could not be sent", exc_info=True)


# Convenience rate-limit strings — pulled from config but evaluated once at import.
# SlowAPI "limit" strings are static decorator values, so we build them up-front.


@router.post("/login", response_model=ResponseModel)
@limiter.limit(_AUTH_LIMIT)
async def login(
    request: Request,
    user_login: UserLogin,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    """
    Login endpoint

    Returns JWT access token and refresh token
    """
    auth_service = AuthService(db)
    audit_service = AuditService(db)

    # Get client IP & User Agent
    client_ip = get_real_client_ip(request)
    user_agent = request.headers.get("user-agent")
    trusted_device_cookie = request.cookies.get("trusted_device")

    try:
        result = await auth_service.login(
            email=user_login.email,
            password=user_login.password,
            session_id=user_login.session_id,
            user_agent=user_login.user_agent,
            device_label=user_login.device_label,
            ip_address=client_ip,
            totp_code=user_login.totp_code,
            recovery_code=user_login.recovery_code,
            trust_device=user_login.trust_device,
            trusted_device_token=trusted_device_cookie,
        )

        # Password proven, second factor missing: ask for the code. Deliberately
        # a 200 with its own result, so the client does not treat it as an error
        # and the attempt is not counted as a failure.
        if result.get("totp_required"):
            return ResponseModel(
                result="totp_required",
                message="กรอกรหัส 6 หลักจากแอป Authenticator เพื่อเข้าสู่ระบบ",
                data={"totp_required": True},
            )

        # Log success (committed by auth_service.login)
        await audit_service.log_action(
            action="LOGIN_SUCCESS",
            user_id=result["user"]["id"],
            details=f"User logged in using {user_login.device_label or 'unknown device'}",
            ip_address=client_ip,
            user_agent=user_agent,
        )
        # Three events that explain *how* a sign-in passed the second factor,
        # or that it skipped it. Without them an audit row says "logged in" and
        # nothing accounts for the missing code.
        # Only the first skip per device per day: every sign-in is already a
        # LOGIN_SUCCESS row, and repeating this beside it drowns the trail.
        if result.get("trusted_device_audit_due"):
            await audit_service.log_action(
                action="TRUSTED_DEVICE_USED",
                user_id=result["user"]["id"],
                details="Second factor skipped: this browser is trusted",
                ip_address=client_ip,
                user_agent=user_agent,
            )
        if user_login.recovery_code:
            await audit_service.log_action(
                action="2FA_RECOVERY_CODE_USED",
                user_id=result["user"]["id"],
                details="Signed in with a single-use recovery code",
                ip_address=client_ip,
                user_agent=user_agent,
            )
        await db.commit()

        # 🛡️ SECURITY: Set tokens as HTTP-only cookies (mitigating XSS token theft)
        # We exclude tokens from the JSON response body.
        if result.get("new_device") and result["user"].get("email"):
            background_tasks.add_task(
                _send_new_device_notice,
                result["user"]["email"],
                result["user"].get("name") or "",
                result.get("device_label") or "ไม่ทราบอุปกรณ์",
                result.get("ip_address"),
            )

        response_data = {"session_id": result["session_id"], "user": result["user"]}

        resp = ResponseModel(
            result="success",
            message="เข้าสู่ระบบสำเร็จ",
            data=response_data,
        )
        from fastapi.responses import JSONResponse

        response = JSONResponse(content=resp.model_dump())

        # Cookie attributes are environment-configurable for production HTTPS and local HTTP.
        response.set_cookie(
            key="access_token",
            value=result["access_token"],
            max_age=settings.ACCESS_COOKIE_MAX_AGE,
            httponly=True,
            **COOKIE_OPTIONS,
        )
        response.set_cookie(
            key="refresh_token",
            value=result["refresh_token"],
            max_age=settings.REFRESH_COOKIE_MAX_AGE,
            httponly=True,
            **COOKIE_OPTIONS,
        )
        # Non-httpOnly user data cookie (read by frontend for quick display/hydration).
        # Percent-encoded: a raw json.dumps value gets quoted/escaped by the cookie
        # serialiser into a shape document.cookie readers cannot parse.
        response.set_cookie(
            key="user",
            value=encode_user_cookie(user_cookie_payload(response_data["user"])),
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
        if result.get("issue_trusted_device_token"):
            response.set_cookie(
                key="trusted_device",
                value=result["issue_trusted_device_token"],
                max_age=settings.TRUSTED_DEVICE_COOKIE_MAX_AGE,
                httponly=True,
                **COOKIE_OPTIONS,
            )
            await audit_service.log_action(
                action="TRUSTED_DEVICE_ISSUED",
                user_id=result["user"]["id"],
                details=(
                    "Browser trusted for "
                    f"{settings.TRUSTED_DEVICE_EXPIRE_DAYS} days: "
                    f"{result.get('device_label') or 'unknown device'}"
                ),
                ip_address=client_ip,
                user_agent=user_agent,
            )
            await db.commit()
            if result["user"].get("email"):
                background_tasks.add_task(
                    _send_trusted_device_notice,
                    result["user"]["email"],
                    result["user"].get("name") or "",
                    result.get("device_label") or "ไม่ทราบอุปกรณ์",
                    result.get("ip_address"),
                    settings.TRUSTED_DEVICE_EXPIRE_DAYS,
                )
        return response

    except HTTPException as e:
        logger.info(f"[LOGIN] HTTPException: {e.status_code} - {e.detail}")
        await audit_service.log_action(
            action="LOGIN_FAILED",
            details=(
                f"Failed login attempt for {_mask_identifier(user_login.email)}: "
                f"{e.detail}"
            ),
            ip_address=client_ip,
            user_agent=user_agent,
        )
        await db.commit()
        raise e
    except Exception as e:
        # logger.exception keeps the traceback (the previous print() bypassed the
        # logging configuration entirely, so this never reached log aggregation).
        logger.exception("Unhandled error during login for %s", user_login.email)
        await audit_service.log_action(
            action="LOGIN_FAILED",
            details=(
                f"System error during login for {_mask_identifier(user_login.email)}: "
                f"{type(e).__name__}"
            ),
            ip_address=client_ip,
            user_agent=user_agent,
        )
        await db.commit()
        # A generic 500 body: the exception text can carry internal details
        # (DB URLs, library paths) which must not reach the client. The full
        # context stays in the server log above.
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="เกิดข้อผิดพลาดภายในระบบ กรุณาลองอีกครั้งภายหลัง",
        )


@router.post(
    "/register", response_model=ResponseModel, status_code=status.HTTP_201_CREATED
)
@limiter.limit(_AUTH_LIMIT)
async def register(
    user_register: UserRegister,
    request: Request,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    """
    Register new user

    Accepts ``UserRegister`` — no ``role`` field — so an anonymous caller can
    never create an admin account. The server assigns role="user".

    Note: In production, you may want to restrict this endpoint
    or add email verification
    """
    auth_service = AuthService(db)
    audit_service = AuditService(db)
    user_service = UserService(db)
    client_ip = get_real_client_ip(request)
    user_agent = request.headers.get("user-agent")
    mode = await get_effective_registration_mode(db)

    # ── closed (the default): nobody self-registers ──────────────────────
    # The refusal is logged on purpose: an admin reading the audit trail can see
    # how many people knocked while sign-ups were shut.
    if mode == "closed":
        await audit_service.log_action(
            action="USER_REGISTER_BLOCKED",
            details=(
                "Self-registration refused (REGISTRATION_MODE=closed) for "
                f"{_mask_identifier(user_register.email)}"
            ),
            ip_address=client_ip,
            user_agent=user_agent,
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_REGISTRATION_CLOSED_MESSAGE,
        )

    # ── Abuse checks (only meaningful when sign-ups are open at all) ──────
    if is_disposable_email(user_register.email):
        await audit_service.log_action(
            action="USER_REGISTER_BLOCKED",
            details=(
                "Disposable email domain refused: "
                f"{_mask_identifier(user_register.email)}"
            ),
            ip_address=client_ip,
            user_agent=user_agent,
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ไม่รับอีเมลจากผู้ให้บริการอีเมลชั่วคราว กรุณาใช้ที่อยู่อีเมลถาวร",
        )

    if not await verify_turnstile(user_register.turnstile_token, client_ip):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=_CAPTCHA_REQUIRED_MESSAGE,
        )

    try:
        if mode == "approval":
            # The answer is IDENTICAL whether the address is unknown, already
            # registered or sitting in the trash — anything else turns this
            # endpoint into an account-existence oracle for the whole internet.
            review_url = f"{settings.FRONTEND_BASE_URL}/profile?tab=admin"
            existing = await user_service.get_user_by_email(user_register.email)
            notify_applicant_email: str | None = None
            if existing is None:
                user = await auth_service.register(
                    user_register, role="user", is_active=False, status="pending"
                )
                await audit_service.log_action(
                    action="USER_REGISTER_PENDING",
                    user_id=user.id,
                    details=f"Sign-up request awaiting approval: {user.email}",
                    ip_address=client_ip,
                    user_agent=user_agent,
                )
                notify_applicant_email = user.email or ""
            elif existing.deleted_at is None and existing.status == "rejected":
                # A refused request may be re-submitted, with a fresh password.
                await user_service.resubmit_registration(existing, user_register)
                await audit_service.log_action(
                    action="USER_REGISTER_RESUBMIT",
                    user_id=existing.id,
                    details=f"Refused sign-up request re-submitted: {existing.email}",
                    ip_address=client_ip,
                    user_agent=user_agent,
                )
                notify_applicant_email = existing.email or ""
            else:
                await audit_service.log_action(
                    action="USER_REGISTER_DUPLICATE",
                    details=(
                        "Sign-up request for an address that already exists: "
                        f"{_mask_identifier(user_register.email)}"
                    ),
                    ip_address=client_ip,
                    user_agent=user_agent,
                )

            admin_targets = (
                await _collect_admin_targets(db) if notify_applicant_email is not None else []
            )
            await db.commit()
            if notify_applicant_email is not None and admin_targets:
                # Queue after commit so slow SMTP/Resend never leaks timing differences.
                background_tasks.add_task(
                    _send_admin_request_notices,
                    admin_targets,
                    notify_applicant_email,
                    review_url,
                )
            return ResponseModel(
                result="success",
                message=_REGISTRATION_PENDING_MESSAGE,
                data={"status": "pending"},
            )

        # ── open: self-registration creates a working account immediately ──
        user = await auth_service.register(user_register, role="user")

        # Verification link for every self-registered password account. Whether
        # an unverified account may SIGN IN is decided at login
        # (REQUIRE_EMAIL_VERIFICATION), so a deployment without a mail backend
        # is never locked out and can grant access by other means.
        await _send_verification_email(db, user)

        await audit_service.log_action(
            action="USER_REGISTER",
            user_id=user.id,
            details=f"User self-registered with email: {user.email}",
            ip_address=client_ip,
            user_agent=user_agent,
        )
        await db.commit()

        return ResponseModel(
            result="success",
            message="ลงทะเบียนสำเร็จ",
            data={"user_id": user.id, "email": user.email},
        )

    except HTTPException:
        raise
    except ValueError as e:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )
    except Exception:
        await db.rollback()
        logger.exception("Unhandled error during registration")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="เกิดข้อผิดพลาดภายในระบบ กรุณาลองอีกครั้งภายหลัง",
        )


# ── Sub-routers ─────────────────────────────────────────────────────────────
# Each keeps its own prefix-free router; mounting them here keeps every
# public path identical to the single-file version.
router.include_router(auth_account.router)
router.include_router(auth_google.router)
router.include_router(auth_session.router)
