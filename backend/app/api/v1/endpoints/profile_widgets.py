"""Widget list endpoints: quick links, layout, notes, finance and the watchlist.

Split out of ``profile.py``; the paths and behaviour are unchanged. Every one of
these saves a whole list or document, so they all pass through the shared
optimistic-concurrency guard before writing.
"""

import json
import logging
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import (
    get_current_user,
    load_profile_columns,
    require_page_access,
)
from app.api.v1.endpoints.profile_shared import (
    _GENERAL_LIMIT,
    _claim_profile_version,
)
from app.domain.quick_links import parse_quick_links
from app.core.rate_limit import get_real_client_ip, limiter
from app.models.user import User
from app.schemas.response import ResponseModel
from app.schemas.user import (
    FinanceEntry,
    FinanceResponse,
    FinanceUpdate,
    FuelHistoryEntry,
    FuelHistoryResponse,
    FuelHistoryUpdate,
    QuickNote,
    QuickNotesResponse,
    QuickNotesUpdate,
    UserCameraConfigUpdate,
    UserDashboardLayoutUpdate,
    UserMainMenuUpdate,
    UserQuickLinksUpdate,
    WatchlistItem,
    WatchlistResponse,
    WatchlistUpdate,
)
from app.services.audit_service import AuditService
from app.services.finance_service import FinanceService, FinanceState
from app.services.personal_items_service import PersonalItemsService
from app.services.user_service import UserService
from app.core.database import get_db

router = APIRouter()
profile_logger = logging.getLogger(__name__)


@router.get("/quick-links", response_model=list[dict[str, Any]])
@limiter.limit(_GENERAL_LIMIT)
async def get_quick_links(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """The signed-in account's quick links (list of dicts)."""
    user = await load_profile_columns(db, current_user, "quick_links")
    return parse_quick_links(user.quick_links)


@router.post("/quick-links", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def update_quick_links(
    request: Request,
    response: Response,
    quick_links_update: UserQuickLinksUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Update user quick links (JSON string)
    """
    await _claim_profile_version(current_user, quick_links_update.base_version, db)
    version = current_user.profile_version
    user_service = UserService(db)

    try:
        # The validator lives on the server: the dialog's checks are a
        # convenience, not the boundary.
        cleaned = await user_service.update_quick_links(
            current_user.id, quick_links_update.quick_links
        )

        # Personal shortcuts are still workspace data: an admin reading the
        # audit trail can see when an account's shortcut list changed size.
        await AuditService(db).log_action(
            action="UPDATE_QUICK_LINKS",
            user_id=current_user.id,
            details=f"บันทึกควิกลิ้งค์ {len(cleaned)} รายการ",
            ip_address=get_real_client_ip(request),
            user_agent=request.headers.get("user-agent"),
        )
        await db.commit()
        response.headers["X-Profile-Version"] = str(version)

        return ResponseModel(
            result="success",
            message="อัปเดต Quick Links สำเร็จ",
        )

    except Exception:
        # Generic body: exception text may leak internals (connection strings,
        # library paths) — the full context is in the server log below (T15).
        profile_logger.exception("profile persistence error")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="เกิดข้อผิดพลาดภายในระบบ กรุณาลองอีกครั้งภายหลัง",
        )


@router.post("/main-menu", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def update_main_menu(
    request: Request,
    response: Response,
    menu_update: UserMainMenuUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Save this account's sidebar order and page visibility (JSON string).

    Without this the menu lived in localStorage, so arranging it on a laptop
    never reached the phone the same person signs in from.
    """
    await _claim_profile_version(current_user, menu_update.base_version, db)
    version = current_user.profile_version
    user_service = UserService(db)

    try:
        await user_service.update_main_menu(current_user.id, menu_update.main_menu)
        response.headers["X-Profile-Version"] = str(version)

        return ResponseModel(result="success", message="บันทึกเมนูหลักสำเร็จ")

    except Exception:
        profile_logger.exception("profile persistence error")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="เกิดข้อผิดพลาดภายในระบบ กรุณาลองอีกครั้งภายหลัง",
        )


@router.post("/dashboard-layout", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def update_dashboard_layout(
    request: Request,
    response: Response,
    layout_update: UserDashboardLayoutUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Update user dashboard layout preferences (JSON string)
    """
    await _claim_profile_version(current_user, layout_update.base_version, db)
    version = current_user.profile_version
    user_service = UserService(db)

    try:
        await user_service.update_dashboard_layout(
            current_user.id, layout_update.dashboard_layout
        )
        response.headers["X-Profile-Version"] = str(version)

        return ResponseModel(
            result="success",
            message="บันทึกการจัดวางหน้าแดชบอร์ดสำเร็จ",
        )

    except Exception:
        # Generic body: exception text may leak internals (connection strings,
        # library paths) — the full context is in the server log below (T15).
        profile_logger.exception("profile persistence error")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="เกิดข้อผิดพลาดภายในระบบ กรุณาลองอีกครั้งภายหลัง",
        )


@router.post("/camera-config", response_model=ResponseModel)
@limiter.limit(_GENERAL_LIMIT)
async def update_camera_config(
    request: Request,
    response: Response,
    camera_update: UserCameraConfigUpdate,
    current_user: User = Depends(require_page_access("camera")),
    db: AsyncSession = Depends(get_db),
):
    """
    Update user camera streams configuration (JSON string)

    Gated on the ``camera`` page: the sidebar only *hides* the page, so a user
    who never received that page could still write camera settings by calling
    this endpoint directly.
    """
    await _claim_profile_version(current_user, camera_update.base_version, db)
    version = current_user.profile_version
    user_service = UserService(db)

    try:
        await user_service.update_camera_config(
            current_user.id, camera_update.camera_config
        )
        response.headers["X-Profile-Version"] = str(version)

        return ResponseModel(
            result="success",
            message="บันทึกการตั้งค่ากล้องวงจรปิดสำเร็จ",
        )

    except Exception:
        # Generic body: exception text may leak internals (connection strings,
        # library paths) — the full context is in the server log below (T15).
        profile_logger.exception("profile persistence error")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="เกิดข้อผิดพลาดภายในระบบ กรุณาลองอีกครั้งภายหลัง",
        )


# ── Notification read/dismissed state (shared across devices) ────────────────
# The bell kept this in localStorage only, so clearing the badge on a phone left
# the desktop lit. The ids now live on the account; the browser keeps its copy as
# the offline fallback.

NOTIFICATION_ID_LIMIT = 500


class NotificationStatePayload(BaseModel):
    read: list[str] = Field(default_factory=list, max_length=NOTIFICATION_ID_LIMIT)
    dismissed: list[str] = Field(default_factory=list, max_length=NOTIFICATION_ID_LIMIT)
    base_version: Optional[int] = None


def _parse_notification_state(raw: str | None) -> dict[str, list[str]]:
    try:
        parsed = json.loads(raw or "{}")
    except (TypeError, ValueError):
        parsed = {}
    if not isinstance(parsed, dict):
        parsed = {}
    return {
        "read": [str(item) for item in parsed.get("read", [])][:NOTIFICATION_ID_LIMIT],
        "dismissed": [str(item) for item in parsed.get("dismissed", [])][
            :NOTIFICATION_ID_LIMIT
        ],
    }


@router.get("/notification-state")
@limiter.limit(_GENERAL_LIMIT)
async def get_notification_state(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """This account's read/dismissed notification ids."""
    user = await load_profile_columns(db, current_user, "notification_state")
    return {**_parse_notification_state(user.notification_state),
            "profile_version": user.profile_version}


@router.put("/notification-state")
@limiter.limit(_GENERAL_LIMIT)
async def update_notification_state(
    request: Request,
    response: Response,
    payload: NotificationStatePayload,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Replace the stored ids with the merged set the client just computed."""
    read_ids = payload.read[:NOTIFICATION_ID_LIMIT]
    dismissed_ids = payload.dismissed[:NOTIFICATION_ID_LIMIT]
    existing = _parse_notification_state(current_user.notification_state)
    # Skip bumping profile_version when the stored state is already identical,
    # so passive notification-bell syncs cannot trigger 409s in other widgets.
    if sorted(set(existing["read"])) == sorted(set(read_ids)) and sorted(
        set(existing["dismissed"])
    ) == sorted(set(dismissed_ids)):
        version = current_user.profile_version
        response.headers["X-Profile-Version"] = str(version)
        return {
            "read": existing["read"],
            "dismissed": existing["dismissed"],
            "profile_version": version,
        }
    await _claim_profile_version(current_user, payload.base_version, db)
    current_user.notification_state = json.dumps(
        {"read": read_ids, "dismissed": dismissed_ids}, ensure_ascii=False
    )
    version = current_user.profile_version
    await db.commit()
    response.headers["X-Profile-Version"] = str(version)
    return {
        "read": read_ids,
        "dismissed": dismissed_ids,
        "profile_version": version,
    }


# ── Quick notes / to-do widget ───────────────────────────────────────────────
# One list per account. The widget always sends the whole list back, so the
# contract stays "last save wins, for that account only"; the rows themselves
# live in ``user_quick_notes`` (``PersonalItemsService``). The old
# ``users.quick_notes`` column is frozen as the rollback target.


def _quick_notes_response(notes: list[dict[str, Any]]) -> QuickNotesResponse:
    return QuickNotesResponse(notes=[QuickNote(**note) for note in notes])


@router.get("/quick-notes", response_model=QuickNotesResponse)
@limiter.limit(_GENERAL_LIMIT)
async def get_quick_notes(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """The signed-in account's quick notes (empty when never used)."""
    response.headers["X-Profile-Version"] = str(current_user.profile_version)
    notes = await PersonalItemsService(db).read_quick_notes(current_user.id)
    return _quick_notes_response(notes)


@router.put("/quick-notes", response_model=QuickNotesResponse)
@limiter.limit(_GENERAL_LIMIT)
async def update_quick_notes(
    request: Request,
    response: Response,
    payload: QuickNotesUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Replace the account's quick notes with the list in the request."""
    await _claim_profile_version(current_user, payload.base_version, db)
    saved = await PersonalItemsService(db).replace_quick_notes(
        current_user.id, payload.notes
    )
    version = current_user.profile_version
    await db.commit()
    response.headers["X-Profile-Version"] = str(version)
    return _quick_notes_response(saved)


# ── Finance widget (income / expense) ────────────────────────────────────────
# Same contract as the notes widget — the widget always saves its whole state, so
# last write wins per account — but the rows themselves live in real tables now
# (``FinanceService``). The old ``users.finance_*`` columns are frozen as the
# rollback target and nothing here reads or writes them.


def _finance_response(state: FinanceState) -> FinanceResponse:
    return FinanceResponse(
        entries=[FinanceEntry(**entry) for entry in state.entries],
        budget=state.budget,
        deleted_ids=state.deleted_ids or None,
    )


# ``exclude_none`` keeps the payload identical to what it was before categories
# and budgets existed: an entry with no category has no ``category`` key at all,
# and an unset budget is omitted rather than sent as ``null``.


@router.get("/finance", response_model=FinanceResponse, response_model_exclude_none=True)
@limiter.limit(_GENERAL_LIMIT)
async def get_finance_entries(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """The signed-in account's income/expense entries (empty when never used)."""
    response.headers["X-Profile-Version"] = str(current_user.profile_version)
    return _finance_response(await FinanceService(db).read(current_user.id))


@router.put("/finance", response_model=FinanceResponse, response_model_exclude_none=True)
@limiter.limit(_GENERAL_LIMIT)
async def update_finance_entries(
    request: Request,
    response: Response,
    payload: FinanceUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Replace the account's entries (and budget) with the request body.

    Ids the caller reports as deleted become tombstones, and an id that is
    present in ``entries`` clears its tombstone — re-adding a row on purpose
    (an undo) must win over the old deletion. Rows, budget, tombstones and the
    ``profile_version`` bump commit together.
    """
    await _claim_profile_version(current_user, payload.base_version, db)
    state = await FinanceService(db).replace(
        current_user.id, payload.entries, payload.budget, payload.deleted_ids
    )
    version = current_user.profile_version
    await db.commit()
    response.headers["X-Profile-Version"] = str(version)
    # ``state`` is plain data built before the commit, so answering cannot
    # trigger an async lazy load on an expired ORM attribute.
    return _finance_response(state)


# ── Watchlist widget ─────────────────────────────────────────────────────────
# Rows live in ``user_watchlist``; the legacy ``users.watchlist`` column is the
# rollback target and is no longer read or written here.


def _watchlist_response(symbols: list[dict[str, Any]]) -> WatchlistResponse:
    return WatchlistResponse(symbols=[WatchlistItem(**item) for item in symbols])


@router.get("/watchlist", response_model=WatchlistResponse)
@limiter.limit(_GENERAL_LIMIT)
async def get_watchlist(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Symbols this account follows in the watchlist widget."""
    symbols = await PersonalItemsService(db).read_watchlist(current_user.id)
    return _watchlist_response(symbols)


@router.put("/watchlist", response_model=WatchlistResponse)
@limiter.limit(_GENERAL_LIMIT)
async def update_watchlist(
    request: Request,
    response: Response,
    payload: WatchlistUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Replace the followed symbols with the list in the request."""
    await _claim_profile_version(current_user, payload.base_version, db)
    saved = await PersonalItemsService(db).replace_watchlist(
        current_user.id, payload.symbols
    )
    version = current_user.profile_version
    await db.commit()
    response.headers["X-Profile-Version"] = str(version)
    return _watchlist_response(saved)


# ── Fuel calculator history ──────────────────────────────────────────────────


def _parse_fuel_history(raw: Optional[str]) -> list[FuelHistoryEntry]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        return []
    if not isinstance(parsed, list):
        return []
    items: list[FuelHistoryEntry] = []
    for entry in parsed[:50]:
        try:
            items.append(FuelHistoryEntry.model_validate(entry))
        except Exception as exc:
            profile_logger.warning("Skipping invalid stored fuel history entry: %s", exc)
            continue
    return items


@router.get("/fuel-history", response_model=FuelHistoryResponse)
@limiter.limit(_GENERAL_LIMIT)
async def get_fuel_history(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Saved fuel calculator history for the signed-in account."""
    user = await load_profile_columns(db, current_user, "fuel_history")
    response.headers["X-Profile-Version"] = str(current_user.profile_version)
    return FuelHistoryResponse(entries=_parse_fuel_history(user.fuel_history))


@router.put("/fuel-history", response_model=FuelHistoryResponse)
@limiter.limit(_GENERAL_LIMIT)
async def update_fuel_history(
    request: Request,
    response: Response,
    payload: FuelHistoryUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Replace the signed-in account's fuel calculator history."""
    await _claim_profile_version(current_user, payload.base_version, db)
    user = await load_profile_columns(db, current_user, "fuel_history")
    serialized = json.dumps(
        [entry.model_dump(exclude_none=True) for entry in payload.entries],
        ensure_ascii=False,
    )
    user.fuel_history = serialized
    version = current_user.profile_version
    await db.commit()
    response.headers["X-Profile-Version"] = str(version)
    return FuelHistoryResponse(entries=payload.entries)
