"""Notification archive API.

The browser generates or receives notifications, then calls ``/sync`` with what
it showed. Reads page that archive back, so the same account sees the same
history after signing in on another device. Sending is idempotent on
``client_id``; the list is trimmed to the newest ``MAX_PER_USER`` rows.
"""

import logging
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import get_current_user, load_profile_columns
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.core.utils import utc_iso, utcnow
from app.domain.dashboard_widgets import get_enabled_widgets
from app.models.notification_log import NotificationLog
from app.models.user import User
from app.services.notification_dispatcher import dispatch_external_config

router = APIRouter()
logger = logging.getLogger(__name__)

_GENERAL_LIMIT = f"{settings.RATE_LIMIT_GENERAL_PER_MINUTE}/minute"

MAX_PER_USER = 300
MAX_SYNC_ITEMS = 50


class NotificationItem(BaseModel):
    client_id: str = Field(..., min_length=1, max_length=80)
    type: Literal["holiday", "weather", "oilprice", "system"] = "system"
    level: Literal["info", "warning", "danger"] = "info"
    title: str = Field(..., min_length=1, max_length=200)
    body: str = Field(..., min_length=1, max_length=2000)
    at: Optional[str] = Field(None, max_length=40)


class NotificationResponse(BaseModel):
    id: int
    client_id: str
    type: str
    level: str
    title: str
    body: str
    at: str
    read: bool


class NotificationListResponse(BaseModel):
    items: list[NotificationResponse] = Field(default_factory=list)
    unread: int = 0


class NotificationSyncRequest(BaseModel):
    items: list[NotificationItem] = Field(default_factory=list, max_length=MAX_SYNC_ITEMS)


class NotificationReadRequest(BaseModel):
    client_id: str = Field(..., min_length=1, max_length=80)


_ALERT_WIDGET_MAP: dict[str, str] = {
    "holiday": "holidays",
    "weather": "weather",
    "oilprice": "oilprice",
}


def _should_forward_external(item: NotificationItem, enabled_widgets: set[str]) -> bool:
    """Skip noisy or duplicate client-synced alerts and alerts for disabled widgets."""
    cid = item.client_id
    if cid == "system-workspace-ready":
        return False
    # Server-side fuel_warning_service already dispatches fuel price changes.
    if cid.startswith("oil-change-"):
        return False
    # Good air quality is informational in the bell, not worth pinging Telegram.
    if cid.startswith("weather-pm25-good-"):
        return False
    required_widget = _ALERT_WIDGET_MAP.get(item.type)
    if required_widget and required_widget not in enabled_widgets:
        return False
    return True


def _occurred_at(raw: Optional[str]) -> datetime:
    """Parse the client timestamp; anything unusable becomes "now"."""
    if raw:
        try:
            parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            # Stored naive (UTC) like every other timestamp in this project.
            return (
                parsed.astimezone(timezone.utc).replace(tzinfo=None)
                if parsed.tzinfo
                else parsed
            )
        except ValueError:
            pass
    return utcnow()


def _to_response(row: NotificationLog) -> NotificationResponse:
    return NotificationResponse(
        id=row.id,
        client_id=row.client_id,
        type=row.type,
        level=row.level,
        title=row.title,
        body=row.body,
        at=utc_iso(row.occurred_at or row.created_at) or "",
        read=row.read_at is not None,
    )


async def _trim(db: AsyncSession, user_id: int) -> None:
    """Keep only the newest ``MAX_PER_USER`` rows for this account."""
    total = await db.scalar(
        select(func.count(NotificationLog.id)).where(NotificationLog.user_id == user_id)
    )
    if not total or total <= MAX_PER_USER:
        return
    cutoff = await db.scalar(
        select(NotificationLog.occurred_at)
        .where(NotificationLog.user_id == user_id)
        .order_by(NotificationLog.occurred_at.desc())
        .offset(MAX_PER_USER - 1)
        .limit(1)
    )
    if cutoff is not None:
        await db.execute(
            delete(NotificationLog).where(
                NotificationLog.user_id == user_id,
                NotificationLog.occurred_at < cutoff,
            )
        )


async def _list(db: AsyncSession, user_id: int, limit: int) -> NotificationListResponse:
    rows = (
        (
            await db.execute(
                select(NotificationLog)
                .where(NotificationLog.user_id == user_id)
                .order_by(NotificationLog.occurred_at.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    unread = await db.scalar(
        select(func.count(NotificationLog.id)).where(
            NotificationLog.user_id == user_id,
            NotificationLog.read_at.is_(None),
        )
    )
    return NotificationListResponse(
        items=[_to_response(row) for row in rows], unread=unread or 0
    )


@router.get("", response_model=NotificationListResponse)
@limiter.limit(_GENERAL_LIMIT)
async def list_notifications(
    request: Request,
    limit: int = Query(200, ge=1, le=MAX_PER_USER),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _list(db, current_user.id, limit)


@router.post("/sync", response_model=NotificationListResponse)
@limiter.limit(_GENERAL_LIMIT)
async def sync_notifications(
    request: Request,
    payload: NotificationSyncRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Insert notifications this account has not stored yet.

    Existing rows are left alone — re-sending the same list must not resurrect a
    notification the user already read, and must not duplicate it.
    """
    if payload.items:
        existing = set(
            (
                await db.execute(
                    select(NotificationLog.client_id).where(
                        NotificationLog.user_id == current_user.id,
                        NotificationLog.client_id.in_(
                            [item.client_id for item in payload.items]
                        ),
                    )
                )
            )
            .scalars()
            .all()
        )
        now = utcnow()
        added = 0
        fresh_items: list[tuple[str, str, str]] = []
        fresh_cutoff = now - timedelta(minutes=15)
        user_with_layout = await load_profile_columns(db, current_user, "dashboard_layout")
        enabled_widgets = get_enabled_widgets(user_with_layout)
        # `existing` only covers rows already stored. Two items with the same
        # client_id inside *one* payload both passed that check and the flush
        # then hit uq_notification_user_client, turning a harmless retry into a
        # 500. Track what this request has already queued as well.
        seen = set(existing)
        for item in payload.items:
            if item.client_id in seen:
                continue
            seen.add(item.client_id)
            occurred = _occurred_at(item.at)
            db.add(
                NotificationLog(
                    user_id=current_user.id,
                    client_id=item.client_id,
                    type=item.type,
                    level=item.level,
                    title=item.title,
                    body=item.body,
                    occurred_at=occurred,
                    created_at=now,
                    updated_at=now,
                )
            )
            added += 1
            if occurred >= fresh_cutoff and _should_forward_external(item, enabled_widgets):
                link = "/dashboard?action=oil-prices" if item.type == "oilprice" else "/dashboard"
                fresh_items.append((item.title, item.body, link))
        if added:
            await db.flush()
            await _trim(db, current_user.id)
            await db.commit()
            logger.debug("synced %s notifications for user %s", added, current_user.id)
            if fresh_items and current_user.external_notifications:
                raw_cfg = current_user.external_notifications
                for title, body, link in fresh_items:
                    background_tasks.add_task(
                        dispatch_external_config, raw_cfg, title, body, link
                    )

    return await _list(db, current_user.id, MAX_PER_USER)


@router.post("/read-all", response_model=NotificationListResponse)
@limiter.limit(_GENERAL_LIMIT)
async def mark_all_read(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = utcnow()
    rows = (
        (
            await db.execute(
                select(NotificationLog).where(
                    NotificationLog.user_id == current_user.id,
                    NotificationLog.read_at.is_(None),
                )
            )
        )
        .scalars()
        .all()
    )
    for row in rows:
        row.read_at = now
    if rows:
        await db.commit()
    return await _list(db, current_user.id, MAX_PER_USER)


@router.post("/read", response_model=NotificationListResponse)
@limiter.limit(_GENERAL_LIMIT)
async def mark_one_read(
    request: Request,
    payload: NotificationReadRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Mark a single notification as read by its ``client_id``."""
    row = (
        await db.execute(
            select(NotificationLog).where(
                NotificationLog.user_id == current_user.id,
                NotificationLog.client_id == payload.client_id,
            )
        )
    ).scalar_one_or_none()
    if row is not None and row.read_at is None:
        row.read_at = utcnow()
        await db.commit()
    return await _list(db, current_user.id, MAX_PER_USER)


@router.delete("", response_model=NotificationListResponse)
@limiter.limit(_GENERAL_LIMIT)
async def clear_notifications(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await db.execute(
        delete(NotificationLog).where(NotificationLog.user_id == current_user.id)
    )
    await db.commit()
    return NotificationListResponse(items=[], unread=0)


@router.get("/health")
@limiter.limit(_GENERAL_LIMIT)
async def notifications_health(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    """Cheap probe used by the history page to tell "empty" from "unreachable"."""
    now = utcnow()
    return {"status": "ok", "today": now.date().isoformat(), "now": now.time().isoformat()}


__all__ = ["router"]
