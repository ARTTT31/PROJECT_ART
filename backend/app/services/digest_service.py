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
    SET_TTL,
    _cached as _market_cached,
)
from app.services.market_provider import (
    QuoteItem,
    _fetch_currency,
    _fetch_currency_ecb,
    _fetch_gold,
    _fetch_gold_futures,
    _fetch_quote,
    _fetch_set_index,
)
from app.api.v1.endpoints.oil_prices import NS_OIL_PRICES
from app.services.oil_prices_provider import (
    BANGCHAK_OIL_URL,
    _parse_bangchak_data,
)
from app.domain.company_holidays import parse_company_calendar
from app.domain.dashboard_widgets import get_enabled_widgets
from app.models.finance import FinanceEntry, FinanceSettings
from app.models.personal_items import PersonalReminderRow, QuickNoteRow, WatchlistRow
from app.models.user import User
from app.services.football_provider import _fetch_events as _fetch_epl_events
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
    lines = ["💵 ค่าเงินบาท (THB):"]
    for i in range(0, len(parts), 2):
        lines.append(f"  • {' · '.join(parts[i : i + 2])}")
    return lines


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


def _format_oil_summary_lines(prices: list[dict[str, Any]]) -> list[str]:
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
        return []
    lines = ["⛽ ราคาน้ำมันวันนี้ (บาท/ลิตร):"]
    for i in range(0, len(parts), 2):
        lines.append(f"  • {' · '.join(parts[i : i + 2])}")
    return lines


async def build_market_summary_data(db: Optional[AsyncSession] = None) -> dict[str, Any]:
    """Fetch SET index, exchange rates, gold, and retail oil prices into structured blocks."""
    today_label = _bangkok_today().strftime("%d/%m/%Y")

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

    market_block: list[str] = []
    if set_index and set_index.get("value") is not None:
        val = float(set_index["value"])
        chg = float(set_index.get("change") or 0.0)
        pct = float(set_index.get("change_percent") or 0.0)
        arrow = "🔺" if chg > 0 else ("🔻" if chg < 0 else "➖")
        stale_tag = " (ล่าสุด)" if set_stale else ""
        market_block.append(
            f"  {arrow} SET Index: {val:,.2f} ({_format_signed(chg)} / {_format_signed(pct, '%')}){stale_tag}"
        )

    if thai_gold and thai_gold.get("buy") is not None and thai_gold.get("sell") is not None:
        buy = float(thai_gold["buy"])
        sell = float(thai_gold["sell"])
        stale_tag = " (ล่าสุด)" if gold_stale else ""
        market_block.append(
            f"  🪙 ทองคำแท่ง 96.5%: รับซื้อ {buy:,.0f} · ขายออก {sell:,.0f} บ.{stale_tag}"
        )
    elif comex_gold and comex_gold.get("value") is not None:
        val = float(comex_gold["value"])
        pct = float(comex_gold.get("change_percent") or 0.0)
        stale_tag = " (ล่าสุด)" if comex_stale else ""
        market_block.append(
            f"  🪙 ทองคำ COMEX: ${val:,.2f}/oz ({_format_signed(pct, '%')}){stale_tag}"
        )

    market_lines = ["📊 ตลาดหุ้นและทองคำ:", *market_block] if market_block else []

    currency_block = frankfurter or ecb
    fx_lines = _format_market_rates(currency_block) if currency_block else []
    oil_lines = _format_oil_summary_lines(oil_prices)

    return {
        "today_label": today_label,
        "market_lines": market_lines,
        "fx_lines": fx_lines,
        "oil_lines": oil_lines,
    }


async def build_market_summary_message(db: Optional[AsyncSession] = None) -> str:
    """Fetch SET index, exchange rates, gold, and retail oil prices into a compact digest."""
    data = await build_market_summary_data(db)
    lines: list[str] = [f"📈 สรุปตลาด & ค่าเงิน · {data['today_label']}"]

    sections = [
        block
        for block in (data["market_lines"], data["fx_lines"], data["oil_lines"])
        if block
    ]
    if not sections:
        lines.extend(["", "ไม่สามารถดึงข้อมูลตลาดล่าสุดได้ในขณะนี้ กรุณาตรวจสอบบนแดชบอร์ด"])
        return "\n".join(lines)

    for block in sections:
        lines.append("")
        lines.extend(block)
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

    rows: list[str] = []
    for row in items:
        q = quote_cache.get(row.symbol)
        if q is None:
            continue
        display = row.label or row.symbol
        pct = q.change_percent if q.change_percent is not None else 0.0
        arrow = "🔺" if pct > 0 else ("🔻" if pct < 0 else "➖")
        rows.append(f"  {arrow} {display}: {q.price:,.2f} ({_format_signed(pct, '%')})")

    if not rows:
        return []
    return ["⭐ Watchlist:", *rows]


async def _get_user_finance_lines(
    db: AsyncSession,
    user_id: int,
    today: date,
) -> list[str]:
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
        return []

    month_line = f"  • เดือนนี้: {month_val:,.0f} บาท"
    if budget is not None and budget > 0:
        pct = float(month_val / budget * 100)
        month_line += f" ({pct:.0f}% ของงบ {budget:,.0f})"
    return [
        "💸 รายจ่ายของคุณ:",
        f"  • วันนี้: {today_val:,.0f} บาท",
        month_line,
    ]


async def build_market_summary_for_user(
    db: AsyncSession,
    user: User,
    shared_message: Optional[str] = None,
    quote_cache: Optional[dict[str, Optional[QuoteItem]]] = None,
    market_data: Optional[dict[str, Any]] = None,
) -> str:
    """Combine market digest sections based on the user's enabled dashboard widgets."""
    enabled = get_enabled_widgets(user)
    sections: list[list[str]] = []

    if shared_message is not None:
        lines = [shared_message]
        has_base = True
    else:
        data = market_data if market_data is not None else await build_market_summary_data(db)
        lines = [f"📈 สรุปตลาด & ค่าเงิน · {data['today_label']}"]
        has_base = False
        if "market" in enabled:
            if data.get("market_lines"):
                sections.append(data["market_lines"])
            if data.get("fx_lines"):
                sections.append(data["fx_lines"])
        if "oilprice" in enabled and data.get("oil_lines"):
            sections.append(data["oil_lines"])

    if "watchlist" in enabled:
        cache = quote_cache if quote_cache is not None else {}
        watchlist_lines = await _get_user_watchlist_lines(db, user.id, cache)
        if watchlist_lines:
            sections.append(watchlist_lines)

    if "finance" in enabled:
        finance_lines = await _get_user_finance_lines(db, user.id, _bangkok_today())
        if finance_lines:
            sections.append(finance_lines)

    if not has_base and not sections:
        return ""

    for block in sections:
        lines.append("")
        lines.extend(block)

    return "\n".join(lines)


def _get_user_today_company_holidays(user: User, today: date) -> list[str]:
    try:
        raw = getattr(user, "company_holidays", None)
        if not raw:
            return []
        calendar = parse_company_calendar(raw)
        today_iso = today.isoformat()
        items = calendar.get(today.year, [])
        return [
            str(item.get("title") or "").strip()
            for item in items
            if item.get("date") == today_iso and str(item.get("title") or "").strip()
        ]
    except Exception as exc:
        logger.warning("Failed to read company calendar for user %s: %s", getattr(user, "id", None), exc)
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
        return f"🌤️ อากาศวันนี้: {' · '.join(parts)}"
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
        return f"😷 คุณภาพอากาศ: {' · '.join(parts)}"
    except Exception as exc:
        logger.warning("Failed to read air-quality cache for daily digest: %s", exc)
        return None


async def _get_epl_lines(db: AsyncSession, today: date) -> list[str]:
    """Return recent results or upcoming Premier League fixtures for today/yesterday."""
    payload: Optional[dict[str, Any]] = None
    try:
        payload = await get_latest_for_namespace(db, "football")
    except Exception as exc:
        logger.warning("Failed to read football cache for digest: %s", exc)
    if not payload or not isinstance(payload.get("events"), list):
        try:
            payload = await _fetch_epl_events(None)
        except Exception as exc:
            logger.warning("Failed to fetch EPL events for digest: %s", exc)
            return []

    events = payload.get("events") or []
    yesterday = today - timedelta(days=1)
    tomorrow = today + timedelta(days=1)
    match_lines: list[str] = []

    for ev in events:
        if not isinstance(ev, dict):
            continue
        kickoff_raw = ev.get("kickoff")
        if not isinstance(kickoff_raw, str):
            continue
        try:
            kickoff_bkk = datetime.fromisoformat(kickoff_raw.replace("Z", "+00:00")).astimezone(
                BANGKOK_TZ
            )
        except ValueError:
            continue

        kick_date = kickoff_bkk.date()
        completed = bool(ev.get("completed"))
        home = ev.get("home") or {}
        away = ev.get("away") or {}
        h_name = str(home.get("name") or "").strip()
        a_name = str(away.get("name") or "").strip()
        if not h_name or not a_name:
            continue

        if completed and kick_date in (yesterday, today):
            h_score = home.get("score")
            a_score = away.get("score")
            if h_score is not None and a_score is not None:
                match_lines.append(f"  • FT: {h_name} {h_score}-{a_score} {a_name}")
        elif not completed and kick_date in (today, tomorrow):
            hhmm = kickoff_bkk.strftime("%H:%M")
            day_tag = "วันนี้" if kick_date == today else "พรุ่งนี้"
            match_lines.append(f"  • {day_tag} {hhmm}: {h_name} vs {a_name}")

        if len(match_lines) >= 5:
            break

    if not match_lines:
        return []
    return ["⚽ พรีเมียร์ลีก:", *match_lines]


async def build_daily_digest_context(db: AsyncSession) -> dict[str, Any]:
    """Load shared daily digest context (date, weather, AQI, EPL) once per run."""
    today = _bangkok_today()
    weather_line = await _get_today_weather_line(db, today)
    aqi_line = await _get_today_air_quality_line(db)
    epl_lines = await _get_epl_lines(db, today)
    return {
        "today": today,
        "weather_line": weather_line,
        "aqi_line": aqi_line,
        "epl_lines": epl_lines,
    }


async def build_daily_summary_for_user(
    db: AsyncSession,
    user: User,
    context: Optional[dict[str, Any]] = None,
) -> str:
    """Format a personalized daily digest based on the user's enabled dashboard widgets."""
    enabled = get_enabled_widgets(user)
    ctx = context or await build_daily_digest_context(db)
    today: date = ctx["today"]
    tomorrow = today + timedelta(days=1)

    has_any_section = False
    lines: list[str] = [f"☀️ สรุปภารกิจประจำวัน · {today.strftime('%d/%m/%Y')}"]

    top_info: list[str] = []
    if "holidays" in enabled:
        holidays = _get_user_today_company_holidays(user, today)
        if holidays:
            top_info.append(f"📅 วันหยุด/กิจกรรมบริษัท: {', '.join(holidays)}")
    if "weather" in enabled:
        weather_line: Optional[str] = ctx.get("weather_line")
        aqi_line: Optional[str] = ctx.get("aqi_line")
        if weather_line:
            top_info.append(weather_line)
        if aqi_line:
            top_info.append(aqi_line)
    if top_info:
        has_any_section = True
        lines.append("")
        lines.extend(top_info)

    if "calendar" in enabled:
        has_any_section = True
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

        lines.append("")
        if reminders:
            lines.append(f"📌 นัดหมายวันนี้ ({len(reminders)} รายการ):")
            for item in reminders[:5]:
                kind_label = _REMINDER_KIND_LABELS.get(item.kind, item.kind)
                lines.append(f"  • [{kind_label}] {item.title}")
            if len(reminders) > 5:
                lines.append(f"  ...และอีก {len(reminders) - 5} รายการ")
        else:
            lines.append("📌 นัดหมายวันนี้: ไม่มีรายการค้าง")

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
            lines.append("")
            lines.append(f"⚠️ งานค้างเก่า ({len(overdue)} รายการ):")
            for item in overdue[:3]:
                lines.append(f"  • ({item.reminder_date.strftime('%d/%m')}) {item.title}")
            if len(overdue) > 3:
                lines.append(f"  ...และอีก {len(overdue) - 3} รายการ")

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
            lines.append("")
            lines.append(f"🗓️ พรุ่งนี้ ({len(tomorrow_items)} รายการ):")
            for item in tomorrow_items[:3]:
                kind_label = _REMINDER_KIND_LABELS.get(item.kind, item.kind)
                lines.append(f"  • [{kind_label}] {item.title}")
            if len(tomorrow_items) > 3:
                lines.append(f"  ...และอีก {len(tomorrow_items) - 3} รายการ")

    if "notes" in enabled:
        has_any_section = True
        note_res = await db.execute(
            select(QuickNoteRow)
            .where(
                QuickNoteRow.user_id == user.id,
                QuickNoteRow.done.is_(False),
            )
            .order_by(QuickNoteRow.position.asc(), QuickNoteRow.id.asc())
        )
        notes = note_res.scalars().all()

        lines.append("")
        if notes:
            lines.append(f"✅ To-do ค้างทำ ({len(notes)} รายการ):")
            for note in notes[:5]:
                lines.append(f"  • {note.text}")
            if len(notes) > 5:
                lines.append(f"  ...และอีก {len(notes) - 5} รายการ")
        else:
            lines.append("✅ To-do ค้างทำ: ไม่มีรายการค้าง")

    if "epl" in enabled:
        epl_lines: list[str] = ctx.get("epl_lines") or []
        if epl_lines:
            has_any_section = True
            lines.append("")
            lines.extend(epl_lines)

    if not has_any_section:
        return ""

    return "\n".join(lines)
