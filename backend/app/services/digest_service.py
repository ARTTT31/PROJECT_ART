"""Build human-readable daily and market digest messages for scheduled notifications.

The scheduler in ``app.main`` previously passed only a static title string to
``dispatch_event_notifications``, leaving Telegram / LINE / Web Push users with
an empty header. This module formats the actual content from existing market,
planner, personal-items, and weather-cache data.
"""

from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta
from decimal import Decimal
import logging
from typing import Any, Optional
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.market import (
    CURRENCY_TTL,
    GOLD_TTL,
    QuoteItem,
    SET_TTL,
    _cached as _market_cached,
    _fetch_currency,
    _fetch_currency_ecb,
    _fetch_gold,
    _fetch_gold_futures,
    _fetch_quote,
    _fetch_set_index,
)
from app.api.v1.endpoints.oil_prices import (
    BANGCHAK_OIL_URL,
    NS_OIL_PRICES,
    _parse_bangchak_data,
)
from app.core.company_holidays import parse_company_calendar
from app.models.finance import FinanceEntry, FinanceSettings
from app.models.personal_items import PersonalReminderRow, QuickNoteRow, WatchlistRow
from app.models.system_setting import SystemSetting
from app.models.user import User
from app.services.weather_cache import get_latest_for_namespace

logger = logging.getLogger(__name__)

BANGKOK_TZ = ZoneInfo("Asia/Bangkok")

_REMINDER_KIND_LABELS: dict[str, str] = {
    "errand": "ธุระ",
    "leave": "ลาหยุด",
    "other": "อื่นๆ",
}


def _bangkok_today() -> date:
    return datetime.now(BANGKOK_TZ).date()


def _format_signed(value: float, suffix: str = "") -> str:
    sign = "+" if value > 0 else ""
    return f"{sign}{value:,.2f}{suffix}"


def _format_market_rates(currency_block: dict[str, Any]) -> list[str]:
    rates = currency_block.get("rates") or []
    parts: list[str] = []
    for item in rates:
        code = item.get("code")
        thb = item.get("thb")
        unit = item.get("unit") or 1
        if not code or thb is None:
            continue
        label = f"{code}({unit})" if unit != 1 else str(code)
        parts.append(f"{label}: {float(thb):,.2f}")
    if not parts:
        return []
    return [f"💵 ค่าเงินบาท (THB): {' | '.join(parts)}"]


_OIL_HIGHLIGHT_KEYS: tuple[tuple[str, str], ...] = (
    ("gasohol_95", "G95"),
    ("gasohol_91", "G91"),
    ("gasohol_e20", "E20"),
    ("diesel", "ดีเซล"),
)


async def _fetch_oil_prices_list(db: Optional[AsyncSession] = None) -> list[dict[str, Any]]:
    """Fetch retail oil prices from Bangchak, falling back to L2 cache on failure."""
    try:
        async with httpx.AsyncClient(timeout=6.0, follow_redirects=True) as client:
            res = await client.get(
                BANGCHAK_OIL_URL,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
            )
            if res.status_code == 200:
                parsed = _parse_bangchak_data(res.json())
                if parsed:
                    return parsed
    except Exception as exc:
        logger.warning("Failed to fetch oil prices for digest: %s", exc)

    if db is not None:
        cached = await get_latest_for_namespace(db, NS_OIL_PRICES)
        if cached and isinstance(cached.get("prices"), list):
            return cached["prices"]
    return []


def _format_oil_summary_line(prices: list[dict[str, Any]]) -> Optional[str]:
    by_key = {
        str(item.get("key")): item.get("price")
        for item in prices
        if item.get("key") and item.get("price") is not None
    }
    parts: list[str] = []
    for key, short_label in _OIL_HIGHLIGHT_KEYS:
        price = by_key.get(key)
        if price is not None:
            parts.append(f"{short_label}: {float(price):.2f}")
    if not parts:
        return None
    return f"⛽ ราคาน้ำมันวันนี้: {' | '.join(parts)} บาท/ลิตร"


async def build_market_summary_message(db: Optional[AsyncSession] = None) -> str:
    """Fetch SET index, exchange rates, gold, and retail oil prices into a compact digest."""
    today_label = _bangkok_today().strftime("%d/%m/%Y")
    lines: list[str] = [f"📈 สรุปภาพรวมตลาด SET และค่าเงินหลังปิดตลาด ({today_label})"]

    (
        (set_index, set_stale),
        (frankfurter, _),
        (ecb, _),
        (thai_gold, gold_stale),
        (comex_gold, comex_stale),
        oil_prices,
    ) = await asyncio.gather(
        _market_cached("set", SET_TTL, _fetch_set_index),
        _market_cached("currency:frankfurter", CURRENCY_TTL, _fetch_currency),
        _market_cached("currency:ecb", CURRENCY_TTL, _fetch_currency_ecb),
        _market_cached("gold:thai_gold", GOLD_TTL, _fetch_gold),
        _market_cached("gold:comex", SET_TTL, _fetch_gold_futures),
        _fetch_oil_prices_list(db),
    )

    body_lines: list[str] = []

    if set_index and set_index.get("value") is not None:
        val = float(set_index["value"])
        chg = float(set_index.get("change") or 0.0)
        pct = float(set_index.get("change_percent") or 0.0)
        arrow = "🔺" if chg > 0 else ("🔻" if chg < 0 else "➖")
        stale_tag = " (ล่าสุด)" if set_stale else ""
        body_lines.append(
            f"{arrow} SET Index: {val:,.2f} ({_format_signed(chg)} / {_format_signed(pct, '%')}){stale_tag}"
        )

    currency_block = frankfurter or ecb
    if currency_block:
        body_lines.extend(_format_market_rates(currency_block))

    if thai_gold and thai_gold.get("buy") is not None and thai_gold.get("sell") is not None:
        buy = float(thai_gold["buy"])
        sell = float(thai_gold["sell"])
        stale_tag = " (ล่าสุด)" if gold_stale else ""
        body_lines.append(
            f"🪙 ทองคำแท่ง 96.5%: รับซื้อ {buy:,.0f} / ขายออก {sell:,.0f} บาท{stale_tag}"
        )
    elif comex_gold and comex_gold.get("value") is not None:
        val = float(comex_gold["value"])
        pct = float(comex_gold.get("change_percent") or 0.0)
        stale_tag = " (ล่าสุด)" if comex_stale else ""
        body_lines.append(
            f"🪙 ทองคำ COMEX: ${val:,.2f}/oz ({_format_signed(pct, '%')}){stale_tag}"
        )

    oil_line = _format_oil_summary_line(oil_prices)
    if oil_line:
        body_lines.append(oil_line)

    if not body_lines:
        body_lines.append("ไม่สามารถดึงข้อมูลตลาดล่าสุดได้ในขณะนี้ กรุณาตรวจสอบบนแดชบอร์ด")

    lines.extend(body_lines)
    return "\n".join(lines)


async def _get_user_watchlist_lines(
    db: AsyncSession,
    user_id: int,
    quote_cache: dict[str, Optional[QuoteItem]],
) -> list[str]:
    """Fetch quotes for up to 5 symbols in the user's watchlist."""
    res = await db.execute(
        select(WatchlistRow)
        .where(WatchlistRow.user_id == user_id)
        .order_by(WatchlistRow.position.asc(), WatchlistRow.id.asc())
        .limit(5)
    )
    items = res.scalars().all()
    if not items:
        return []

    missing = [row.symbol for row in items if row.symbol not in quote_cache]
    if missing:
        fetched = await asyncio.gather(*(_fetch_quote(sym) for sym in missing))
        for sym, quote_item in zip(missing, fetched):
            quote_cache[sym] = quote_item

    parts: list[str] = []
    for row in items:
        q = quote_cache.get(row.symbol)
        if q is None:
            continue
        display = row.label or row.symbol
        pct = q.change_percent if q.change_percent is not None else 0.0
        parts.append(f"{display}: {q.price:,.2f} ({_format_signed(pct, '%')})")

    if not parts:
        return []
    return [f"⭐ Watchlist: {' | '.join(parts)}"]


async def _get_user_finance_line(
    db: AsyncSession,
    user_id: int,
    today: date,
) -> Optional[str]:
    """Summarize today's expenses and monthly budget progress if the user tracks finance."""
    month_start = today.replace(day=1)

    today_sum = await db.scalar(
        select(func.coalesce(func.sum(FinanceEntry.amount), 0)).where(
            FinanceEntry.user_id == user_id,
            FinanceEntry.entry_type == "expense",
            FinanceEntry.entry_date == today,
        )
    )
    month_sum = await db.scalar(
        select(func.coalesce(func.sum(FinanceEntry.amount), 0)).where(
            FinanceEntry.user_id == user_id,
            FinanceEntry.entry_type == "expense",
            FinanceEntry.entry_date >= month_start,
            FinanceEntry.entry_date <= today,
        )
    )
    budget = await db.scalar(
        select(FinanceSettings.monthly_budget).where(FinanceSettings.user_id == user_id)
    )

    today_val = Decimal(today_sum or 0)
    month_val = Decimal(month_sum or 0)
    if today_val == 0 and month_val == 0 and budget is None:
        return None

    parts = [f"วันนี้ {today_val:,.0f} บาท", f"เดือนนี้ {month_val:,.0f} บาท"]
    if budget is not None and budget > 0:
        pct = float(month_val / budget * 100)
        parts[-1] += f" ({pct:.0f}% ของงบ {budget:,.0f})"
    return f"💸 รายจ่าย: {' | '.join(parts)}"


async def build_market_summary_for_user(
    db: AsyncSession,
    user: User,
    shared_message: Optional[str] = None,
    quote_cache: Optional[dict[str, Optional[QuoteItem]]] = None,
) -> str:
    """Combine the shared market digest with the user's watchlist and expense summary."""
    base = shared_message if shared_message is not None else await build_market_summary_message(db)
    lines = [base]

    cache = quote_cache if quote_cache is not None else {}
    watchlist_lines = await _get_user_watchlist_lines(db, user.id, cache)
    lines.extend(watchlist_lines)

    finance_line = await _get_user_finance_line(db, user.id, _bangkok_today())
    if finance_line:
        lines.append(finance_line)

    return "\n".join(lines)


async def _get_today_company_holidays(db: AsyncSession, today: date) -> list[str]:
    try:
        setting = await db.get(SystemSetting, "company_calendar")
        if not setting or not setting.value:
            return []
        calendar = parse_company_calendar(setting.value)
        today_iso = today.isoformat()
        items = calendar.get(today.year, [])
        return [
            str(item.get("title") or "").strip()
            for item in items
            if item.get("date") == today_iso and str(item.get("title") or "").strip()
        ]
    except Exception as exc:
        logger.warning("Failed to read company calendar for daily digest: %s", exc)
        return []


async def _get_today_weather_line(db: AsyncSession, today: date) -> Optional[str]:
    """Return a short weather summary from the latest cached forecast for today."""
    try:
        forecast = await get_latest_for_namespace(db, "forecast")
        if not forecast:
            return None
        daily = forecast.get("daily") or {}
        dates = daily.get("time") or []
        today_iso = today.isoformat()
        if today_iso not in dates:
            return None
        idx = dates.index(today_iso)
        t_max_list = daily.get("temperature_2m_max") or []
        t_min_list = daily.get("temperature_2m_min") or []
        rain_list = daily.get("precipitation_probability_max") or []

        parts: list[str] = []
        if idx < len(t_min_list) and idx < len(t_max_list):
            t_min = t_min_list[idx]
            t_max = t_max_list[idx]
            if t_min is not None and t_max is not None:
                parts.append(f"อุณหภูมิ {float(t_min):.0f}–{float(t_max):.0f}°C")
        if idx < len(rain_list) and rain_list[idx] is not None:
            parts.append(f"โอกาสฝน {int(round(float(rain_list[idx])))}%")
        if not parts:
            return None
        return f"🌤️ พยากรณ์อากาศวันนี้: {', '.join(parts)}"
    except Exception as exc:
        logger.warning("Failed to read weather cache for daily digest: %s", exc)
        return None


async def _get_today_air_quality_line(db: AsyncSession) -> Optional[str]:
    """Return a short PM2.5 / AQI summary from the latest cached air-quality payload."""
    try:
        aqi_payload = await get_latest_for_namespace(db, "air-quality")
        if not aqi_payload:
            return None
        current = aqi_payload.get("current") or {}
        pm25 = current.get("pm2_5")
        us_aqi = current.get("us_aqi")
        if pm25 is None and us_aqi is None:
            return None

        parts: list[str] = []
        if pm25 is not None:
            parts.append(f"PM2.5: {float(pm25):.1f} µg/m³")
        if us_aqi is not None:
            parts.append(f"AQI {int(round(float(us_aqi)))}")
        return f"😷 คุณภาพอากาศ: {', '.join(parts)}"
    except Exception as exc:
        logger.warning("Failed to read air-quality cache for daily digest: %s", exc)
        return None


async def build_daily_digest_context(db: AsyncSession) -> dict[str, Any]:
    """Load shared daily digest context (date, holidays, weather, AQI) once per run."""
    today = _bangkok_today()
    holidays = await _get_today_company_holidays(db, today)
    weather_line = await _get_today_weather_line(db, today)
    aqi_line = await _get_today_air_quality_line(db)
    return {
        "today": today,
        "holidays": holidays,
        "weather_line": weather_line,
        "aqi_line": aqi_line,
    }


async def build_daily_summary_for_user(
    db: AsyncSession,
    user: User,
    context: Optional[dict[str, Any]] = None,
) -> str:
    """Format a personalized daily digest for one user."""
    ctx = context or await build_daily_digest_context(db)
    today: date = ctx["today"]
    tomorrow = today + timedelta(days=1)
    holidays: list[str] = ctx["holidays"]
    weather_line: Optional[str] = ctx["weather_line"]
    aqi_line: Optional[str] = ctx.get("aqi_line")

    lines: list[str] = [f"☀️ สรุปภารกิจและรายงานประจำวัน ({today.strftime('%d/%m/%Y')})"]

    if holidays:
        lines.append(f"📅 วันหยุด/กิจกรรมบริษัท: {', '.join(holidays)}")

    if weather_line:
        lines.append(weather_line)
    if aqi_line:
        lines.append(aqi_line)

    # Today's pending reminders
    rem_res = await db.execute(
        select(PersonalReminderRow)
        .where(
            PersonalReminderRow.user_id == user.id,
            PersonalReminderRow.reminder_date == today,
            PersonalReminderRow.done.is_(False),
        )
        .order_by(PersonalReminderRow.position.asc(), PersonalReminderRow.id.asc())
    )
    reminders = rem_res.scalars().all()

    if reminders:
        lines.append(f"📌 นัดหมาย/เตือนความจำวันนี้ ({len(reminders)} รายการ):")
        for item in reminders[:5]:
            kind_label = _REMINDER_KIND_LABELS.get(item.kind, item.kind)
            lines.append(f"• [{kind_label}] {item.title}")
        if len(reminders) > 5:
            lines.append(f"  ...และอีก {len(reminders) - 5} รายการ")
    else:
        lines.append("📌 นัดหมาย/เตือนความจำวันนี้: ไม่มีรายการค้าง")

    # Overdue pending reminders
    overdue_res = await db.execute(
        select(PersonalReminderRow)
        .where(
            PersonalReminderRow.user_id == user.id,
            PersonalReminderRow.reminder_date < today,
            PersonalReminderRow.done.is_(False),
        )
        .order_by(PersonalReminderRow.reminder_date.desc(), PersonalReminderRow.id.asc())
    )
    overdue = overdue_res.scalars().all()
    if overdue:
        lines.append(f"⚠️ งาน/นัดหมายค้างเก่า ({len(overdue)} รายการ):")
        for item in overdue[:3]:
            lines.append(f"• ({item.reminder_date.strftime('%d/%m')}) {item.title}")
        if len(overdue) > 3:
            lines.append(f"  ...และอีก {len(overdue) - 3} รายการ")

    # Tomorrow's reminders
    tomorrow_res = await db.execute(
        select(PersonalReminderRow)
        .where(
            PersonalReminderRow.user_id == user.id,
            PersonalReminderRow.reminder_date == tomorrow,
            PersonalReminderRow.done.is_(False),
        )
        .order_by(PersonalReminderRow.position.asc(), PersonalReminderRow.id.asc())
    )
    tomorrow_items = tomorrow_res.scalars().all()
    if tomorrow_items:
        lines.append(f"🗓️ พรุ่งนี้ ({len(tomorrow_items)} รายการ):")
        for item in tomorrow_items[:3]:
            kind_label = _REMINDER_KIND_LABELS.get(item.kind, item.kind)
            lines.append(f"• [{kind_label}] {item.title}")
        if len(tomorrow_items) > 3:
            lines.append(f"  ...และอีก {len(tomorrow_items) - 3} รายการ")

    # Open quick notes / To-do
    note_res = await db.execute(
        select(QuickNoteRow)
        .where(
            QuickNoteRow.user_id == user.id,
            QuickNoteRow.done.is_(False),
        )
        .order_by(QuickNoteRow.position.asc(), QuickNoteRow.id.asc())
    )
    notes = note_res.scalars().all()

    if notes:
        lines.append(f"✅ To-do ที่ยังไม่เสร็จ ({len(notes)} รายการ):")
        for note in notes[:5]:
            lines.append(f"• {note.text}")
        if len(notes) > 5:
            lines.append(f"  ...และอีก {len(notes) - 5} รายการ")
    else:
        lines.append("✅ To-do ที่ยังไม่เสร็จ: ไม่มีรายการค้าง")

    return "\n".join(lines)
