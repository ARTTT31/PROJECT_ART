"""The admin bandwidth card's data source (Render metrics, admin only)."""

from __future__ import annotations

import pytest

from app.services import bandwidth_service as svc


@pytest.fixture(autouse=True)
def clear_cache():
    """Each test starts with an empty cache: the answer is module-level."""
    svc._cached = None
    svc._cached_at = None
    yield
    svc._cached = None
    svc._cached_at = None


def test_sum_gb_adds_every_bucket_across_series():
    payload = [
        {
            "labels": [{"field": "service", "value": "srv-1"}],
            "unit": "GB",
            "values": [
                {"timestamp": "2026-12-01T00:00:00Z", "value": 0.25},
                {"timestamp": "2026-12-01T01:00:00Z", "value": 1.5},
            ],
        },
        {"vals": "not a series", "values": [{"value": 0.75}]},
        "garbage",
    ]
    assert svc._sum_gb(payload) == 2.5


def test_sum_gb_converts_mb_series():
    payload = [
        {
            "unit": "mb",
            "values": [{"value": 512}, {"value": 512}],
        }
    ]
    assert svc._sum_gb(payload) == 1.0


def test_rfc3339_formats_utc_with_z():
    from datetime import datetime, timezone

    dt = datetime(2026, 12, 1, 0, 0, 0, tzinfo=timezone.utc)
    assert svc._rfc3339(dt) == "2026-12-01T00:00:00Z"


def test_sum_gb_tolerates_an_empty_answer():
    assert svc._sum_gb([]) == 0.0
    assert svc._sum_gb(None) == 0.0
    assert svc._sum_gb({"values": [{"value": 1}]}) == 0.0


@pytest.mark.asyncio
async def test_not_configured_is_reported_instead_of_zero(monkeypatch):
    monkeypatch.setattr(svc.settings, "RENDER_API_KEY", "")
    monkeypatch.setattr(svc.settings, "RENDER_SERVICE_ID", "")

    usage = await svc.bandwidth_usage()

    assert usage["configured"] is False
    assert usage["provider"] == ""


@pytest.mark.asyncio
async def test_usage_and_remaining_come_from_the_provider(monkeypatch):
    monkeypatch.setattr(svc.settings, "RENDER_API_KEY", "rnd_test")
    monkeypatch.setattr(svc.settings, "RENDER_SERVICE_ID", "srv-test")
    monkeypatch.setattr(svc.settings, "BANDWIDTH_MONTHLY_LIMIT_GB", 5.0)

    async def fake_usage(start, end):  # noqa: ANN001 - mirrors the real signature
        return 3.5

    monkeypatch.setattr(svc, "_render_usage", fake_usage)

    usage = await svc.bandwidth_usage()

    assert usage["configured"] is True
    assert usage["provider"] == "render"
    assert usage["used_gb"] == 3.5
    assert usage["remaining_gb"] == 1.5
    assert usage["percent"] == 70.0


@pytest.mark.asyncio
async def test_over_quota_floors_the_remaining_figure(monkeypatch):
    monkeypatch.setattr(svc.settings, "RENDER_API_KEY", "rnd_test")
    monkeypatch.setattr(svc.settings, "RENDER_SERVICE_ID", "srv-test")
    monkeypatch.setattr(svc.settings, "BANDWIDTH_MONTHLY_LIMIT_GB", 5.0)

    async def fake_usage(start, end):  # noqa: ANN001
        return 6.25

    monkeypatch.setattr(svc, "_render_usage", fake_usage)

    usage = await svc.bandwidth_usage()

    assert usage["remaining_gb"] == 0.0
    assert usage["percent"] == 125.0


@pytest.mark.asyncio
async def test_a_failed_read_is_not_cached(monkeypatch):
    monkeypatch.setattr(svc.settings, "RENDER_API_KEY", "rnd_test")
    monkeypatch.setattr(svc.settings, "RENDER_SERVICE_ID", "srv-test")

    calls = {"n": 0}

    async def failing(start, end):  # noqa: ANN001
        calls["n"] += 1
        raise svc.httpx.HTTPError("boom")

    monkeypatch.setattr(svc, "_render_usage", failing)

    first = await svc.bandwidth_usage()
    second = await svc.bandwidth_usage()

    assert first["error"] and second["error"]
    assert calls["n"] == 2  # the next visit retried instead of reusing the failure
