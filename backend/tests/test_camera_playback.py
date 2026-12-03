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


def test_playback_url_targets_the_get_route(monkeypatch, mediamtx) -> None:
    """MediaMTX's playback server has no HLS manifest: recordings come from
    `/get` as fMP4, which a plain `<video>` element plays."""
    url = cctv_service.build_playback_url("cam_a", "2026-12-02T00:00:00+00:00", 600)

    assert url.startswith(f"{mediamtx}/_playback/get?")
    assert "path=cam_a" in url
    assert "start=2026-12-02T00%3A00%3A00%2B00%3A00" in url
    assert "duration=600" in url
    assert "format=fmp4" in url
    assert "index.m3u8" not in url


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
    assert str(only["url"]).startswith(f"{mediamtx}/_playback/get?")
    assert "duration=600" in str(only["url"])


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


class PayloadClient(FakeClient):
    """Records the JSON body so the path registration can be inspected."""

    def __init__(self, responses: list[FakeResponse]) -> None:
        super().__init__(responses)
        self.payloads: list[dict[str, object]] = []

    async def request(self, method: str, url: str, **kwargs: object) -> FakeResponse:
        payload = kwargs.get("json")
        self.payloads.append(dict(payload) if isinstance(payload, dict) else {})
        return await super().request(method, url)


@pytest.mark.asyncio
async def test_registering_a_path_turns_recording_on(monkeypatch, mediamtx) -> None:
    """MediaMTX defaults every path to `record: no`; the wall is only replayable
    when the registration itself asks for segments."""
    fake = PayloadClient([FakeResponse(200, {})])
    monkeypatch.setattr(cctv_service.httpx, "AsyncClient", lambda **_: fake)

    assert await cctv_service.sync_mediamtx_path("cam_a", "rtsp://camera/live") is True

    assert fake.payloads, "no control request was sent"
    payload = fake.payloads[0]
    assert payload["record"] is True
    assert payload["recordFormat"] == "fmp4"
    assert payload["recordSegmentDuration"] == "10m"
    assert payload["recordDeleteAfter"] == "168h"
    assert str(payload["recordPath"]).startswith("/recordings/")


def test_the_day_window_is_bangkok_time() -> None:
    """The picked date is the viewer's calendar day; a UTC window hid the first
    seven hours of every day and filed them under the previous one."""
    from datetime import date

    from app.api.v1.endpoints.cameras import _playback_window

    start, end = _playback_window(date(2026, 12, 2))

    assert start.isoformat() == "2026-12-02T00:00:00+07:00"
    assert end.isoformat() == "2026-12-03T00:00:00+07:00"
    assert (end - start).total_seconds() == 24 * 3600
