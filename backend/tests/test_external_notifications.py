import pytest
from httpx import AsyncClient

pytestmark = pytest.mark.asyncio


async def test_get_external_notifications_default(client: AsyncClient, logged_in_user):
    resp = await client.get("/api/v1/profile/external-notifications")
    if resp.status_code != 200:
        print("RESP 422 DETAIL:", resp.json())
    assert resp.status_code == 200
    res_json = resp.json()
    assert res_json["result"] == "success"
    data = res_json["data"]
    assert data["line_token"] == ""
    assert data["telegram_bot_token"] == ""
    assert data["webhook_url"] == ""
    assert data["events"]["all_web_alerts"] is True
    assert data["events"]["oil_alert"] is True
    assert data["events"]["daily_summary"] is True


async def test_patch_external_notifications(client: AsyncClient, logged_in_user):
    payload = {
        "line_token": "line-token-123",
        "line_webhook_url": "https://api.line.me/test",
        "telegram_bot_token": "123:ABC",
        "telegram_chat_id": "999",
        "webhook_url": "https://example.com/webhook",
        "events": {
            "all_web_alerts": False,
            "oil_alert": False,
            "market_alert": True,
            "daily_summary": True,
        },
    }
    resp = await client.patch("/api/v1/profile/external-notifications", json=payload)
    if resp.status_code != 200:
        print("RESP 422 DETAIL:", resp.json())
    assert resp.status_code == 200
    res_json = resp.json()
    assert res_json["result"] == "success"
    updated = res_json["data"]
    assert updated["line_token"] == "line-token-123"
    assert updated["telegram_bot_token"] == "123:ABC"
    assert updated["events"]["all_web_alerts"] is False
    assert updated["events"]["oil_alert"] is False
    assert updated["events"]["market_alert"] is True

    # Check persistence via GET
    get_resp = await client.get("/api/v1/profile/external-notifications")
    assert get_resp.status_code == 200
    get_data = get_resp.json()["data"]
    assert get_data["line_token"] == "line-token-123"
    assert get_data["telegram_chat_id"] == "999"
    assert get_data["events"]["all_web_alerts"] is False
    assert get_data["events"]["oil_alert"] is False


async def test_notification_test_endpoint_unconfigured(client: AsyncClient, logged_in_user):
    # Test line when no token is configured -> raises 400
    resp = await client.post(
        "/api/v1/profile/external-notifications/test",
        json={"channel": "line"},
    )
    assert resp.status_code == 400
    detail = resp.json()["detail"]
    assert "ไม่ได้ระบุ" in detail or "Token" in detail


async def test_dispatch_external_notification_requires_admin(client: AsyncClient, logged_in_user):
    payload = {
        "event_type": "daily_summary",
        "message": "☀️ ทดสอบส่งข้อความสรุปประจำวันจากระบบ Dispatcher",
    }
    resp = await client.post("/api/v1/profile/external-notifications/dispatch", json=payload)
    assert resp.status_code == 403


async def test_dispatch_external_notification_endpoint(client: AsyncClient, logged_in_admin_user):
    payload = {
        "event_type": "daily_summary",
        "message": "☀️ ทดสอบส่งข้อความสรุปประจำวันจากระบบ Dispatcher",
    }
    resp = await client.post("/api/v1/profile/external-notifications/dispatch", json=payload)
    if resp.status_code != 200:
        print("RESP 422 DETAIL:", resp.json())
    assert resp.status_code == 200
    data = resp.json()
    assert data["result"] == "success"
    assert "sent_count" in data


async def test_webhook_test_rejects_private_targets(client: AsyncClient, logged_in_user):
    resp = await client.post(
        "/api/v1/profile/external-notifications/test",
        json={"channel": "webhook", "webhook_url": "http://127.0.0.1:8000/internal"},
    )
    assert resp.status_code == 400
    assert "ภายใน" in resp.json()["message"]


async def test_line_token_url_rejects_loopback(client: AsyncClient, logged_in_user):
    resp = await client.post(
        "/api/v1/profile/external-notifications/test",
        json={"channel": "line", "line_token": "http://localhost:8000/hook"},
    )
    assert resp.status_code == 400
    assert "ภายใน" in resp.json()["message"]


async def test_web_push_subscription_flow(client: AsyncClient, logged_in_user):
    # 0. Fetch VAPID public key
    vapid_res = await client.get("/api/v1/profile/web-push/vapid-key")
    assert vapid_res.status_code == 200
    vapid_data = vapid_res.json()
    assert vapid_data["result"] == "success"
    assert len(vapid_data["public_key"]) == 87
    assert vapid_data["public_key"].startswith("B")

    # 1. Initial check
    get_res = await client.get("/api/v1/profile/web-push")
    assert get_res.status_code == 200
    assert get_res.json()["has_subscription"] is False

    # A simulated endpoint must be refused rather than stored as if it worked.
    fake_res = await client.post(
        "/api/v1/profile/web-push",
        json={"endpoint": "browser-native-notification", "keys": {"p256dh": "a", "auth": "b"}},
    )
    assert fake_res.status_code == 400

    # 2. Subscribe
    sub_payload = {
        "endpoint": "https://fcm.googleapis.com/fcm/send/test-sub-123",
        "keys": {"p256dh": "key123", "auth": "auth123"},
    }
    post_res = await client.post("/api/v1/profile/web-push", json=sub_payload)
    assert post_res.status_code == 200
    assert post_res.json()["result"] == "success"

    # 3. Verify subscribed
    verify_res = await client.get("/api/v1/profile/web-push")
    assert verify_res.status_code == 200
    assert verify_res.json()["has_subscription"] is True

    # 4. Test notification dispatch
    test_res = await client.post("/api/v1/profile/web-push/test")
    assert test_res.status_code == 200
    assert test_res.json()["result"] == "success"
    assert "sent_via_push_service" in test_res.json()
    assert "notification" in test_res.json()

    # 5. Unsubscribe
    del_res = await client.delete("/api/v1/profile/web-push")
    assert del_res.status_code == 200

    # 6. Verify unsubscribed
    final_res = await client.get("/api/v1/profile/web-push")
    assert final_res.status_code == 200
    assert final_res.json()["has_subscription"] is False


async def test_telegram_test_uses_saved_credentials(client: AsyncClient, logged_in_user, monkeypatch):
    """The card's Test button posts only `{channel}`; the endpoint must read the
    saved bot token and chat id instead of answering 400."""
    saved = await client.patch(
        "/api/v1/profile/external-notifications",
        json={"telegram_bot_token": "123:ABC", "telegram_chat_id": "999"},
    )
    assert saved.status_code == 200

    calls: dict = {}

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"ok": True}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, **kwargs):
            calls["url"] = url
            calls["json"] = kwargs.get("json")
            return FakeResponse()

    import httpx

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)

    resp = await client.post(
        "/api/v1/profile/external-notifications/test",
        json={"channel": "telegram"},
    )

    assert resp.status_code == 200, resp.text
    assert calls["url"] == "https://api.telegram.org/bot123:ABC/sendMessage"
    assert calls["json"]["chat_id"] == "999"


async def test_line_test_endpoint_supports_saved_line_webhook_url(client, logged_in_user, monkeypatch):
    """Testing LINE works when only line_webhook_url is saved."""
    saved = await client.patch(
        "/api/v1/profile/external-notifications",
        json={"line_webhook_url": "https://93.184.216.35/line-hook"},
    )
    assert saved.status_code == 200

    calls: dict = {}

    class FakeResponse:
        status_code = 200

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, **kwargs):
            calls["url"] = url
            calls["json"] = kwargs.get("json")
            return FakeResponse()

    import httpx

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)

    resp = await client.post(
        "/api/v1/profile/external-notifications/test",
        json={"channel": "line"},
    )
    assert resp.status_code == 200, resp.text
    assert calls["url"] == "https://93.184.216.35/line-hook"
    assert "ทดสอบการแจ้งเตือน" in calls["json"]["message"]
