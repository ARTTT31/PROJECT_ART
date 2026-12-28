"""Unit tests for the external notification dispatcher.

The dispatcher is what turns a stored per-account channel config into outbound
LINE / Telegram / webhook requests. It had no direct tests: the approval-email
suite covers a different path, so every branch here (channel selection, SSRF
refusal, transport errors, per-event opt-out) was unverified.
"""

import json
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from app.core.url_safety import UnsafeURLError
from app.services import notification_dispatcher as dispatcher


class FakeResponse:
    def __init__(self, status_code: int) -> None:
        self.status_code = status_code


class RecordingClient:
    """Minimal httpx.AsyncClient stand-in that records every POST."""

    def __init__(self, status_code: int = 200, raise_exc: Exception | None = None) -> None:
        self.status_code = status_code
        self.raise_exc = raise_exc
        self.calls: list[dict] = []

    async def post(self, url, **kwargs):
        self.calls.append({"url": url, **kwargs})
        if self.raise_exc is not None:
            raise self.raise_exc
        return FakeResponse(self.status_code)


def public_url_passthrough(monkeypatch):
    """Replace the DNS-resolving SSRF check with an identity function."""

    async def _allow(url: str) -> str:
        return url

    monkeypatch.setattr(dispatcher, "ensure_public_http_url", _allow)


async def test_line_webhook_posts_the_message_as_json(monkeypatch):
    public_url_passthrough(monkeypatch)
    client = RecordingClient(status_code=200)

    sent = await dispatcher.send_to_channel(
        client, "line", {"line_webhook_url": "https://hook.example/line"}, "hello"
    )

    assert sent is True
    assert client.calls[0]["url"] == "https://hook.example/line"
    assert client.calls[0]["json"] == {"message": "hello"}


async def test_line_token_uses_the_notify_api(monkeypatch):
    client = RecordingClient(status_code=204)

    sent = await dispatcher.send_to_channel(client, "line", {"line_token": "tok-123"}, "hi")

    assert sent is True
    call = client.calls[0]
    assert call["url"] == "https://notify-api.line.me/api/notify"
    assert call["headers"] == {"Authorization": "Bearer tok-123"}
    assert call["data"] == {"message": "hi"}


async def test_a_refused_target_is_never_contacted(monkeypatch):
    async def _refuse(url: str) -> str:
        raise UnsafeURLError("resolves to a private address")

    monkeypatch.setattr(dispatcher, "ensure_public_http_url", _refuse)
    client = RecordingClient()

    sent = await dispatcher.send_to_channel(
        client, "webhook", {"webhook_url": "https://internal.example/hook"}, "hi"
    )

    assert sent is False
    assert client.calls == []


async def test_telegram_requires_both_token_and_chat_id():
    client = RecordingClient()
    assert await dispatcher.send_to_channel(client, "telegram", {"telegram_bot_token": "t"}, "x") is False

    sent = await dispatcher.send_to_channel(
        client,
        "telegram",
        {"telegram_bot_token": "t", "telegram_chat_id": "42"},
        "x",
    )

    assert sent is True
    assert client.calls[0]["url"] == "https://api.telegram.org/bott/sendMessage"
    payload = client.calls[0]["json"]
    assert payload["chat_id"] == "42"
    # Telegram is sent HTML so the headline and section headers survive the trip.
    assert payload["parse_mode"] == "HTML"
    assert payload["text"].startswith("<b>x</b>")
    assert payload["link_preview_options"] == {"is_disabled": True}


async def test_telegram_layout_bolds_sections_and_stamps_the_time():
    message = "\n".join(
        [
            "📌 สรุปภารกิจและรายงานประจำวัน (03/12/2026)",
            "📌 นัดหมาย/เตือนความจำวันนี้ (2 รายการ):",
            "• [ธุระ] ส่งรายงาน",
            "• ราคา < งบ",
        ]
    )

    html = dispatcher.format_telegram_html(
        message, now=datetime(2026, 12, 3, 17, 5, tzinfo=ZoneInfo("Asia/Bangkok"))
    )

    assert html.startswith("<b>📌 สรุปภารกิจและรายงานประจำวัน (03/12/2026)</b>")
    assert "\n\n<b>📌 นัดหมาย/เตือนความจำวันนี้ (2 รายการ):</b>" in html
    assert "• [ธุระ] ส่งรายงาน" in html
    # User copy is escaped, or Telegram answers 400 and the alert is lost.
    assert "ราคา &lt; งบ" in html
    assert "<i>Workspace · 03/12/2026 17:05 น.</i>" in html


async def test_telegram_button_opens_the_frontend_route(monkeypatch):
    monkeypatch.setattr(dispatcher.settings, "FRONTEND_URL", "https://app.example/")
    client = RecordingClient(status_code=200)

    await dispatcher.send_to_channel(
        client,
        "telegram",
        {"telegram_bot_token": "t", "telegram_chat_id": "42"},
        "หัวข้อ",
        "/dashboard?action=oil-prices",
    )

    markup = client.calls[0]["json"]["reply_markup"]
    assert markup["inline_keyboard"][0][0]["url"] == (
        "https://app.example/dashboard?action=oil-prices"
    )


async def test_telegram_resends_as_plain_text_when_html_is_rejected(monkeypatch):
    class RejectingClient(RecordingClient):
        async def post(self, url, **kwargs):
            self.calls.append({"url": url, **kwargs})
            # 400 = the Bot API refused the markup; the retry must succeed.
            return FakeResponse(400 if "parse_mode" in kwargs["json"] else 200)

    client = RejectingClient()
    sent = await dispatcher.send_to_channel(
        client,
        "telegram",
        {"telegram_bot_token": "t", "telegram_chat_id": "42"},
        "หัวข้อ",
    )

    assert sent is True
    assert len(client.calls) == 2
    assert "parse_mode" not in client.calls[1]["json"]
    assert client.calls[1]["json"]["text"] == "หัวข้อ"


async def test_webhook_carries_every_payload_key_the_receivers_expect(monkeypatch):
    public_url_passthrough(monkeypatch)
    client = RecordingClient(status_code=200)

    sent = await dispatcher.send_to_channel(
        client, "webhook", {"webhook_url": "https://hook.example/x"}, "msg"
    )

    assert sent is True
    body = client.calls[0]["json"]
    assert body == {
        "content": "msg",
        "text": "msg",
        "message": "msg",
        "source": "Workspace",
    }


@pytest.mark.parametrize("status_code", [400, 401, 500])
async def test_a_non_success_status_is_reported_as_not_sent(monkeypatch, status_code):
    public_url_passthrough(monkeypatch)
    client = RecordingClient(status_code=status_code)

    assert await dispatcher.send_to_channel(
        client, "webhook", {"webhook_url": "https://hook.example/x"}, "msg"
    ) is False


async def test_a_transport_error_is_swallowed(monkeypatch):
    public_url_passthrough(monkeypatch)
    client = RecordingClient(raise_exc=RuntimeError("connection reset"))

    assert await dispatcher.send_to_channel(
        client, "webhook", {"webhook_url": "https://hook.example/x"}, "msg"
    ) is False


async def test_an_unconfigured_or_unknown_channel_sends_nothing():
    client = RecordingClient()

    assert await dispatcher.send_to_channel(client, "line", {}, "msg") is False
    assert await dispatcher.send_to_channel(client, "carrier-pigeon", {"x": 1}, "msg") is False
    assert client.calls == []


async def test_a_user_who_opted_out_of_the_event_sends_nothing(monkeypatch):
    public_url_passthrough(monkeypatch)
    client = RecordingClient()
    config = {"webhook_url": "https://hook.example/x", "events": {"oil_alert": False}}

    sent = await dispatcher._dispatch_to_user(client, config, "oil_alert", "msg")

    assert sent == 0
    assert client.calls == []


async def test_every_configured_channel_counts_once(monkeypatch):
    public_url_passthrough(monkeypatch)
    client = RecordingClient(status_code=200)
    config = {
        "line_token": "tok",
        "telegram_bot_token": "t",
        "telegram_chat_id": "1",
        "webhook_url": "https://hook.example/x",
    }

    sent = await dispatcher._dispatch_to_user(client, config, "daily_digest", "msg")

    assert sent == 3
    assert len(client.calls) == 3


async def test_dispatch_event_notifications_skips_broken_configs_and_counts_sends(
    monkeypatch, make_user, db_session
):
    public_url_passthrough(monkeypatch)
    client = RecordingClient(status_code=200)

    await make_user(
        email="subscribed@example.com",
        external_notifications=json.dumps({"webhook_url": "https://hook.example/a"}),
    )
    await make_user(email="broken@example.com", external_notifications="{not json")
    await make_user(email="silent@example.com", external_notifications=None)

    class _ClientFactory:
        def __init__(self, *args, **kwargs):
            self.kwargs = kwargs

        async def __aenter__(self):
            return client

        async def __aexit__(self, *exc_info):
            return False

    monkeypatch.setattr(dispatcher.httpx, "AsyncClient", _ClientFactory)

    sent = await dispatcher.dispatch_event_notifications(db_session, "daily_digest", "msg")

    assert sent == 1
    assert len(client.calls) == 1
    # Redirects stay off so an allowed host cannot bounce the request inward.
    assert client.calls[0]["url"] == "https://hook.example/a"


async def test_dispatch_event_notifications_with_no_subscribers_returns_zero(
    monkeypatch, db_session
):
    class _ClientFactory:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return RecordingClient()

        async def __aexit__(self, *exc_info):
            return False

    monkeypatch.setattr(dispatcher.httpx, "AsyncClient", _ClientFactory)

    assert await dispatcher.dispatch_event_notifications(db_session, "daily_digest", "msg") == 0


class _NoNetworkClientFactory:
    """dispatch_event_notifications always opens a client; these users have no webhook."""

    def __init__(self, *args, **kwargs):
        self.client = RecordingClient()

    async def __aenter__(self):
        return self.client

    async def __aexit__(self, *exc_info):
        return False


async def test_event_dispatch_pushes_and_archives_without_external_channels(
    monkeypatch, make_user, db_session
):
    """A phone-only account (Web Push, no Telegram/webhook) still gets the digest."""
    from sqlalchemy import select

    from app.models.notification_log import NotificationLog

    monkeypatch.setattr(dispatcher.httpx, "AsyncClient", _NoNetworkClientFactory)

    pushed: list[dict] = []

    async def fake_push(db, user, title, body, url="/dashboard", *, commit=True):
        pushed.append({"user_id": user.id, "title": title, "body": body, "url": url, "commit": commit})
        return True

    monkeypatch.setattr(dispatcher, "send_web_push_to_user", fake_push)

    user = await make_user(email="phone-only@example.com", external_notifications=None)

    sent = await dispatcher.dispatch_event_notifications(db_session, "daily_summary", "สรุปวันนี้")

    assert sent == 0  # no external channel was configured
    assert pushed == [
        {
            "user_id": user.id,
            "title": "สรุปภาพรวมประจำวัน",
            "body": "สรุปวันนี้",
            "url": "/dashboard",
            "commit": False,
        }
    ]

    rows = (
        await db_session.execute(
            select(NotificationLog).where(NotificationLog.user_id == user.id)
        )
    ).scalars().all()
    assert len(rows) == 1
    assert rows[0].type == "system"
    assert rows[0].client_id.startswith("event-daily_summary-")
    assert rows[0].title == "สรุปภาพรวมประจำวัน"


async def test_event_dispatch_skips_a_topic_the_user_turned_off(
    monkeypatch, make_user, db_session
):
    from sqlalchemy import select

    from app.models.notification_log import NotificationLog

    monkeypatch.setattr(dispatcher.httpx, "AsyncClient", _NoNetworkClientFactory)

    pushed: list[str] = []

    async def fake_push(db, user, title, body, url="/dashboard", *, commit=True):
        pushed.append(title)
        return True

    monkeypatch.setattr(dispatcher, "send_web_push_to_user", fake_push)

    user = await make_user(
        email="opted-out@example.com",
        external_notifications=json.dumps({"events": {"daily_summary": False}}),
    )

    sent = await dispatcher.dispatch_event_notifications(db_session, "daily_summary", "สรุปวันนี้")

    assert sent == 0
    assert pushed == []
    rows = (
        await db_session.execute(
            select(NotificationLog).where(NotificationLog.user_id == user.id)
        )
    ).scalars().all()
    assert rows == []
