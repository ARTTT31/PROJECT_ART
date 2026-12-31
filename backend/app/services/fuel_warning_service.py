"""Fuel Price Change Early Warning Service.

Checks Bangchak Open API for tomorrow's retail fuel price changes (usually announced
around 17:00-18:00) and dispatches Web Push notifications and external alerts to users.
Includes de-duplication to prevent sending multiple alerts on the same calendar day.
"""

import datetime
import json
import logging
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo
import httpx
from sqlalchemy import select
from sqlalchemy.orm import undefer
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.dashboard_widgets import get_enabled_widgets
from app.services.oil_prices_provider import BANGCHAK_OIL_URL
from app.models.notification_log import NotificationLog
from app.models.system_setting import SystemSetting
from app.models.user import User
from app.services.notification_dispatcher import send_to_channel
from app.services.web_push_service import send_web_push_to_user

logger = logging.getLogger(__name__)

LAST_WARNING_SETTING_KEY = "last_fuel_warning_date"


def parse_bangchak_tomorrow_changes(raw_data: Any) -> List[Dict[str, Any]]:
    """Parse Bangchak API JSON response and extract tomorrow's price changes."""
    if not raw_data or not isinstance(raw_data, list):
        return []

    first = raw_data[0]
    raw_list = first.get("OilList", [])
    if isinstance(raw_list, str):
        try:
            raw_list = json.loads(raw_list)
        except Exception:
            raw_list = []

    changes: List[Dict[str, Any]] = []
    for item in raw_list:
        name = item.get("OilName", "").strip()
        price_today = item.get("PriceToday")
        price_tomorrow = item.get("PriceTomorrow")

        if price_today is not None and price_tomorrow is not None:
            try:
                p_today = float(price_today)
                p_tomorrow = float(price_tomorrow)
                diff = round(p_tomorrow - p_today, 2)
                if diff != 0:
                    changes.append({
                        "name": name,
                        "today": p_today,
                        "tomorrow": p_tomorrow,
                        "diff": diff,
                    })
            except (ValueError, TypeError):
                continue

    return changes


def _fuel_detail_lines(changes: List[Dict[str, Any]], limit: int = 6) -> List[str]:
    """One line per fuel whose price moves, biggest change first.

    The alert used to name two fuels in a sentence. The full list is what makes
    the message worth keeping: which grade, from what price to what price.
    """
    ordered = sorted(changes, key=lambda c: abs(float(c["diff"])), reverse=True)
    lines: List[str] = []
    for change in ordered[:limit]:
        diff = float(change["diff"])
        sign = "+" if diff > 0 else ""
        lines.append(
            f"  • {change['name']}: {float(change['today']):.2f} → "
            f"{float(change['tomorrow']):.2f} บ./ลิตร ({sign}{diff:.2f})"
        )
    if len(ordered) > limit:
        lines.append(f"  ...และอีก {len(ordered) - limit} รายการ")
    return lines


async def check_fuel_price_changes() -> List[Dict[str, Any]]:
    """Fetch live data from Bangchak API and check tomorrow's changes."""
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
            res = await client.get(
                BANGCHAK_OIL_URL,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
            )
            if res.status_code == 200:
                payload = res.json()
                return parse_bangchak_tomorrow_changes(payload)
    except Exception as exc:
        logger.warning("Failed to fetch Bangchak tomorrow prices: %s", exc)

    return []


async def dispatch_fuel_warning_if_changed(
    db: AsyncSession,
    mock_changes: Optional[List[Dict[str, Any]]] = None,
    force: bool = False,
) -> Dict[str, Any]:
    """Check and dispatch early fuel warnings if price changes are detected.

    Args:
        db: Async database session.
        mock_changes: Optional injected list of changes (for testing).
        force: If True, bypasses same-day de-duplication check.

    Returns:
        Summary dict of the operation.
    """
    bangkok_now = datetime.datetime.now(ZoneInfo("Asia/Bangkok"))
    today_str = bangkok_now.date().strftime("%Y-%m-%d")
    # The announcement happens in the evening and the price applies from the next
    # retail day, so the message has to say when it was detected — that is the
    # number a user compares against the pump sign.
    detected_label = bangkok_now.strftime("%d/%m/%Y %H:%M")

    # 1. De-duplication check
    if not force:
        setting = await db.get(SystemSetting, LAST_WARNING_SETTING_KEY)
        if setting and setting.value == today_str:
            return {
                "sent": False,
                "reason": f"Already notified today ({today_str})",
                "changes": [],
            }

    # 2. Check for changes
    changes = mock_changes if mock_changes is not None else await check_fuel_price_changes()
    if not changes:
        return {
            "sent": False,
            "reason": "No price changes announced for tomorrow",
            "changes": [],
        }

    # Filter increases vs decreases
    increases = [c for c in changes if c["diff"] > 0]
    decreases = [c for c in changes if c["diff"] < 0]

    if increases:
        max_inc = max(c["diff"] for c in increases)
        sample_names = ", ".join(c["name"] for c in increases[:2])
        title = "⚠️ ราคาน้ำมันจะปรับขึ้นพรุ่งนี้"
        body = "\n".join(
            [
                "",
                f"พรุ่งนี้ปรับขึ้นสูงสุด +{max_inc:.2f} บาท/ลิตร ({sample_names})",
                "💡 แนะนำแวะเติมน้ำมันก่อนกลับบ้านครับ",
            ]
        )
    elif decreases:
        max_dec = abs(min(c["diff"] for c in decreases))
        sample_names = ", ".join(c["name"] for c in decreases[:2])
        title = "🎉 ราคาน้ำมันจะปรับลดลงพรุ่งนี้"
        body = "\n".join(
            [
                "",
                f"พรุ่งนี้ปรับลดลงสูงสุด -{max_dec:.2f} บาท/ลิตร ({sample_names})",
                "💡 อดใจรอเติมพรุ่งนี้เพื่อความประหยัดครับ",
            ]
        )
    else:
        return {"sent": False, "reason": "No net price difference", "changes": []}

    stamp_line = f"⏰ ตรวจพบเมื่อ {detected_label} น. · มีผลตั้งแต่พรุ่งนี้"
    detail = _fuel_detail_lines(changes)
    if detail:
        body = "\n".join([body, stamp_line, "", "⛽ รายการที่ปรับราคา:", *detail])
    else:
        body = "\n".join([body, stamp_line])

    # 3. Find active users and dispatch
    stmt = (
        select(User)
        .options(undefer(User.dashboard_layout))
        .where(User.is_active.is_(True))
    )
    result = await db.execute(stmt)
    users = result.scalars().all()

    web_push_count = 0
    external_count = 0

    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as http_client:
        for user in users:
            config = {}
            if user.external_notifications:
                try:
                    parsed = json.loads(user.external_notifications)
                    if isinstance(parsed, dict):
                        config = parsed
                except Exception:
                    config = {}

            # The settings API stores this switch as ``oil_alert``. Reading it
            # before the push is what makes the toggle mean anything: the push
            # used to go to every subscribed phone regardless of the setting.
            events = config.get("events") or {}
            if not events.get("oil_alert", True):
                continue

            if "oilprice" not in get_enabled_widgets(user):
                continue

            # A) Web Push
            try:
                sent = await send_web_push_to_user(
                    db=db,
                    user=user,
                    title=title,
                    body=body,
                    url="/dashboard?action=oil-prices",
                )
                if sent:
                    web_push_count += 1
            except Exception:
                pass

            # B) External Channels (LINE / Telegram / Webhook)
            if config:
                try:
                    msg = f"{title}\n{body}"
                    if config.get("line_token") or config.get("line_webhook_url"):
                        if await send_to_channel(http_client, "line", config, msg):
                            external_count += 1
                    if config.get("telegram_bot_token") and config.get("telegram_chat_id"):
                        if await send_to_channel(
                            http_client,
                            "telegram",
                            config,
                            msg,
                            deep_link="/dashboard?action=oil-prices",
                        ):
                            external_count += 1
                    if config.get("webhook_url"):
                        if await send_to_channel(http_client, "webhook", config, msg):
                            external_count += 1
                except Exception:
                    pass

            # C) Notification History Log (Idempotent & safe against duplicate key conflicts)
            now_utc = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
            client_id = f"fuel-warn-{today_str}-{int(now_utc.timestamp())}-{user.id}"
            try:
                log_stmt = select(NotificationLog).where(
                    NotificationLog.user_id == user.id,
                    NotificationLog.client_id == client_id,
                )
                log_res = await db.execute(log_stmt)
                existing_log = log_res.scalar_one_or_none()
                if existing_log:
                    existing_log.title = title
                    existing_log.body = body
                    existing_log.occurred_at = now_utc
                    existing_log.read_at = None
                else:
                    log_entry = NotificationLog(
                        user_id=user.id,
                        client_id=client_id,
                        type="oilprice",
                        level="warning" if increases else "info",
                        title=title,
                        body=body,
                        occurred_at=now_utc,
                        read_at=None,
                    )
                    db.add(log_entry)
            except Exception:
                pass

    # 4. Record last sent date for de-duplication
    try:
        setting = await db.get(SystemSetting, LAST_WARNING_SETTING_KEY)
        if not setting:
            setting = SystemSetting(key=LAST_WARNING_SETTING_KEY, value=today_str)
            db.add(setting)
        else:
            setting.value = today_str

        await db.commit()
    except Exception as exc:
        logger.warning("Failed to commit fuel warning record: %s", exc)
        await db.rollback()

    return {
        "sent": True,
        "date": today_str,
        "title": title,
        "body": body,
        "web_push_count": web_push_count,
        "external_count": external_count,
        "changes": changes,
    }
