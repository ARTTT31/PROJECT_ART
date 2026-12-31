"""Automated External Notification Dispatcher.

Dispatches scheduled notifications (oil price alerts, market summaries, daily digests)
to users who have configured external notifications (LINE, Telegram, Webhook).
"""

import json
import logging
from datetime import datetime
from html import escape
from typing import Any, Awaitable, Callable, Dict, Optional
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import select
from sqlalchemy.orm import undefer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.url_safety import UnsafeURLError, ensure_public_http_url
from app.core.utils import utcnow
from app.models.notification_log import NotificationLog
from app.models.user import User
from app.services.web_push_service import send_web_push_to_user

logger = logging.getLogger(__name__)

# What the phone shows for a scheduled event: push title, deep link and the
# archive type the notifications page understands ("system" for the two
# digests, "oilprice" for fuel).
EVENT_PRESENTATION: Dict[str, tuple[str, str, str]] = {
    "oil_alert": ("แจ้งเตือนราคาน้ำมัน", "/dashboard?action=oil-prices", "oilprice"),
    "market_alert": ("สรุปภาพรวมตลาด", "/dashboard", "system"),
    "daily_summary": ("สรุปภาพรวมประจำวัน", "/dashboard", "system"),
}


_BANGKOK = ZoneInfo("Asia/Bangkok")

# Telegram rejects a message longer than 4096 characters with a 400, and a
# rejected message is a lost alert. Digests are sized well under this today; the
# cap is here so a long list cannot turn into silence.
_TELEGRAM_MAX_TEXT = 3900


def absolute_app_link(path: str) -> str:
    """Turn an in-app path into a URL a Telegram button may open."""
    candidate = (path or "").strip()
    if not candidate:
        return ""
    if candidate.startswith(("http://", "https://")):
        return candidate
    base = (settings.FRONTEND_URL or "").strip().rstrip("/")
    if not base:
        return ""
    return f"{base}/{candidate.lstrip('/')}"


def format_telegram_html(message: str, now: Optional[datetime] = None) -> str:
    """Lay a plain-text digest out for Telegram's HTML parser.

    Adds clean spacing between sections, bolds the headline and section headers,
    preserves 2-space bullet indentation, and appends a Bangkok timestamp footer.
    """
    lines = [line.rstrip() for line in (message or "").strip().splitlines()]
    rendered: list[str] = []
    seen_headline = False
    for line in lines:
        stripped = line.strip()
        if not stripped:
            if rendered and rendered[-1] != "":
                rendered.append("")
            continue
        text = escape(stripped, quote=False)
        is_headline = not seen_headline
        seen_headline = True
        is_bullet = stripped.startswith(("•", "-", "🔺", "🔻", "➖"))
        is_section = (
            not is_headline
            and not is_bullet
            and stripped.endswith(":")
            and len(stripped) <= 80
        )
        if is_section and rendered and rendered[-1] != "":
            rendered.append("")
        if is_headline or is_section:
            rendered.append(f"<b>{text}</b>")
        elif line.startswith("  "):
            rendered.append(f"  {text}")
        else:
            rendered.append(text)

    stamp = (now or datetime.now(_BANGKOK)).strftime("%d/%m/%Y %H:%M")
    rendered.extend(["", f"<i>Workspace · {stamp} น.</i>"])
    html = "\n".join(rendered).strip()
    if len(html) > _TELEGRAM_MAX_TEXT:
        html = html[: _TELEGRAM_MAX_TEXT - 1] + "…"
    return html


async def send_to_channel(
    client: httpx.AsyncClient,
    channel: str,
    target_config: Dict[str, Any],
    message: str,
    deep_link: str = "",
) -> bool:
    """Send a notification message to a specific channel (line, telegram, webhook)."""
    try:
        if channel == "line":
            token = (target_config.get("line_token") or "").strip()
            webhook = (target_config.get("line_webhook_url") or "").strip()
            url = webhook if webhook.startswith("http") else token
            if url and url.startswith("http"):
                url = await ensure_public_http_url(url)
                res = await client.post(url, json={"message": message})
                return res.status_code in (200, 204)
            elif token:
                res = await client.post(
                    "https://notify-api.line.me/api/notify",
                    headers={"Authorization": f"Bearer {token}"},
                    data={"message": message},
                )
                return res.status_code in (200, 204)

        elif channel == "telegram":
            bot_token = (target_config.get("telegram_bot_token") or "").strip()
            chat_id = (target_config.get("telegram_chat_id") or "").strip()
            if bot_token and chat_id:
                url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
                payload: Dict[str, Any] = {
                    "chat_id": chat_id,
                    "text": format_telegram_html(message),
                    "parse_mode": "HTML",
                    # A link in the body would unfold a preview card under every
                    # message; the alert itself is the content.
                    "link_preview_options": {"is_disabled": True},
                }
                link = absolute_app_link(deep_link)
                if link:
                    payload["reply_markup"] = {
                        "inline_keyboard": [[{"text": "เปิด Workspace", "url": link}]]
                    }
                res = await client.post(url, json=payload)
                if res.status_code == 400:
                    # Malformed or over-long markup must not swallow the alert.
                    logger.warning("Telegram rejected the HTML layout; resending as plain text")
                    res = await client.post(
                        url,
                        json={
                            "chat_id": chat_id,
                            "text": message,
                            "link_preview_options": {"is_disabled": True},
                        },
                    )
                return res.status_code in (200, 204)

        elif channel == "webhook":
            webhook_url = (target_config.get("webhook_url") or "").strip()
            if webhook_url and webhook_url.startswith("http"):
                webhook_url = await ensure_public_http_url(webhook_url)
                res = await client.post(
                    webhook_url,
                    json={
                        "content": message,
                        "text": message,
                        "message": message,
                        "source": "Workspace",
                    },
                )
                return res.status_code in (200, 204)

    except UnsafeURLError as exc:
        logger.warning("Refused %s notification target: %s", channel, exc)
    except Exception as exc:
        logger.warning("Failed to send %s notification: %s", channel, exc)

    return False


async def _dispatch_to_user(
    client: httpx.AsyncClient,
    config: Dict[str, Any],
    event_type: str,
    message: str,
    deep_link: str = "",
) -> int:
    """Send to every configured channel of one user; return successes."""
    events = config.get("events") or {}
    # Check subscription
    if not events.get(event_type, True):
        return 0

    sent = 0

    # Dispatch to each configured channel
    if config.get("line_token") or config.get("line_webhook_url"):
        if await send_to_channel(client, "line", config, message):
            sent += 1

    if config.get("telegram_bot_token") and config.get("telegram_chat_id"):
        if await send_to_channel(client, "telegram", config, message, deep_link):
            sent += 1

    if config.get("webhook_url"):
        if await send_to_channel(client, "webhook", config, message):
            sent += 1

    return sent


async def dispatch_external_config(
    raw_config: Optional[str],
    title: str,
    body: str = "",
    deep_link: str = "/dashboard",
) -> int:
    """Forward a single in-app alert to a user's configured external channels.

    Takes the raw ``User.external_notifications`` JSON string so it can run
    safely inside FastAPI ``BackgroundTasks`` after the request DB session closes.
    """
    if not raw_config:
        return 0
    try:
        config = json.loads(raw_config)
    except (TypeError, ValueError):
        return 0
    if not isinstance(config, dict):
        return 0

    events = config.get("events") or {}
    if not events.get("all_web_alerts", True):
        return 0

    has_target = bool(
        (config.get("telegram_bot_token") and config.get("telegram_chat_id"))
        or config.get("webhook_url")
        or config.get("line_token")
        or config.get("line_webhook_url")
    )
    if not has_target:
        return 0

    message = f"{title}\n{body}".strip() if body else title
    sent = 0
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
        if config.get("line_token") or config.get("line_webhook_url"):
            if await send_to_channel(client, "line", config, message, deep_link):
                sent += 1
        if config.get("telegram_bot_token") and config.get("telegram_chat_id"):
            if await send_to_channel(client, "telegram", config, message, deep_link):
                sent += 1
        if config.get("webhook_url"):
            if await send_to_channel(client, "webhook", config, message, deep_link):
                sent += 1
    return sent


DEFAULT_SCHEDULE_HOURS: Dict[str, int] = {
    "daily_summary": 8,
    "market_alert": 17,
}


def get_scheduled_hour(config: Dict[str, Any], event_type: str) -> Optional[int]:
    """Return the configured Bangkok hour (0..23) for a scheduled digest event."""
    default = DEFAULT_SCHEDULE_HOURS.get(event_type)
    if default is None:
        return None
    schedule = config.get("schedule")
    if isinstance(schedule, dict):
        raw = schedule.get(f"{event_type}_hour")
        if isinstance(raw, int) and not isinstance(raw, bool) and 0 <= raw <= 23:
            return raw
    return default


async def dispatch_event_notifications(
    db: AsyncSession,
    event_type: str,
    message: str = "",
    *,
    message_builder: Optional[Callable[[User], Awaitable[str]]] = None,
    target_hour: Optional[int] = None,
) -> int:
    """Deliver a scheduled event to every active account that wants it.

    A user who only installed the app (Web Push, no external channel) used to be
    skipped entirely, and the two digests went out over Telegram/webhook only —
    nothing reached a phone or the in-app bell. Each subscribed account now gets
    Web Push plus a durable ``NotificationLog`` row, and external channels when
    configured. The return value stays the number of external sends.
    """
    title, url, log_type = EVENT_PRESENTATION.get(
        event_type, ("การแจ้งเตือน", "/dashboard", "system")
    )
    stmt = (
        select(User)
        .options(undefer(User.dashboard_layout))
        .where(User.is_active.is_(True))
    )
    result = await db.execute(stmt)
    users = result.scalars().all()

    now = utcnow()
    # One archive row per event per day: a retry updates it instead of piling up.
    client_id = f"event-{event_type}-{now.date().isoformat()}"
    external_sent = 0

    # Redirects are off so an allowed public host cannot bounce the request to
    # an internal address after the SSRF check above.
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
        for user in users:
            config: Dict[str, Any] = {}
            if user.external_notifications:
                try:
                    parsed = json.loads(user.external_notifications)
                    if isinstance(parsed, dict):
                        config = parsed
                except Exception:
                    config = {}

            events = config.get("events") or {}
            if not events.get(event_type, True):
                continue

            if target_hour is not None:
                expected_hour = get_scheduled_hour(config, event_type)
                if expected_hour is not None and expected_hour != target_hour:
                    continue

            user_message = (
                await message_builder(user) if message_builder is not None else message
            )
            if not (user_message or "").strip():
                continue

            if config:
                external_sent += await _dispatch_to_user(
                    client, config, event_type, user_message, url
                )

            try:
                await send_web_push_to_user(
                    db, user, title, user_message, url, commit=False
                )
            except Exception as exc:
                logger.warning(
                    "Web push for %s failed for user %s: %s",
                    event_type,
                    user.id,
                    exc,
                    exc_info=True,
                )

            try:
                existing = await db.execute(
                    select(NotificationLog).where(
                        NotificationLog.user_id == user.id,
                        NotificationLog.client_id == client_id,
                    )
                )
                row = existing.scalar_one_or_none()
                if row is not None:
                    row.title = title
                    row.body = user_message
                    row.occurred_at = now
                    row.read_at = None
                else:
                    db.add(
                        NotificationLog(
                            user_id=user.id,
                            client_id=client_id,
                            type=log_type,
                            level="info",
                            title=title,
                            body=user_message,
                            occurred_at=now,
                        )
                    )
            except Exception as exc:
                logger.warning(
                    "Could not archive %s for user %s: %s",
                    event_type,
                    user.id,
                    exc,
                    exc_info=True,
                )

    try:
        await db.commit()
    except Exception as exc:
        logger.warning("Could not commit %s notifications: %s", event_type, exc)
        await db.rollback()

    return external_sent
