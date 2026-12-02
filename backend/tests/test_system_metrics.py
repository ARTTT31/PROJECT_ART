"""Admin metrics: counters plus the scheduler's last-run record."""

import pytest

from app.services.metrics_service import collect_metrics, scheduler_jobs
from app.services.scheduler_state import claim_slot


@pytest.mark.asyncio
async def test_collect_metrics_returns_the_operator_counters(db_session):
    data = await collect_metrics(db_session, uptime_seconds=12.5)

    assert data["uptime_seconds"] == 12.5
    assert data["accounts"] == {"total": 0, "active": 0, "locked": 0}
    assert data["sessions_active"] == 0
    assert data["cameras_active"] == 0
    assert data["jobs"] == []
    assert data["generated_at"]


@pytest.mark.asyncio
async def test_a_claimed_slot_shows_up_as_a_last_run(db_session):
    assert await claim_slot(db_session, "digest", "2026-12-02T17") is True

    jobs = await scheduler_jobs(db_session)
    data = await collect_metrics(db_session, uptime_seconds=1.0)

    assert jobs == [{"name": "digest", "last_slot": "2026-12-02T17"}]
    assert data["jobs"] == jobs


@pytest.mark.asyncio
async def test_metrics_are_admin_only(client):
    response = await client.get("/api/v1/system/metrics")

    assert response.status_code in (401, 403)
