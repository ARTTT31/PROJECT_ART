"""Unit tests for daily and market digest message builders."""

from datetime import date, timedelta
from decimal import Decimal
import json

from app.api.v1.endpoints.market import QuoteItem
from app.models.finance import FinanceEntry, FinanceSettings
from app.models.personal_items import PersonalReminderRow, QuickNoteRow, WatchlistRow
from app.models.weather_cache import WeatherCacheEntry
from app.services import digest_service
from app.services import notification_dispatcher as dispatcher


async def test_market_summary_formats_set_currency_and_thai_gold(monkeypatch):
    monkeypatch.setattr(digest_service, "_bangkok_today", lambda: date(2026, 11, 30))

    async def fake_cached(key, ttl, loader, timeout=6.0):
        data = {
            "set": ({"value": 1425.5, "change": 12.3, "change_percent": 0.87}, False),
            "currency:frankfurter": (
                {
                    "rates": [
                        {"code": "USD", "unit": 1, "thb": 34.52},
                        {"code": "JPY", "unit": 100, "thb": 22.85},
                    ]
                },
                False,
            ),
            "currency:ecb": (None, False),
            "gold:thai_gold": ({"buy": 42800, "sell": 42900}, False),
            "gold:comex": (None, False),
        }
        return data[key]

    monkeypatch.setattr(digest_service, "_market_cached", fake_cached)

    async def fake_oil(db=None):
        return [
            {"key": "gasohol_95", "price": 35.85},
            {"key": "gasohol_91", "price": 35.48},
            {"key": "gasohol_e20", "price": 33.74},
            {"key": "diesel", "price": 32.94},
        ]

    monkeypatch.setattr(digest_service, "_fetch_oil_prices_list", fake_oil)

    msg = await digest_service.build_market_summary_message()

    assert "📈 สรุปตลาด & ค่าเงิน · 30/11/2026" in msg
    assert "📊 ตลาดหุ้นและทองคำ:" in msg
    assert "SET Index: 1,425.50 (+12.30 / +0.87%)" in msg
    assert "USD: 34.52 · JPY(100): 22.85" in msg
    assert "ทองคำแท่ง 96.5%: รับซื้อ 42,800 · ขายออก 42,900 บ." in msg
    assert "⛽ ราคาน้ำมันวันนี้ (บาท/ลิตร):" in msg
    assert "G95: 35.85 · G91: 35.48" in msg
    assert "E20: 33.74 · ดีเซล: 32.94" in msg


async def test_market_summary_falls_back_gracefully_when_all_sources_fail(monkeypatch):
    monkeypatch.setattr(digest_service, "_bangkok_today", lambda: date(2026, 11, 30))

    async def fake_cached(key, ttl, loader, timeout=6.0):
        return None, False

    async def fake_oil(db=None):
        return []

    monkeypatch.setattr(digest_service, "_market_cached", fake_cached)
    monkeypatch.setattr(digest_service, "_fetch_oil_prices_list", fake_oil)

    msg = await digest_service.build_market_summary_message()

    assert "📈 สรุปตลาด & ค่าเงิน · 30/11/2026" in msg
    assert "ไม่สามารถดึงข้อมูลตลาดล่าสุดได้ในขณะนี้" in msg


async def test_daily_summary_includes_holidays_weather_reminders_and_todos(
    monkeypatch, make_user, db_session
):
    today = date(2026, 11, 30)
    monkeypatch.setattr(digest_service, "_bangkok_today", lambda: today)

    user = await make_user(email="digest@example.com")
    other_user = await make_user(email="other@example.com")
    user.company_holidays = json.dumps(
        {
            "2026": [
                {"date": "2026-11-30", "title": "วันประชุมใหญ่ประจำปี"},
                {"date": "2026-12-05", "title": "วันพ่อแห่งชาติ"},
            ]
        }
    )

    db_session.add(
        WeatherCacheEntry(
            key="forecast:13.7563:100.5018:7:Asia/Bangkok",
            payload=json.dumps(
                {
                    "daily": {
                        "time": ["2026-11-30"],
                        "temperature_2m_min": [24.2],
                        "temperature_2m_max": [33.6],
                        "precipitation_probability_max": [40],
                    }
                }
            ),
        )
    )
    db_session.add(
        WeatherCacheEntry(
            key="air-quality:13.7563:100.5018:Asia/Bangkok",
            payload=json.dumps(
                {
                    "current": {
                        "pm2_5": 38.4,
                        "us_aqi": 108,
                    }
                }
            ),
        )
    )
    db_session.add_all(
        [
            PersonalReminderRow(
                user_id=user.id,
                client_id="r1",
                reminder_date=today,
                title="ส่งรายงานประจำเดือน",
                kind="errand",
                done=False,
                position=0,
            ),
            PersonalReminderRow(
                user_id=user.id,
                client_id="r2",
                reminder_date=today,
                title="รายการที่ทำเสร็จแล้ว",
                kind="other",
                done=True,
                position=1,
            ),
            PersonalReminderRow(
                user_id=user.id,
                client_id="r3",
                reminder_date=today + timedelta(days=1),
                title="นัดพรุ่งนี้",
                kind="errand",
                done=False,
                position=2,
            ),
            PersonalReminderRow(
                user_id=user.id,
                client_id="r4",
                reminder_date=today - timedelta(days=2),
                title="งานค้างเมื่อวานซืน",
                kind="errand",
                done=False,
                position=3,
            ),
            QuickNoteRow(
                user_id=user.id,
                client_id="n1",
                text="เตรียมสไลด์ประชุม",
                done=False,
                position=0,
            ),
            QuickNoteRow(
                user_id=user.id,
                client_id="n2",
                text="โน้ตที่เสร็จแล้ว",
                done=True,
                position=1,
            ),
        ]
    )
    await db_session.commit()

    msg = await digest_service.build_daily_summary_for_user(db_session, user)

    assert "☀️ สรุปภารกิจประจำวัน · 30/11/2026" in msg
    assert "วันประชุมใหญ่ประจำปี" in msg
    assert "วันพ่อแห่งชาติ" not in msg
    assert "🌤️ อากาศวันนี้: อุณหภูมิ 24–34°C · โอกาสฝน 40%" in msg
    assert "😷 คุณภาพอากาศ: PM2.5: 38.4 µg/m³ · AQI 108" in msg
    assert "📌 นัดหมายวันนี้ (1 รายการ):" in msg
    assert "  • [ธุระ] ส่งรายงานประจำเดือน" in msg
    assert "รายการที่ทำเสร็จแล้ว" not in msg
    assert "⚠️ งานค้างเก่า (1 รายการ):" in msg
    assert "  • (28/11) งานค้างเมื่อวานซืน" in msg
    assert "🗓️ พรุ่งนี้ (1 รายการ):" in msg
    assert "  • [ธุระ] นัดพรุ่งนี้" in msg
    assert "✅ To-do ค้างทำ (1 รายการ):" in msg
    assert "  • เตรียมสไลด์ประชุม" in msg
    assert "โน้ตที่เสร็จแล้ว" not in msg

    other_msg = await digest_service.build_daily_summary_for_user(db_session, other_user)
    assert "วันประชุมใหญ่ประจำปี" not in other_msg


async def test_daily_summary_empty_state_has_clear_body(monkeypatch, make_user, db_session):
    today = date(2026, 11, 30)
    monkeypatch.setattr(digest_service, "_bangkok_today", lambda: today)
    user = await make_user(email="empty-digest@example.com")

    msg = await digest_service.build_daily_summary_for_user(db_session, user)

    assert "☀️ สรุปภารกิจประจำวัน · 30/11/2026" in msg
    assert "ไม่มีรายการค้าง" in msg


async def test_dispatch_event_notifications_supports_per_user_message_builder(
    monkeypatch, make_user, db_session
):
    sent_payloads: list[dict] = []

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, **kwargs):
            sent_payloads.append({"url": url, **kwargs})

            class Resp:
                status_code = 200

            return Resp()

    async def fake_push(db, user, title, body, url="/dashboard"):
        return False

    monkeypatch.setattr(dispatcher.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(dispatcher, "send_web_push_to_user", fake_push)

    u1 = await make_user(
        email="u1@example.com",
        external_notifications=json.dumps(
            {
                "telegram_bot_token": "tok1",
                "telegram_chat_id": "111",
                "events": {"daily_summary": True},
            }
        ),
    )
    u2 = await make_user(
        email="u2@example.com",
        external_notifications=json.dumps(
            {
                "telegram_bot_token": "tok2",
                "telegram_chat_id": "222",
                "events": {"daily_summary": True},
            }
        ),
    )

    async def build_msg(user):
        return f"digest for {user.id}"

    sent = await dispatcher.dispatch_event_notifications(
        db_session, "daily_summary", message_builder=build_msg
    )

    assert sent == 2
    texts = {p["json"]["chat_id"]: p["json"]["text"] for p in sent_payloads}
    # Each account gets its own digest, rendered as Telegram HTML around the
    # headline (the footer carries the send time).
    assert texts["111"].startswith(f"<b>digest for {u1.id}</b>")
    assert texts["222"].startswith(f"<b>digest for {u2.id}</b>")
    assert texts["111"] != texts["222"]


async def test_market_summary_for_user_appends_watchlist_and_finance(
    monkeypatch, make_user, db_session
):
    today = date(2026, 11, 30)
    monkeypatch.setattr(digest_service, "_bangkok_today", lambda: today)

    user = await make_user(email="investor@example.com")
    db_session.add_all(
        [
            WatchlistRow(user_id=user.id, symbol="PTT.BK", label="PTT", position=0),
            WatchlistRow(user_id=user.id, symbol="AAPL", label=None, position=1),
            FinanceSettings(user_id=user.id, monthly_budget=Decimal("10000.00")),
            FinanceEntry(
                user_id=user.id,
                client_id="f1",
                entry_type="expense",
                label="อาหารกลางวัน",
                amount=Decimal("250.00"),
                entry_date=today,
                position=0,
            ),
            FinanceEntry(
                user_id=user.id,
                client_id="f2",
                entry_type="expense",
                label="ค่าเน็ต",
                amount=Decimal("1750.00"),
                entry_date=today.replace(day=5),
                position=1,
            ),
            FinanceEntry(
                user_id=user.id,
                client_id="f3",
                entry_type="income",
                label="เงินเดือน",
                amount=Decimal("30000.00"),
                entry_date=today,
                position=2,
            ),
        ]
    )
    await db_session.commit()

    async def fake_quote(symbol: str):
        quotes = {
            "PTT.BK": QuoteItem(symbol="PTT.BK", price=33.5, change=0.5, change_percent=1.52),
            "AAPL": QuoteItem(symbol="AAPL", price=230.0, change=-1.2, change_percent=-0.52),
        }
        return quotes.get(symbol)

    monkeypatch.setattr(digest_service, "_fetch_quote", fake_quote)

    msg = await digest_service.build_market_summary_for_user(
        db_session,
        user,
        shared_message="📈 สรุปภาพรวมตลาด (30/11/2026)",
        quote_cache={},
    )

    assert "📈 สรุปภาพรวมตลาด (30/11/2026)" in msg
    assert "⭐ Watchlist:" in msg
    assert "🔺 PTT: 33.50 (+1.52%)" in msg
    assert "🔻 AAPL: 230.00 (-0.52%)" in msg
    assert "💸 รายจ่ายของคุณ:" in msg
    assert "• วันนี้: 250 บาท" in msg
    assert "• เดือนนี้: 2,000 บาท (20% ของงบ 10,000)" in msg


async def test_daily_summary_filters_sections_by_enabled_widgets(
    monkeypatch, make_user, db_session
):
    today = date(2026, 11, 30)
    monkeypatch.setattr(digest_service, "_bangkok_today", lambda: today)

    user = await make_user(
        email="widgets-only-weather-epl@example.com",
        dashboard_layout=json.dumps({"visibleWidgetIds": ["weather", "epl"]}),
    )
    ctx = {
        "today": today,
        "weather_line": "🌤️ อากาศวันนี้: อุณหภูมิ 25–33°C",
        "aqi_line": "😷 คุณภาพอากาศ: PM2.5: 20.0 µg/m³ · AQI 68",
        "epl_lines": ["⚽ พรีเมียร์ลีก:", "  • FT: Arsenal 2-1 Chelsea"],
    }
    msg = await digest_service.build_daily_summary_for_user(db_session, user, ctx)
    assert "อากาศวันนี้" in msg
    assert "พรีเมียร์ลีก" in msg
    assert "Arsenal 2-1 Chelsea" in msg
    assert "นัดหมายวันนี้" not in msg
    assert "To-do ค้างทำ" not in msg

    empty_user = await make_user(
        email="widgets-none-daily@example.com",
        dashboard_layout=json.dumps({"visibleWidgetIds": ["qrcode"]}),
    )
    assert await digest_service.build_daily_summary_for_user(db_session, empty_user, ctx) == ""


async def test_dispatch_event_respects_target_hour_and_skips_empty_message(
    monkeypatch, make_user, db_session
):
    sent_payloads: list[dict] = []

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, **kwargs):
            sent_payloads.append({"url": url, **kwargs})

            class Resp:
                status_code = 200

            return Resp()

    async def fake_push(db, user, title, body, url="/dashboard", commit=False):
        return False

    monkeypatch.setattr(dispatcher.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(dispatcher, "send_web_push_to_user", fake_push)

    u_match = await make_user(
        email="hour9@example.com",
        external_notifications=json.dumps(
            {
                "telegram_bot_token": "tok9",
                "telegram_chat_id": "900",
                "events": {"daily_summary": True},
                "schedule": {"daily_summary_hour": 9},
            }
        ),
    )
    await make_user(
        email="hour8@example.com",
        external_notifications=json.dumps(
            {
                "telegram_bot_token": "tok8",
                "telegram_chat_id": "800",
                "events": {"daily_summary": True},
                "schedule": {"daily_summary_hour": 8},
            }
        ),
    )
    u_empty = await make_user(
        email="empty9@example.com",
        external_notifications=json.dumps(
            {
                "telegram_bot_token": "tokE",
                "telegram_chat_id": "999",
                "events": {"daily_summary": True},
                "schedule": {"daily_summary_hour": 9},
            }
        ),
    )

    async def build_msg(user):
        return "" if user.id == u_empty.id else f"hi {user.id}"

    sent = await dispatcher.dispatch_event_notifications(
        db_session, "daily_summary", message_builder=build_msg, target_hour=9
    )
    assert sent == 1
    assert len(sent_payloads) == 1
    assert sent_payloads[0]["json"]["chat_id"] == "900"
    assert f"hi {u_match.id}" in sent_payloads[0]["json"]["text"]
