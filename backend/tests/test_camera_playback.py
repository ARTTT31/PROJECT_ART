"""Playback listing: turning MediaMTX's segment list into playable windows.

Nothing here talks to a real edge; the shape it answers with is what gets pinned.
The failure mode worth guarding is the quiet one — reporting "no recordings"
because a response could not be read, when the truth is the edge was unreachable.
"""

import httpx
import pytest

from app.core.config import settings
from app.services import cctv_service


class FakeResponse:
    def __init__(self, status_code: int, payload: object = None, text: str = "") -> None:
        self.status_code = status_code
        self._payload = payload
        self.text = text

    @property
    def is_success(self) -> bool:
        return 200 <= self.status_code < 300

    def json(self) -> object:
        if self._payload is None:
            raise ValueError("not json")
        return self._payload


class FakeClient:
    def __init__(self, responses: list[FakeResponse]) -> None:
        self.responses = responses
        self.calls: list[tuple[str, str]] = []

    async def __aenter__(self) -> "FakeClient":
        return self

    async def __aexit__(self, *args: object) -> None:
        return None

    async def request(self, method: str, url: str, **kwargs: object) -> FakeResponse:
        self.calls.append((method, url))
        return self.responses.pop(0)


@pytest.fixture
def mediamtx(monkeypatch):
    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "https://cctv.example.com/")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "control-secret")
    return "https://cctv.example.com"


def _client(monkeypatch, responses) -> FakeClient:
    fake = FakeClient(responses)
    monkeypatch.setattr(cctv_service.httpx, "AsyncClient", lambda **_: fake)
    return fake


def test_hls_url_encodes_the_window(monkeypatch, mediamtx) -> None:
    url = cctv_service.build_playback_hls_url(
        "cam_a", "2026-12-02T00:00:00+00:00", "2026-12-02T00:10:00+00:00"
    )

    assert url.startswith(f"{mediamtx}/_playback/cam_a/index.m3u8?")
    assert "start=2026-12-02T00%3A00%3A00%2B00%3A00" in url


@pytest.mark.asyncio
async def test_segments_gain_an_end_and_a_playable_url(monkeypatch, mediamtx) -> None:
    _client(
        monkeypatch,
        [
            FakeResponse(
                200,
                {
                    "segments": [
                        {"start": "2026-12-02T03:00:00Z", "duration": 600},
                        {"start": "", "duration": 600},  # unusable, dropped
                        {"start": "2026-12-02T03:10:00Z", "duration": 0},
                    ]
                },
            )
        ],
    )

    segments = await cctv_service.list_playback_segments(
        "cam_a", "2026-12-02T00:00:00Z", "2026-12-03T00:00:00Z"
    )

    assert segments is not None
    assert len(segments) == 1
    only = segments[0]
    assert only["start"] == "2026-12-02T03:00:00Z"
    assert only["duration"] == 600
    assert str(only["hls_url"]).startswith(f"{mediamtx}/_playback/cam_a/index.m3u8?")


@pytest.mark.asyncio
async def test_an_unreadable_answer_is_none_not_an_empty_list(monkeypatch, mediamtx) -> None:
    _client(monkeypatch, [FakeResponse(200, None)])

    assert (
        await cctv_service.list_playback_segments(
            "cam_a", "2026-12-02T00:00:00Z", "2026-12-03T00:00:00Z"
        )
        is None
    )


@pytest.mark.asyncio
async def test_a_refused_request_is_none(monkeypatch, mediamtx) -> None:
    # The control client retries a rejected auth scheme once, so a refusal is
    # answered twice before it gives up.
    _client(
        monkeypatch,
        [FakeResponse(403, {"error": "forbidden"}), FakeResponse(403, {"error": "forbidden"})],
    )

    assert (
        await cctv_service.list_playback_segments(
            "cam_a", "2026-12-02T00:00:00Z", "2026-12-03T00:00:00Z"
        )
        is None
    )


@pytest.mark.asyncio
async def test_an_unconfigured_edge_answers_none(monkeypatch) -> None:
    monkeypatch.setattr(settings, "CCTV_MEDIAMTX_URL", "")
    monkeypatch.setattr(settings, "CCTV_CONTROL_SECRET", "")

    assert (
        await cctv_service.list_playback_segments(
            "cam_a", "2026-12-02T00:00:00Z", "2026-12-03T00:00:00Z"
        )
        is None
    )


@pytest.mark.asyncio
async def test_transport_errors_are_swallowed_into_none(monkeypatch, mediamtx) -> None:
    class BrokenClient(FakeClient):
        async def request(self, method: str, url: str, **kwargs: object) -> FakeResponse:
            raise httpx.ConnectError("down")

    monkeypatch.setattr(cctv_service.httpx, "AsyncClient", lambda **_: BrokenClient([]))

    assert (
        await cctv_service.list_playback_segments(
            "cam_a", "2026-12-02T00:00:00Z", "2026-12-03T00:00:00Z"
        )
        is None
    )
