"""MediaMTX control client, URL helpers and RTSP parsing.

The control API is the part that fails quietly in production: when it is
misconfigured every camera still saves but never plays. These tests pin the
request shape and every branch of the retry/fallback logic without a network.
"""

import httpx
import pytest

from app.core.config import settings
from app.services import cctv_service
from app.services.cctv_service import (
    _build_auth_header,
    _parse_rtsp_response,
    build_hls_url,
    delete_mediamtx_path,
    mediamtx_configured,
    sync_mediamtx_path,
)


class FakeResponse:
    def __init__(self, status_code: int, text: str = "") -> None:
        self.status_code = status_code
        self.text = text

    @property
    def is_success(self) -> bool:
        return 200 <= self.status_code < 300


class FakeClient:
    def __init__(self, responses: list[FakeResponse], error: Exception | None = None) -> None:
        self.responses = responses
        self.error = error
        self.calls: list[tuple[str, str, dict]] = []

    async def __aenter__(self) -> "FakeClient":
        return self

    async def __aexit__(self, *args: object) -> None:
        return None

    def _next(self, method: str, url: str, **kwargs: object) -> FakeResponse:
        self.calls.append((method, url, kwargs))
        if self.error is not None:
            raise self.error
        return self.responses.pop(0)

    async def request(self, method: str, url: str, **kwargs: object) -> FakeResponse:
        return self._next(method.upper(), url, **kwargs)

    async def post(self, url: str, **kwargs: object) -> FakeResponse:
        return self._next("POST", url, **kwargs)

    async def patch(self, url: str, **kwargs: object) -> FakeResponse:
        return self._next("PATCH", url, **kwargs)

    async def delete(self, url: str, **kwargs: object) -> FakeResponse:
        return self._next("DELETE", url, **kwargs)


@pytest.fixture
def mediamtx(monkeypatch):
    cctv_service.invalidate_mediamtx_cache()
    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "https://cctv.example.com/")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", " control-secret ")
    yield "https://cctv.example.com"
    cctv_service.invalidate_mediamtx_cache()


def _client(monkeypatch, responses, error=None) -> FakeClient:
    fake = FakeClient(responses, error=error)
    monkeypatch.setattr(cctv_service.httpx, "AsyncClient", lambda **_: fake)
    return fake


def test_url_helpers_follow_configuration(monkeypatch) -> None:
    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "")
    assert mediamtx_configured() is False
    assert build_hls_url("cam_abc") == ""

    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "https://cctv.example.com/")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "secret")
    assert mediamtx_configured() is True
    assert build_hls_url("cam_abc") == "https://cctv.example.com/cam_abc/index.m3u8"


@pytest.mark.asyncio
async def test_sync_is_a_noop_without_configuration(monkeypatch) -> None:
    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "")
    assert await sync_mediamtx_path("cam_a", "rtsp://203.0.113.5:554/stream2") is False


@pytest.mark.asyncio
async def test_sync_adds_a_path(monkeypatch, mediamtx) -> None:
    fake = _client(monkeypatch, [FakeResponse(201)])

    assert await sync_mediamtx_path("cam_a", "rtsp://203.0.113.5:554/stream2") is True

    method, url, kwargs = fake.calls[0]
    assert (method, url) == ("POST", f"{mediamtx}/_control/v3/config/paths/add/cam_a")
    assert kwargs["headers"] == {"Authorization": "Bearer control-secret"}
    # Continuous recording by default: playback is empty for any hour the source
    # was not running, and `sourceOnDemand` stops it as soon as the last viewer
    # leaves.
    assert kwargs["json"]["sourceOnDemand"] is False
    assert kwargs["json"]["source"] == "rtsp://203.0.113.5:554/stream2"


@pytest.mark.asyncio
async def test_sync_keeps_the_source_on_demand_when_recording_is_off(
    monkeypatch, mediamtx
) -> None:
    monkeypatch.setattr(settings, "CCTV_RECORD_ALWAYS", False)
    fake = _client(monkeypatch, [FakeResponse(201)])

    assert await sync_mediamtx_path("cam_a", "rtsp://203.0.113.5:554/stream2") is True

    assert fake.calls[0][2]["json"]["sourceOnDemand"] is True


@pytest.mark.asyncio
async def test_sync_patches_an_existing_path(monkeypatch, mediamtx) -> None:
    fake = _client(
        monkeypatch,
        [FakeResponse(400, "path already exists"), FakeResponse(200)],
    )

    assert await sync_mediamtx_path("cam_a", "rtsp://203.0.113.5:554/stream2") is True
    assert [call[0] for call in fake.calls] == ["POST", "PATCH"]
    assert fake.calls[1][1].endswith("/_control/v3/config/paths/patch/cam_a")


@pytest.mark.asyncio
async def test_sync_retries_with_basic_auth_when_bearer_is_rejected(
    monkeypatch, mediamtx
) -> None:
    # MediaMTX accepts either `user:pass` or a bare control secret, so a rejected
    # bearer token is retried as the Basic header instead of guessing once.
    fake = _client(monkeypatch, [FakeResponse(401, "unauthorized"), FakeResponse(201)])

    assert await sync_mediamtx_path("cam_a", "rtsp://203.0.113.5:554/stream2") is True
    assert [call[2]["headers"]["Authorization"].split(" ")[0] for call in fake.calls] == [
        "Bearer",
        "Basic",
    ]


@pytest.mark.asyncio
async def test_sync_returns_false_on_refusal(monkeypatch, mediamtx) -> None:
    _client(monkeypatch, [FakeResponse(500, "boom")])
    assert await sync_mediamtx_path("cam_a", "rtsp://203.0.113.5:554/stream2") is False


@pytest.mark.asyncio
async def test_sync_survives_a_transport_error(monkeypatch, mediamtx) -> None:
    _client(monkeypatch, [], error=httpx.ConnectError("down"))
    assert await sync_mediamtx_path("cam_a", "rtsp://203.0.113.5:554/stream2") is False


@pytest.mark.asyncio
async def test_delete_calls_the_control_api_and_ignores_failures(monkeypatch, mediamtx) -> None:
    fake = _client(monkeypatch, [FakeResponse(204)])
    await delete_mediamtx_path("cam_a")
    assert fake.calls[0][0] == "DELETE"
    assert fake.calls[0][1].endswith("/_control/v3/config/paths/delete/cam_a")

    _client(monkeypatch, [], error=httpx.ConnectError("down"))
    await delete_mediamtx_path("cam_b")  # must not raise


@pytest.mark.asyncio
async def test_delete_is_a_noop_without_configuration(monkeypatch) -> None:
    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "")
    fake = _client(monkeypatch, [])
    await delete_mediamtx_path("cam_a")
    assert fake.calls == []


@pytest.mark.asyncio
async def test_sync_caches_recent_path_and_invalidates_on_delete(monkeypatch, mediamtx) -> None:
    fake = _client(monkeypatch, [FakeResponse(201), FakeResponse(204), FakeResponse(201)])

    assert await sync_mediamtx_path("cam_cache", "rtsp://203.0.113.5:554/stream2") is True
    # Repeat with same key + URL hits cache instead of re-posting to MediaMTX.
    assert await sync_mediamtx_path("cam_cache", "rtsp://203.0.113.5:554/stream2") is True
    assert len(fake.calls) == 1

    # Delete invalidates the cache so the next sync hits MediaMTX again.
    await delete_mediamtx_path("cam_cache")
    assert await sync_mediamtx_path("cam_cache", "rtsp://203.0.113.5:554/stream2") is True
    assert [call[0] for call in fake.calls] == ["POST", "DELETE", "POST"]


def test_rtsp_response_parsing() -> None:
    status, headers, body = _parse_rtsp_response(
        b"RTSP/1.0 401 Unauthorized\r\nWWW-Authenticate: Digest realm=\"cam\"\r\n"
        b"Content-Length: 4\r\n\r\ntest"
    )
    assert status == 401
    assert headers["www-authenticate"] == 'Digest realm="cam"'
    assert body == "test"

    # Anything that is not an RTSP status line reads as "no answer".
    assert _parse_rtsp_response(b"garbage\r\n\r\n")[0] == 0


def test_auth_headers() -> None:
    assert _build_auth_header("Basic realm=x", "DESCRIBE", "/stream2", "", "") is None
    basic = _build_auth_header("Basic realm=x", "DESCRIBE", "/stream2", "user", "pw")
    assert basic is not None and basic.startswith("Basic ")

    digest = _build_auth_header(
        'Digest realm="cam", nonce="abc123"', "DESCRIBE", "/stream2", "user", "pw"
    )
    assert digest is not None
    assert digest.startswith('Digest username="user"')
    assert 'nonce="abc123"' in digest
    assert 'uri="/stream2"' in digest
