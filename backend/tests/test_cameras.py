"""Tests for per-account RTSP cameras, SSRF guards, probe, and isolation."""

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import settings
from app.core.url_safety import UnsafeURLError, ensure_public_rtsp_url
from app.main import app
from app.services.cctv_service import RtspProbeResult, build_rtsp_url, mask_rtsp_host
from tests.conftest import TEST_USER_EMAIL, TEST_USER_PASSWORD, _login, seed_account


def test_build_rtsp_url_encodes_special_chars() -> None:
    url = build_rtsp_url(
        host="tthanyapong.trueddns.com",
        port=49110,
        username="ART@IOT31",
        password="p@ss:1/2",
        path="stream2",
    )
    assert url == "rtsp://ART%40IOT31:p%40ss%3A1%2F2@tthanyapong.trueddns.com:49110/stream2"
    assert mask_rtsp_host(url) == "tthanyapong.trueddns.com:49110/stream2"


@pytest.mark.asyncio
async def test_ensure_public_rtsp_url_blocks_private_and_local() -> None:
    for bad in (
        "rtsp://127.0.0.1:554/stream2",
        "rtsp://localhost:554/stream2",
        "rtsp://192.168.1.43:554/stream2",
        "rtsp://169.254.169.254:554/latest",
        "http://58.9.110.55:80/stream",
    ):
        with pytest.raises(UnsafeURLError):
            await ensure_public_rtsp_url(bad)

    ok = await ensure_public_rtsp_url("rtsp://user:pass@58.9.110.55:49110/stream2")
    assert ok.startswith("rtsp://")


@pytest.mark.asyncio
async def test_camera_crud_and_user_isolation(client, db_session, monkeypatch) -> None:
    user_a = await seed_account(db_session, email=TEST_USER_EMAIL)
    user_b = await seed_account(db_session, email="other@example.com")

    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "https://cctv.example.com")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "top-secret-control")

    async def fake_probe(rtsp_url: str, timeout: float = 8.0) -> RtspProbeResult:
        return RtspProbeResult(
            reachable=True,
            authenticated=True,
            codec="H264",
            resolution="1280x720",
        )

    synced: list[str] = []
    deleted: list[str] = []

    async def fake_sync(stream_key: str, rtsp_url: str) -> bool:
        synced.append(stream_key)
        return True

    async def fake_delete(stream_key: str) -> None:
        deleted.append(stream_key)

    monkeypatch.setattr("app.api.v1.endpoints.cameras.probe_rtsp_stream", fake_probe)
    monkeypatch.setattr("app.api.v1.endpoints.cameras.sync_mediamtx_path", fake_sync)
    monkeypatch.setattr("app.api.v1.endpoints.cameras.delete_mediamtx_path", fake_delete)

    await _login(client, user_a.email, TEST_USER_PASSWORD)

    # User A creates a camera using structured fields
    create_res = await client.post(
        "/api/v1/cameras",
        json={
            "name": "หน้าร้าน",
            "location": "ประตูหน้า",
            "preset": "tapo",
            "host": "58.9.110.55",
            "port": 49110,
            "username": "ART@IOT31",
            "password": "secret@password",
            "path": "/stream2",
            "fps": 25,
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()["data"]["camera"]
    cam_id = created["id"]
    stream_key = created["stream_key"]
    assert created["hls_url"] == f"https://cctv.example.com/{stream_key}/index.m3u8"
    assert created["masked_host"] == "58.9.110.55:49110/stream2"
    assert "secret" not in str(created)
    assert synced == [stream_key]

    # User A sees it
    list_a = await client.get("/api/v1/cameras")
    assert len(list_a.json()["data"]["cameras"]) == 1

    # User B (separate client session) sees empty list and cannot activate/delete User A's camera
    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://testserver.local") as client_b:
        await _login(client_b, user_b.email, TEST_USER_PASSWORD)
        list_b = await client_b.get("/api/v1/cameras")
        assert list_b.json()["data"]["cameras"] == []
        assert (await client_b.post(f"/api/v1/cameras/{cam_id}/activate")).status_code == 404
        assert (await client_b.delete(f"/api/v1/cameras/{cam_id}")).status_code == 404

    # User A can activate and delete
    act_res = await client.post(f"/api/v1/cameras/{cam_id}/activate")
    assert act_res.status_code == 200
    assert act_res.json()["data"]["camera"]["mediamtx_ready"] is True

    del_res = await client.delete(f"/api/v1/cameras/{cam_id}")
    assert del_res.status_code == 200
    assert deleted == [stream_key]


@pytest.mark.asyncio
async def test_probe_reports_h265_warning(client, db_session, monkeypatch) -> None:
    user = await seed_account(db_session)
    await _login(client, user.email, TEST_USER_PASSWORD)

    async def fake_probe(rtsp_url: str, timeout: float = 8.0) -> RtspProbeResult:
        return RtspProbeResult(
            reachable=True,
            authenticated=True,
            codec="H265",
            warning="กล้องส่งภาพเป็น H.265 ซึ่งเบราว์เซอร์ส่วนใหญ่เล่นไม่ได้",
        )

    monkeypatch.setattr("app.api.v1.endpoints.cameras.probe_rtsp_stream", fake_probe)

    res = await client.post(
        "/api/v1/cameras/probe",
        json={
            "host": "58.9.110.55",
            "port": 49110,
            "username": "ART@IOT31",
            "password": "pw",
            "path": "/stream1",
        },
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["codec"] == "H265"
    assert "H.265" in data["warning"]


@pytest.mark.asyncio
async def test_share_camera_copies_connection_to_recipient(client, db_session, monkeypatch) -> None:
    owner = await seed_account(db_session, email=TEST_USER_EMAIL)
    friend = await seed_account(db_session, email="friend@example.com")

    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "https://cctv.example.com")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "top-secret-control")

    async def fake_probe(rtsp_url: str, timeout: float = 8.0) -> RtspProbeResult:
        return RtspProbeResult(reachable=True, authenticated=True, codec="H264")

    synced: list[str] = []

    async def fake_sync(stream_key: str, rtsp_url: str) -> bool:
        synced.append(stream_key)
        return True

    monkeypatch.setattr("app.api.v1.endpoints.cameras.probe_rtsp_stream", fake_probe)
    monkeypatch.setattr("app.api.v1.endpoints.cameras.sync_mediamtx_path", fake_sync)

    await _login(client, owner.email, TEST_USER_PASSWORD)
    create_res = await client.post(
        "/api/v1/cameras",
        json={
            "name": "หน้าร้าน",
            "location": "ประตูหน้า",
            "preset": "tapo",
            "host": "58.9.110.55",
            "port": 49110,
            "username": "ART@IOT31",
            "password": "secret@password",
            "path": "/stream2",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()["data"]["camera"]

    unknown = await client.post(
        f"/api/v1/cameras/{created['id']}/share",
        json={"email": "nobody@example.com"},
    )
    assert unknown.status_code == 404

    itself = await client.post(
        f"/api/v1/cameras/{created['id']}/share",
        json={"email": owner.email.upper()},
    )
    assert itself.status_code == 400

    shared = await client.post(
        f"/api/v1/cameras/{created['id']}/share",
        json={"email": " Friend@Example.com "},
    )
    assert shared.status_code == 200, shared.text
    assert shared.json()["data"]["email"] == friend.email
    assert "secret" not in shared.text
    assert len(synced) == 2

    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://testserver.local") as client_b:
        await _login(client_b, friend.email, TEST_USER_PASSWORD)
        listed = (await client_b.get("/api/v1/cameras")).json()["data"]["cameras"]
        assert len(listed) == 1
        assert listed[0]["name"] == "หน้าร้าน"
        assert listed[0]["id"] != created["id"]
        assert listed[0]["stream_key"] != created["stream_key"]
        # The copied row holds a decryptable connection of its own.
        assert (await client_b.post(f"/api/v1/cameras/{listed[0]['id']}/activate")).status_code == 200

    # The owner keeps the original.
    owner_list = (await client.get("/api/v1/cameras")).json()["data"]["cameras"]
    assert [cam["id"] for cam in owner_list] == [created["id"]]


@pytest.mark.asyncio
async def test_share_targets_lists_accounts_without_exposing_email(client, db_session) -> None:
    owner = await seed_account(db_session, email=TEST_USER_EMAIL)
    friend = await seed_account(
        db_session, email="friend@example.com", name="เพื่อนสนิท", username="frienduser"
    )
    await seed_account(db_session, email="gone@example.com", is_active=False)

    await _login(client, owner.email, TEST_USER_PASSWORD)

    res = await client.get("/api/v1/cameras/share-targets")
    assert res.status_code == 200
    users = res.json()["data"]["users"]
    ids = [user["id"] for user in users]

    assert friend.id in ids
    assert owner.id not in ids  # never offer yourself
    listed = next(user for user in users if user["id"] == friend.id)
    assert listed == {"id": friend.id, "username": "frienduser", "name": "เพื่อนสนิท"}
    assert "friend@example.com" not in res.text

    filtered = await client.get("/api/v1/cameras/share-targets?q=frienduser")
    assert [user["id"] for user in filtered.json()["data"]["users"]] == [friend.id]

    missing = await client.get("/api/v1/cameras/share-targets?q=nobody-here")
    assert missing.json()["data"]["users"] == []


@pytest.mark.asyncio
async def test_share_uses_user_id_so_a_username_only_account_can_receive(
    client, db_session, monkeypatch
) -> None:
    owner = await seed_account(db_session, email=TEST_USER_EMAIL)
    # Registered without an email: username is the only identifier.
    friend = await seed_account(
        db_session, email="", name="เพื่อนยูสเซอร์", username="onlyusername"
    )

    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "https://cctv.example.com")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "top-secret-control")

    async def fake_probe(rtsp_url: str, timeout: float = 8.0) -> RtspProbeResult:
        return RtspProbeResult(reachable=True, authenticated=True, codec="H264")

    async def fake_sync(stream_key: str, rtsp_url: str) -> bool:
        return True

    monkeypatch.setattr("app.api.v1.endpoints.cameras.probe_rtsp_stream", fake_probe)
    monkeypatch.setattr("app.api.v1.endpoints.cameras.sync_mediamtx_path", fake_sync)

    await _login(client, owner.email, TEST_USER_PASSWORD)
    created = (
        await client.post(
            "/api/v1/cameras",
            json={
                "name": "หน้าบ้าน",
                "preset": "custom",
                "rtsp_url": "rtsp://58.9.110.55:49110/stream2",
            },
        )
    ).json()["data"]["camera"]

    shared = await client.post(
        f"/api/v1/cameras/{created['id']}/share",
        json={"user_id": friend.id},
    )
    assert shared.status_code == 200, shared.text
    assert shared.json()["data"]["username"] == "onlyusername"
    assert "เพื่อนยูสเซอร์" in shared.json()["message"]

    # Read the recipient's row back through the database: one client cannot be
    # signed in as two accounts at once.
    from sqlalchemy import select

    from app.models.user_camera import UserCamera

    rows = (
        await db_session.execute(select(UserCamera).where(UserCamera.user_id == friend.id))
    ).scalars().all()
    assert [row.name for row in rows] == ["หน้าบ้าน"]
