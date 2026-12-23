"""Core profile endpoints: the account row, password, avatar, sessions, data
export and per-account workspace branding.

The widget lists live in ``profile_widgets.py`` and the notification channels in
``profile_alerts.py``; both routers are mounted here so the public paths are
unchanged.
"""

import base64
import logging
import os
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import (
    PROFILE_COLUMNS,
    get_current_user,
    load_profile_columns,
    require_step_up,
)
from app.api.v1.endpoints import profile_alerts, profile_widgets
from app.api.v1.endpoints.profile_media import (
    AVATAR_MAX_BYTES,
    AVATAR_MAX_DIMENSION,
    AVATAR_MAX_PIXELS,
    AVATAR_OUTPUT_MIME,
    _normalise_avatar_image,
    _validate_avatar_content,
)
from app.api.v1.endpoints.profile_shared import _GENERAL_LIMIT, _UPLOAD_LIMIT
from app.core.brand_logo import (
    LOGO_ALLOWED_EXTENSIONS,
    LOGO_SUPPORTED_HINT,
    logo_data_url,
    normalise_logo_image,
    validate_logo_content,
)
from app.domain.branding import normalise_personal_workspace_name
from app.domain.company_holidays import parse_company_calendar
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import get_real_client_ip, limiter
from app.core.security import decode_token, verify_password
from app.core.utils import utc_iso, utcnow
from app.models.session import UserSession
from app.models.user import User
from app.schemas.response import ResponseModel
from app.schemas.user import (
    SelfDeleteRequest,
    UserPasswordChange,
    UserResponse,
    UserUpdate,
    WorkspaceBrandingResponse,
    WorkspaceBrandingUpdate,
)
from app.services import account_emails
from app.services.audit_service import AuditService
from app.services.personal_items_service import PersonalItemsService
from app.services.user_service import UserService, retention_days

router = APIRouter()
profile_logger = logging.getLogger(__name__)

__all__ = [
    "AVATAR_MAX_BYTES",
    "AVATAR_MAX_DIMENSION",
    "AVATAR_MAX_PIXELS",
    "AVATAR_OUTPUT_MIME",
    "_normalise_avatar_image",
    "_validate_avatar_content",
    "router",
]


@router.get("/me", response_model=UserResponse)
@limiter.limit(_GENERAL_LIMIT)
async def get_my_profile(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get current user profile

    The authentication lookup defers the large profile columns (avatar, quick
    links, dashboard layout, camera config), so they are re-selected here — this
    endpoint is exactly the one that serves them.
    """
    return await load_profile_columns(db, current_user)


@router.put("/me", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def update_my_profile(
    user_update: UserUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Update current user profile
    """
    user_service = UserService(db)

    audit_service = AuditService(db)
    client_ip = get_real_client_ip(request)
    user_agent = request.headers.get("user-agent")

    try:
        email_changed = bool(
            user_update.email
            and user_update.email.lower() != (current_user.email or "").lower()
        )
        updated_user = await user_service.update_user(current_user.id, user_update)

        # The new mailbox has not proved ownership yet; send the verification
        # link after the update so the account cannot silently reset a password
        # through an address it never confirmed.
        if email_changed:
            await account_emails.send_verification_email(db, updated_user)

        await audit_service.log_action(
            action="PROFILE_UPDATE",
            user_id=current_user.id,
            details=(
                f"Updated profile fields: "
                f"{', '.join([k for k, v in user_update.model_dump(exclude_unset=True).items() if v is not None])}"
            ),
            ip_address=client_ip,
            user_agent=user_agent,
        )

        # AuditService.log_action() only adds to the session — the endpoint owns
        # the commit. Without it the audit INSERT is rolled back with the
        # request-scoped session (the profile fields above are committed inside
        # user_service.update_user, but the audit row added afterwards is not).
        await db.commit()

        return ResponseModel(
            result="success",
            message="อัปเดตโปรไฟล์สำเร็จ",
            data={
                "user_id": updated_user.id,
                "email": updated_user.email,
                "name": updated_user.name,
            },
        )

    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )


@router.post("/change-password", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def change_password(
    password_change: UserPasswordChange,
    request: Request,
    _step_up: User = Depends(require_step_up),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Change current user password

    A new password is the account, so a 2FA account must re-enter its code
    first (``require_step_up``): a copied session cookie cannot rotate the
    password and keep the real owner out.
    """
    user_service = UserService(db)

    audit_service = AuditService(db)
    client_ip = get_real_client_ip(request)
    user_agent = request.headers.get("user-agent")

    try:
        success = await user_service.change_password(
            user_id=current_user.id,
            old_password=password_change.old_password,
            new_password=password_change.new_password,
        )

        if not success:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="รหัสผ่านเดิมไม่ถูกต้อง",
            )

        # A password change must evict every other device. Keep this tab's
        # session (its access token carries the same sid) so the user is not
        # logged out of the screen that just confirmed the change.
        access_payload = decode_token(request.cookies.get("access_token") or "")
        current_session_id = (
            access_payload.get("sid")
            if access_payload and access_payload.get("type") == "access"
            else None
        )
        revoked = await user_service.revoke_sessions(
            current_user.id, except_session_id=current_session_id
        )

        await audit_service.log_action(
            action="PASSWORD_CHANGE",
            user_id=current_user.id,
            details=f"User changed password; {revoked} other session(s) revoked",
            ip_address=client_ip,
            user_agent=user_agent,
        )

        # Commit the audit row (log_action only adds — see AuditService).
        await db.commit()

        return ResponseModel(
            result="success",
            message="เปลี่ยนรหัสผ่านสำเร็จ",
        )

    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )


@router.post("/upload-avatar", response_model=ResponseModel)
@limiter.limit(_UPLOAD_LIMIT)
async def upload_avatar_file(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Upload user avatar and store as a normalised WebP (Base64) in Database
    """
    # 1. Check file extension
    filename = file.filename or ""
    ext = os.path.splitext(filename)[1].lower()
    if ext not in [".jpg", ".jpeg", ".png", ".gif"]:
        raise HTTPException(
            status_code=400, detail="รองรับเฉพาะไฟล์รูปภาพ (jpg, jpeg, png, gif)"
        )

    try:
        # 2. Bounded read: one byte past the cap is enough to reject an oversized
        #    upload — reading the whole body first let a caller stream megabytes
        #    into memory before the size check ran.
        contents = await file.read(AVATAR_MAX_BYTES + 1)
        if len(contents) > AVATAR_MAX_BYTES:
            raise HTTPException(status_code=400, detail="ขนาดไฟล์รูปภาพห้ามเกิน 1MB")

        # 3. Sniff magic bytes — never trust the client filename/content-type
        _validate_avatar_content(
            contents, (file.content_type or "").split(";")[0].strip().lower()
        )

        # 4. Normalise (bounded size, metadata stripped) and store as WebP.
        #    The stored type is always the OUTPUT type — never the client's.
        normalised = _normalise_avatar_image(contents)
        base64_data = base64.b64encode(normalised).decode("utf-8")
        avatar_base64 = f"data:{AVATAR_OUTPUT_MIME};base64,{base64_data}"

        # 5. Save to Database (Async Service Call)
        user_service = UserService(db)
        await user_service.update_avatar(current_user.id, avatar_base64)

        # 6. Log audit trail (Sync Service Call)
        # get_real_client_ip only believes X-Forwarded-For behind a trusted proxy;
        # reading the header directly let any caller write a forged IP into the
        # audit log.
        client_ip = get_real_client_ip(request)
        user_agent = request.headers.get("user-agent")

        audit_service = AuditService(db)
        await audit_service.log_action(
            action="AVATAR_UPLOAD",
            user_id=current_user.id,
            details="User successfully uploaded and stored avatar image in database",
            ip_address=client_ip,
            user_agent=user_agent,
        )
        await db.commit()

        return ResponseModel(
            result="success",
            message="อัปเดตรูปโปรไฟล์สำเร็จ (เก็บข้อมูลบนระบบคลาวด์แล้ว)",
        )
    except HTTPException as he:
        raise he
    except Exception:
        profile_logger.exception("avatar upload failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="ไม่สามารถอัปโหลดไฟล์ได้ กรุณาลองอีกครั้งภายหลัง",
        )


@router.get("/sessions", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def get_my_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get user session log history
    """

    try:
        now = utcnow()
        result = await db.execute(
            select(UserSession)
            .filter(
                UserSession.user_id == current_user.id,
                UserSession.is_active.is_(True),
                or_(
                    UserSession.expires_at.is_(None),
                    UserSession.expires_at > now,
                ),
            )
            .order_by(UserSession.last_activity.desc())
            .limit(50)
        )
        sessions = result.scalars().all()

        session_data = [
            {
                "id": s.id,
                "session_id": s.session_id,
                "device_label": s.device_label or "Unknown Device",
                "user_agent": s.user_agent or None,
                "ip_address": s.ip_address or "Unknown IP",
                "is_active": s.is_active,
                "last_activity": utc_iso(s.last_activity),
                "created_at": utc_iso(s.created_at),
                "expires_at": utc_iso(s.expires_at),
            }
            for s in sessions
        ]

        return ResponseModel(
            result="success",
            message="ดึงประวัติการเข้าใช้งานสำเร็จ",
            data=session_data,
        )
    except Exception:
        # Generic body: exception text may leak internals (connection strings,
        # library paths) — the full context is in the server log below (T15).
        profile_logger.exception("profile persistence error")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="เกิดข้อผิดพลาดภายในระบบ กรุณาลองอีกครั้งภายหลัง",
        )


@router.delete("/sessions", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def revoke_other_sessions(
    request: Request,
    _step_up: User = Depends(require_step_up),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Sign out every other device in one call.

    The security card used to fire one DELETE per row, which a step-up gate
    would turn into one code prompt per row. One call means one prompt.
    """
    access_payload = decode_token(request.cookies.get("access_token") or "")
    current_session_id = (
        access_payload.get("sid")
        if access_payload and access_payload.get("type") == "access"
        else None
    )

    revoked = await UserService(db).revoke_sessions(
        current_user.id, except_session_id=current_session_id
    )
    await AuditService(db).log_action(
        action="SESSIONS_REVOKED",
        user_id=current_user.id,
        details=f"Signed out every other device ({revoked})",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    return ResponseModel(
        result="success",
        message=f"ออกจากอุปกรณ์อื่นทั้งหมดแล้ว ({revoked})",
        data={"revoked": revoked},
    )


@router.delete("/sessions/{session_id}", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def revoke_session(
    request: Request,
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Revoke/delete a user session
    """

    try:
        result = await db.execute(
            select(UserSession).filter(
                UserSession.session_id == session_id,
                UserSession.user_id == current_user.id,
            )
        )
        session = result.scalar_one_or_none()

        if not session:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบประวัติเซสชันที่ระบุ"
            )

        session.is_active = False
        await db.commit()

        return ResponseModel(result="success", message="ออกจากระบบจากอุปกรณ์ที่เลือกสำเร็จ")
    except HTTPException as he:
        raise he
    except Exception:
        # Generic body: exception text may leak internals (connection strings,
        # library paths) — the full context is in the server log below (T15).
        profile_logger.exception("profile persistence error")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="เกิดข้อผิดพลาดภายในระบบ กรุณาลองอีกครั้งภายหลัง",
        )


@router.get("/export", response_model=None)
@limiter.limit(_GENERAL_LIMIT)
async def export_my_data(
    request: Request,
    _step_up: User = Depends(require_step_up),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    PDPA right of access (Admin not required): a machine-readable copy of
    everything held about the caller.

    Built from the caller's own rows only — profile, preferences and sessions.
    The audit log is deliberately NOT included: admin entries quote other
    people's data, and copying that into one user's export would be a leak.
    """
    await load_profile_columns(db, current_user, *PROFILE_COLUMNS)

    sessions_result = await db.execute(
        select(UserSession).where(UserSession.user_id == current_user.id)
    )
    sessions = sessions_result.scalars().all()

    # The three widget lists are rows now; the legacy JSON columns above are
    # frozen, so the export reads the tables to stay a copy of the real data.
    items = PersonalItemsService(db)
    lists = {
        "quick_notes": await items.read_quick_notes(current_user.id),
        "reminders": await items.read_reminders(current_user.id),
        "watchlist": await items.read_watchlist(current_user.id),
        "company_holidays": parse_company_calendar(
            getattr(current_user, "company_holidays", None)
        ),
    }

    def _stamp(value):
        return value.isoformat() if value is not None else None

    payload = {
        "exported_at": utcnow().isoformat(),
        "account": {
            "id": current_user.id,
            "email": current_user.email,
            "username": current_user.username,
            "name": current_user.name,
            "display_name": current_user.display_name,
            "role": current_user.role,
            "is_active": current_user.is_active,
            "created_at": _stamp(current_user.created_at),
            "last_login": _stamp(current_user.last_login),
            "email_verified_at": _stamp(current_user.email_verified_at),
        },
        "profile": {
            "avatar": getattr(current_user, "avatar", None),
            "quick_links": getattr(current_user, "quick_links", None),
            "main_menu": getattr(current_user, "main_menu", None),
            "dashboard_layout": getattr(current_user, "dashboard_layout", None),
            "camera_config": getattr(current_user, "camera_config", None),
            "accessible_pages": current_user.accessible_pages,
        },
        "lists": lists,
        "sessions": [
            {
                "session_id": s.session_id,
                "device_label": s.device_label,
                "user_agent": s.user_agent,
                "ip_address": s.ip_address,
                "is_active": s.is_active,
                "created_at": _stamp(s.created_at),
                "last_activity": _stamp(s.last_activity),
            }
            for s in sessions
        ],
    }

    response = JSONResponse(content=payload)
    response.headers["Content-Disposition"] = (
        f'attachment; filename="workspace-export-{current_user.id}.json"'
    )
    return response


@router.delete("/me", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def delete_my_account(
    request: Request,
    payload: SelfDeleteRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    PDPA right to erasure: move your own account to the trash.

    The row is soft-deleted inside the same retention window the admin trash
    uses, so an admin can still restore it and ``audit_logs.user_id`` stays
    resolvable; the scheduled purge removes it for good afterwards. The
    password is required again so a stolen session alone cannot erase an
    account, and the last usable admin cannot delete themselves.
    """
    if not verify_password(payload.password, current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="รหัสผ่านไม่ถูกต้อง"
        )

    user_service = UserService(db)
    if (
        current_user.role == "admin"
        and await user_service.count_active_admins(exclude_user_id=current_user.id) == 0
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 บัญชี — "
                "บัญชีนี้เป็นผู้ดูแลระบบคนสุดท้าย จึงลบไม่ได้"
            ),
        )

    deleted = await user_service.soft_delete_user(current_user.id)
    if deleted is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ไม่พบบัญชีที่ใช้งานได้สำหรับการลบ",
        )

    await AuditService(db).log_action(
        action="USER_SELF_DELETE",
        user_id=current_user.id,
        details=(
            "User deleted their own account "
            f"(restorable for {retention_days()} days before purge)"
        ),
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    response = JSONResponse(
        content={"result": "success", "message": "ลบบัญชีของคุณแล้ว ขอบคุณที่ใช้งาน"}
    )
    # ``dict[str, Any]`` (not the inferred union) so the splat matches
    # delete_cookie's typed parameters under mypy.
    cookie_opts: dict[str, Any] = {
        "secure": settings.COOKIE_SECURE,
        "samesite": settings.COOKIE_SAMESITE_EFFECTIVE,
        "path": "/",
    }
    for cookie_name in ("access_token", "refresh_token", "user", "csrf_token"):
        response.delete_cookie(cookie_name, **cookie_opts)
    return response


# ── Per-user workspace branding ──────────────────────────────────────────────
# The workspace name/tagline/logo used to be one global setting an admin owned.
# Each account can now personalise its own sidebar; an empty value means "use
# the workspace-wide branding", which is what an account that never touched
# these fields keeps (the columns are NULL).


def _workspace_branding_response(user: User) -> WorkspaceBrandingResponse:
    return WorkspaceBrandingResponse(
        user_id=user.id,
        # An override copied from the old seeded product name means "no
        # override": the account has to follow whatever the workspace is called
        # now instead of pinning the retired name in its own sidebar.
        workspace_name=normalise_personal_workspace_name(user.workspace_name),
        workspace_tagline=user.workspace_tagline or "",
        workspace_logo=user.workspace_logo or "",
    )


@router.get("/workspace-branding", response_model=WorkspaceBrandingResponse)
@limiter.limit(_GENERAL_LIMIT)
async def get_workspace_branding(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """The current account's own workspace name / tagline / logo overrides."""
    # ``workspace_logo`` is a deferred payload column (see PROFILE_COLUMNS), so
    # it is re-selected here just like the avatar.
    user = await load_profile_columns(db, current_user, "workspace_logo")
    return _workspace_branding_response(user)


@router.put("/workspace-branding", response_model=WorkspaceBrandingResponse)
@limiter.limit(_GENERAL_LIMIT)
async def update_workspace_branding(
    payload: WorkspaceBrandingUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Personalise the workspace name / tagline shown to this account.

    Only the fields present in the request are touched, and an empty string
    clears the override instead of storing an empty name.
    """
    # ``workspace_logo`` is deferred on auth lookups; the response always reads
    # it, even when this request only changes the name or tagline.
    await load_profile_columns(db, current_user, "workspace_logo")
    supplied = payload.model_fields_set
    if "workspace_name" in supplied:
        current_user.workspace_name = (payload.workspace_name or "").strip() or None
    if "workspace_tagline" in supplied:
        current_user.workspace_tagline = (payload.workspace_tagline or "").strip() or None
    if "workspace_logo" in supplied:
        current_user.workspace_logo = (payload.workspace_logo or "").strip() or None

    await db.commit()
    return _workspace_branding_response(current_user)


@router.post("/workspace-branding/logo", response_model=WorkspaceBrandingResponse)
@limiter.limit(_UPLOAD_LIMIT)
async def upload_workspace_logo(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Upload this account's own workspace logo.

    Same guarantees as the global logo: bounded size, magic-byte sniffing, then
    a downscale/re-encode to a square WebP data URL.
    """
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in LOGO_ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=LOGO_SUPPORTED_HINT,
        )

    contents = await file.read(AVATAR_MAX_BYTES + 1)
    if len(contents) > AVATAR_MAX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ขนาดไฟล์รูปภาพห้ามเกิน 1MB",
        )

    validate_logo_content(
        contents, (file.content_type or "").split(";")[0].strip().lower()
    )
    current_user.workspace_logo = logo_data_url(normalise_logo_image(contents))

    await AuditService(db).log_action(
        action="UPLOAD_WORKSPACE_LOGO",
        user_id=current_user.id,
        details="User uploaded their own workspace logo",
        ip_address=get_real_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    return _workspace_branding_response(current_user)


# ── Sub-routers ─────────────────────────────────────────────────────────────
router.include_router(profile_widgets.router)
router.include_router(profile_alerts.router)
