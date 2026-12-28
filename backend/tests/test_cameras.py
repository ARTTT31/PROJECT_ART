"""Tests for per-account RTSP cameras, SSRF guards, probe, and isolation."""

import pytest
from httpx import ASGITransport, AsyncClient

from sqlalchemy import select

from app.core.config import settings
from app.core.secret_box import decrypt_secret, encrypt_secret
from app.core.url_safety import UnsafeURLError, ensure_public_rtsp_url
from app.main import app
from app.models.notification_log import NotificationLog
from app.models.user_camera import UserCamera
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
async def test_share_waits_for_acceptance_then_becomes_a_view_only_camera(
    client, db_session, monkeypatch
) -> None:
    owner = await seed_account(db_session, email=TEST_USER_EMAIL)
    friend = await seed_account(db_session, email="friend@example.com")
    await seed_account(db_session, email="third@example.com")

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
    assert shared.json()["data"]["share_id"]
    # The sender picked a username; the recipient's email is never echoed back.
    assert friend.email not in shared.text
    assert "secret" not in shared.text
    # Only the owner's camera is provisioned until the recipient accepts.
    assert len(synced) == 1

    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://testserver.local") as client_b:
        await _login(client_b, friend.email, TEST_USER_PASSWORD)
        # Nothing is on the wall before the recipient says yes.
        assert (await client_b.get("/api/v1/cameras")).json()["data"]["cameras"] == []
        invites = (await client_b.get("/api/v1/cameras/shares")).json()["data"]["shares"]
        assert [invite["name"] for invite in invites] == ["หน้าร้าน"]
        assert invites[0]["shared_by"] == "Test User"
        share_id = invites[0]["id"]
        # A pending row cannot be activated like a camera.
        assert (await client_b.post(f"/api/v1/cameras/{share_id}/activate")).status_code == 404

        accepted = await client_b.post(f"/api/v1/cameras/shares/{share_id}/accept")
        assert accepted.status_code == 200, accepted.text
        camera = accepted.json()["data"]["camera"]
        assert camera["shared_by"] == "Test User"
        assert camera["id"] != created["id"]
        assert camera["stream_key"] != created["stream_key"]
        assert len(synced) == 2

        # The offer leaves an in-app notification and an audit trail.
        notice = (
            await db_session.execute(
                select(NotificationLog).where(NotificationLog.user_id == friend.id)
            )
        ).scalars().all()
        assert [row.title for row in notice] == ["มีคำขอแชร์กล้อง"]

        listed = (await client_b.get("/api/v1/cameras")).json()["data"]["cameras"]
        assert [cam["name"] for cam in listed] == ["หน้าร้าน"]
        assert (await client_b.get("/api/v1/cameras/shares")).json()["data"]["shares"] == []
        # The copy holds a decryptable connection of its own.
        assert (await client_b.post(f"/api/v1/cameras/{camera['id']}/activate")).status_code == 200
        # A camera received from someone else cannot be passed on.
        again = await client_b.post(
            f"/api/v1/cameras/{camera['id']}/share", json={"email": "third@example.com"}
        )
        assert again.status_code == 400

    # The owner keeps the original.
    owner_list = (await client.get("/api/v1/cameras")).json()["data"]["cameras"]
    assert [cam["id"] for cam in owner_list] == [created["id"]]

    # Declining removes the offer without leaving a camera behind.
    second = await client.post(
        f"/api/v1/cameras/{created['id']}/share", json={"email": "third@example.com"}
    )
    assert second.status_code == 200, second.text
    second_id = second.json()["data"]["share_id"]
    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://testserver.local") as client_c:
        await _login(client_c, "third@example.com", TEST_USER_PASSWORD)
        assert (await client_c.delete(f"/api/v1/cameras/shares/{second_id}")).status_code == 200
        assert (await client_c.get("/api/v1/cameras/shares")).json()["data"]["shares"] == []
        assert (await client_c.get("/api/v1/cameras")).json()["data"]["cameras"] == []


@pytest.mark.asyncio
async def test_share_targets_lists_accounts_without_exposing_email(client, db_session) -> None:
    owner = await seed_account(db_session, email=TEST_USER_EMAIL)
    friend = await seed_account(
        db_session, email="friend@example.com", name="เพื่อนสนิท", username="frienduser"
    )
    await seed_account(db_session, email="gone@example.com", is_active=False)
    # Browsing the directory now requires a camera of your own.
    db_session.add(
        UserCamera(
            user_id=owner.id,
            stream_key="cam_seed",
            name="seed",
            rtsp_url_encrypted=encrypt_secret("rtsp://203.0.113.10:554/stream2"),
            masked_host="203.0.113.10:554/stream2",
            status="active",
        )
    )
    await db_session.commit()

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

    # Email is no longer a search key: it must not confirm an account exists.
    by_email = await client.get("/api/v1/cameras/share-targets?q=friend@example.com")
    assert by_email.json()["data"]["users"] == []
    # One letter would let a caller walk the whole directory.
    assert (await client.get("/api/v1/cameras/share-targets?q=f")).json()["data"]["users"] == []


@pytest.mark.asyncio
async def test_share_targets_require_owning_a_camera(client, db_session) -> None:
    await seed_account(db_session, email=TEST_USER_EMAIL)
    await seed_account(db_session, email="friend@example.com")
    await _login(client, TEST_USER_EMAIL, TEST_USER_PASSWORD)

    res = await client.get("/api/v1/cameras/share-targets")
    assert res.status_code == 403
    assert "กล้อง" in res.json()["detail"]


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
    assert [(row.name, row.status, row.shared_by_name) for row in rows] == [
        ("หน้าบ้าน", "pending", "Test User")
    ]


@pytest.mark.asyncio
async def test_share_camera_notifies_recipient_via_ws_and_marks_read_on_decision(
    client, db_session, monkeypatch
) -> None:
    import json

    from app.api.v1.endpoints.websockets import ConnectionManager

    owner = await seed_account(db_session, email=TEST_USER_EMAIL)
    friend = await seed_account(
        db_session, email="friend2@example.com", name="เพื่อนสอง", username="friendtwo"
    )

    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "https://cctv.example.com")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "top-secret-control")

    async def fake_probe(rtsp_url: str, timeout: float = 8.0) -> RtspProbeResult:
        return RtspProbeResult(reachable=True, authenticated=True, codec="H264")

    async def fake_sync(stream_key: str, rtsp_url: str) -> bool:
        return True

    published: list[dict] = []
    pushed: list[tuple[int, str, str]] = []

    async def fake_publish(message: dict) -> None:
        published.append(message)

    async def fake_web_push(db, user, title: str, body: str, url: str = "/dashboard") -> bool:
        pushed.append((user.id, title, url))
        return True

    monkeypatch.setattr("app.api.v1.endpoints.cameras.probe_rtsp_stream", fake_probe)
    monkeypatch.setattr("app.api.v1.endpoints.cameras.sync_mediamtx_path", fake_sync)
    monkeypatch.setattr("app.api.v1.endpoints.cameras.broadcast_bus.publish", fake_publish)
    monkeypatch.setattr("app.api.v1.endpoints.cameras.send_web_push_to_user", fake_web_push)

    await _login(client, owner.email, TEST_USER_PASSWORD)
    created = (
        await client.post(
            "/api/v1/cameras",
            json={
                "name": "Main Road",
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
    share_id = shared.json()["data"]["share_id"]

    # Targeted WS publish + Web Push both target the recipient only.
    assert len(published) == 1
    assert published[0]["target_user_id"] == friend.id
    assert published[0]["id"] == f"camera-share-{share_id}"
    assert published[0]["title"] == "มีคำขอแชร์กล้อง"
    assert pushed == [(friend.id, "มีคำขอแชร์กล้อง", "/camera")]

    # ConnectionManager routes target_user_id exclusively to that user's sockets.
    mgr = ConnectionManager()
    sent_recipient: list[str] = []
    sent_other: list[str] = []

    class _FakeSocket:
        def __init__(self, sink: list[str]) -> None:
            self._sink = sink

        async def send_text(self, text: str) -> None:
            self._sink.append(text)

    ws_rec = _FakeSocket(sent_recipient)
    ws_oth = _FakeSocket(sent_other)
    mgr.active_connections = [ws_rec, ws_oth]
    mgr._owner = {ws_rec: friend.id, ws_oth: owner.id}
    await mgr.broadcast(published[0])
    assert len(sent_recipient) == 1
    assert "target_user_id" not in json.loads(sent_recipient[0])
    assert sent_other == []


@pytest.mark.asyncio
async def test_share_camera_rejects_duplicate_active_share_and_escapes_like(
    client, db_session, monkeypatch
) -> None:
    owner = await seed_account(db_session, email=TEST_USER_EMAIL)
    friend = await seed_account(
        db_session, email="active-friend@example.com", name="Alpha User", username="alpha_user"
    )
    await seed_account(
        db_session, email="other-friend@example.com", name="AlphaXUser", username="alphaxuser"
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
                "name": "Gate",
                "preset": "custom",
                "rtsp_url": "rtsp://58.9.110.55:49110/stream2",
            },
        )
    ).json()["data"]["camera"]

    # Underscore must match literally (alpha_user, not alphaxuser).
    targets = await client.get("/api/v1/cameras/share-targets?q=alpha_")
    assert targets.status_code == 200, targets.text
    assert [u["username"] for u in targets.json()["data"]["users"]] == ["alpha_user"]

    shared = await client.post(
        f"/api/v1/cameras/{created['id']}/share",
        json={"user_id": friend.id},
    )
    assert shared.status_code == 200, shared.text
    share_id = shared.json()["data"]["share_id"]

    await _login(client, friend.email, TEST_USER_PASSWORD)
    accepted = await client.post(f"/api/v1/cameras/shares/{share_id}/accept")
    assert accepted.status_code == 200, accepted.text

    await _login(client, owner.email, TEST_USER_PASSWORD)
    dup = await client.post(
        f"/api/v1/cameras/{created['id']}/share",
        json={"user_id": friend.id},
    )
    assert dup.status_code == 400, dup.text
    assert "รับกล้องตัวนี้ไปแล้ว" in dup.json()["detail"]

    log_row = (
        await db_session.execute(
            select(NotificationLog).where(
                NotificationLog.user_id == friend.id,
                NotificationLog.client_id == f"camera-share-{share_id}",
            )
        )
    ).scalar_one()
    assert log_row.read_at is not None


@pytest.mark.asyncio
async def test_playback_returns_get_streams_and_a_whole_day_url(
    client, db_session, monkeypatch
) -> None:
    """The dialog plays what `/get` streams, so the response has to hand out
    `/get` URLs — not the `index.m3u8` that the playback server does not serve."""
    user = await seed_account(db_session, email=TEST_USER_EMAIL)
    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "https://cctv.example.com")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "top-secret-control")

    camera = UserCamera(
        user_id=user.id,
        stream_key="cam_playback",
        name="หน้าร้าน",
        rtsp_url_encrypted=encrypt_secret("rtsp://user:pass@58.9.110.55:49110/stream2"),
        masked_host="58.9.110.55:49110/stream2",
    )
    db_session.add(camera)
    await db_session.commit()
    await db_session.refresh(camera)

    async def fake_segments(stream_key: str, start: str, end: str):
        assert stream_key == "cam_playback"
        assert start.startswith("2026-12-02T00:00:00")
        assert end.startswith("2026-12-03T00:00:00")
        return [
            {
                "start": "2026-12-02T03:00:00Z",
                "duration": 600.0,
                "url": "https://cctv.example.com/_playback/get?path=cam_playback",
            }
        ]

    monkeypatch.setattr("app.api.v1.endpoints.cameras.list_playback_segments", fake_segments)
    await _login(client, user.email, TEST_USER_PASSWORD)

    res = await client.get(
        f"/api/v1/cameras/{camera.id}/playback?date=2026-12-02"
    )
    assert res.status_code == 200, res.text
    data = res.json()["data"]
    assert data["segments"][0]["url"].endswith("/_playback/get?path=cam_playback")
    stream_url = data["stream_url"]
    assert "/_playback/get?" in stream_url
    assert "path=cam_playback" in stream_url
    assert "duration=" in stream_url and "format=fmp4" in stream_url
    assert "index.m3u8" not in stream_url


@pytest.mark.asyncio
async def test_update_camera_ip_preserves_credentials_and_resyncs_mediamtx(
    client, db_session, monkeypatch
) -> None:
    """Editing host/port/path keeps existing credentials, updates MediaMTX, and syncs shares."""
    owner = await seed_account(db_session, email=TEST_USER_EMAIL)
    recipient = await seed_account(db_session, email="viewer@example.com")

    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "https://cctv.example.com")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "top-secret-control")

    camera = UserCamera(
        user_id=owner.id,
        stream_key="cam_owner1",
        name="หน้าร้าน",
        location="ประตูหน้า",
        preset="tapo",
        rtsp_url_encrypted=encrypt_secret("rtsp://ART%40IOT31:secret%40pass@58.9.110.55:49110/stream2"),
        masked_host="58.9.110.55:49110/stream2",
        fps=25,
    )
    db_session.add(camera)
    await db_session.flush()

    shared_copy = UserCamera(
        user_id=recipient.id,
        stream_key="cam_shared1",
        name="หน้าร้าน",
        location="ประตูหน้า",
        preset="tapo",
        status="active",
        shared_from_id=camera.id,
        shared_by_name="Owner",
        rtsp_url_encrypted=encrypt_secret("rtsp://ART%40IOT31:secret%40pass@58.9.110.55:49110/stream2"),
        masked_host="58.9.110.55:49110/stream2",
        fps=25,
    )
    db_session.add(shared_copy)
    await db_session.commit()
    await db_session.refresh(camera)
    await db_session.refresh(shared_copy)

    probed_urls: list[str] = []
    synced_calls: list[tuple[str, str]] = []

    async def fake_probe(rtsp_url: str, timeout: float = 8.0) -> RtspProbeResult:
        probed_urls.append(rtsp_url)
        return RtspProbeResult(
            reachable=True,
            authenticated=True,
            codec="H264",
            resolution="1920x1080",
        )

    async def fake_sync(stream_key: str, rtsp_url: str) -> bool:
        synced_calls.append((stream_key, rtsp_url))
        return True

    monkeypatch.setattr("app.api.v1.endpoints.cameras.probe_rtsp_stream", fake_probe)
    monkeypatch.setattr("app.api.v1.endpoints.cameras.sync_mediamtx_path", fake_sync)

    await _login(client, owner.email, TEST_USER_PASSWORD)

    # Probing with camera_id and a new IP reuses saved credentials
    probe_res = await client.post(
        "/api/v1/cameras/probe",
        json={"camera_id": camera.id, "host": "58.9.110.56", "port": 49111, "path": "/stream1"},
    )
    assert probe_res.status_code == 200, probe_res.text
    assert probed_urls[-1] == "rtsp://ART%40IOT31:secret%40pass@58.9.110.56:49111/stream1"

    # Private IPs are still blocked on update
    blocked_res = await client.patch(
        f"/api/v1/cameras/{camera.id}",
        json={"host": "192.168.1.50", "port": 554, "path": "/stream2"},
    )
    assert blocked_res.status_code == 400

    # Updating host/port/path without username/password preserves credentials and syncs both paths
    patch_res = await client.patch(
        f"/api/v1/cameras/{camera.id}",
        json={
            "name": "หน้าร้าน (IP ใหม่)",
            "host": "58.9.110.56",
            "port": 49111,
            "path": "/stream1",
        },
    )
    assert patch_res.status_code == 200, patch_res.text
    updated = patch_res.json()["data"]["camera"]
    assert updated["name"] == "หน้าร้าน (IP ใหม่)"
    assert updated["masked_host"] == "58.9.110.56:49111/stream1"
    assert updated["stream_key"] == "cam_owner1"
    assert updated["resolution"] == "1920x1080"
    assert updated["mediamtx_ready"] is True

    expected_url = "rtsp://ART%40IOT31:secret%40pass@58.9.110.56:49111/stream1"
    assert ("cam_owner1", expected_url) in synced_calls
    assert ("cam_shared1", "rtsp://127.0.0.1:8554/cam_owner1") in synced_calls

    await db_session.refresh(camera)
    await db_session.refresh(shared_copy)
    assert decrypt_secret(camera.rtsp_url_encrypted) == expected_url
    assert decrypt_secret(shared_copy.rtsp_url_encrypted) == expected_url
    assert shared_copy.masked_host == "58.9.110.56:49111/stream1"

    # Deleting the owner's camera also deletes shared copies and their MediaMTX paths
    deleted_keys: list[str] = []

    async def fake_delete(stream_key: str) -> bool:
        deleted_keys.append(stream_key)
        return True

    monkeypatch.setattr("app.api.v1.endpoints.cameras.delete_mediamtx_path", fake_delete)
    del_res = await client.delete(f"/api/v1/cameras/{camera.id}")
    assert del_res.status_code == 200
    assert set(deleted_keys) == {"cam_owner1", "cam_shared1"}
    remaining_copy = (
        await db_session.execute(select(UserCamera).where(UserCamera.id == shared_copy.id))
    ).scalar_one_or_none()
    assert remaining_copy is None
