import json
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from pywebpush import WebPushException

from app.models.user import User
from app.services.web_push_service import (
    get_vapid_public_key,
    get_vapid_private_key,
    send_web_push,
    send_web_push_to_user,
)


def test_get_vapid_public_key_format():
    key = get_vapid_public_key()
    assert isinstance(key, str)
    # URL-safe uncompressed P-256 base64 point is 87 characters long
    assert len(key) == 87
    # Starts with uncompressed point prefix byte 0x04, which is 'B' in base64
    assert key.startswith("B")


def test_get_vapid_private_key():
    key = get_vapid_private_key()
    assert key is not None


def test_vapid_private_key_is_sealed_at_rest():
    from app.services.web_push_service import _seal_private_key, _unseal_private_key

    pem = "-----BEGIN PRIVATE KEY-----\nMIIBfake\n-----END PRIVATE KEY-----\n"
    sealed = _seal_private_key(pem)
    assert sealed.startswith("enc:v1:")
    assert pem not in sealed
    assert _unseal_private_key(sealed) == pem
    # Legacy plaintext rows stay readable so a deploy does not rotate keys.
    assert _unseal_private_key(pem) == pem


def test_system_setting_repr_masks_secrets():
    from app.models.system_setting import SystemSetting

    rendered = repr(SystemSetting(key="vapid_private_key", value="super-secret-pem"))
    assert "super-secret-pem" not in rendered
    assert "***" in rendered


@pytest.mark.asyncio
async def test_send_web_push_skips_simulated_endpoint():
    sub = {"endpoint": "browser-native-notification", "keys": {"p256dh": "a", "auth": "b"}}
    res = await send_web_push(sub, {"title": "Test", "body": "Hello"})
    assert res is False


@pytest.mark.asyncio
async def test_send_web_push_success():
    sub = {
        "endpoint": "https://fcm.googleapis.com/fcm/send/fake-token",
        "keys": {"p256dh": "fake-p256dh", "auth": "fake-auth"},
    }
    with patch("app.services.web_push_service.webpush_async", new_callable=AsyncMock) as mock_push:
        mock_push.return_value = MagicMock(status_code=201)
        res = await send_web_push(sub, {"title": "Test", "body": "Hello"})
        assert res is True
        mock_push.assert_awaited_once()


@pytest.mark.asyncio
async def test_send_web_push_to_user_prunes_410_gone():
    user = User(
        id=999,
        username="pushtest",
        email="push@example.com",
        web_push_subscription=json.dumps({
            "endpoint": "https://updates.push.services.mozilla.com/wpush/v2/expired",
            "keys": {"p256dh": "d", "auth": "a"},
        }),
    )

    mock_db = MagicMock()
    mock_db.commit = AsyncMock()
    fake_response = MagicMock(status_code=410)
    exc = WebPushException("Subscription has expired", response=fake_response)

    with (
        patch("app.services.web_push_service.ensure_persistent_vapid_keys", new_callable=AsyncMock),
        patch("app.services.web_push_service.webpush_async", side_effect=exc),
    ):
        res = await send_web_push_to_user(mock_db, user, "Test", "Body")
        assert res is False
        # Verify expired subscription was cleared
        assert user.web_push_subscription is None
        mock_db.add.assert_called_with(user)
        mock_db.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_send_web_push_to_user_without_subscription():
    user = User(id=998, username="nosub", email="nosub@example.com", web_push_subscription=None)
    mock_db = MagicMock()
    mock_db.commit = AsyncMock()
    res = await send_web_push_to_user(mock_db, user, "Test", "Body")
    assert res is False


@pytest.mark.asyncio
async def test_send_web_push_to_user_prunes_403_vapid_mismatch():
    """A subscription built on another VAPID key is dead weight.

    The push service answers 403 (VapidPkHashMismatch) for it, and keeping the row
    made the UI report "พร้อมส่ง" while every morning briefing failed silently.
    """
    user = User(
        id=997,
        username="pushtest",
        email="push403@example.com",
        web_push_subscription=json.dumps({
            "endpoint": "https://fcm.googleapis.com/fcm/send/old-key",
            "keys": {"p256dh": "d", "auth": "a"},
        }),
    )

    mock_db = MagicMock()
    mock_db.commit = AsyncMock()
    fake_response = MagicMock(status_code=403)
    exc = WebPushException("VapidPkHashMismatch", response=fake_response)

    with (
        patch("app.services.web_push_service.ensure_persistent_vapid_keys", new_callable=AsyncMock),
        patch("app.services.web_push_service.webpush_async", side_effect=exc),
    ):
        assert await send_web_push_to_user(mock_db, user, "Test", "Body") is False

    assert user.web_push_subscription is None
    mock_db.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_send_web_push_to_user_uses_real_icon_and_respects_commit_false():
    user = User(
        id=996,
        username="pushtest2",
        email="push2@example.com",
        web_push_subscription=json.dumps({
            "endpoint": "https://fcm.googleapis.com/fcm/send/old-key-2",
            "keys": {"p256dh": "d", "auth": "a"},
        }),
    )

    mock_db = MagicMock()
    mock_db.commit = AsyncMock()
    fake_response = MagicMock(status_code=410)
    exc = WebPushException("Gone", response=fake_response)

    with (
        patch("app.services.web_push_service.ensure_persistent_vapid_keys", new_callable=AsyncMock),
        patch("app.services.web_push_service.webpush_async", side_effect=exc),
    ):
        assert await send_web_push_to_user(mock_db, user, "Test", "Body", commit=False) is False

    assert user.web_push_subscription is None
    mock_db.commit.assert_not_awaited()

    import inspect
    sig = inspect.signature(send_web_push_to_user)
    assert sig.parameters["icon"].default == "/icon-192.png"
