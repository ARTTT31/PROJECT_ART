# -*- coding: utf-8 -*-
"""Admin metrics: the numbers a hosting dashboard cannot answer.

Render reports CPU and memory, not "how many accounts are locked out" or "when
did the digest job last run". Those live in the database, so they are read here
and exposed as JSON by ``GET /api/v1/system/metrics``.

Deliberately JSON, not Prometheus text: six counters do not justify a scrape
dependency (the project adds packages only when nothing standard does the job),
and the admin console already reads JSON from the same router.
"""

import time
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.utils import utcnow
from app.models.session import UserSession
from app.models.system_setting import SystemSetting
from app.models.user import User
from app.models.user_camera import UserCamera

SCHEDULER_KEY_PREFIX = "scheduler:"


async def _count(db: AsyncSession, statement: Any) -> int:
    return int((await db.execute(statement)).scalar() or 0)


async def scheduler_jobs(db: AsyncSession) -> list[dict[str, Any]]:
    """Last claimed slot per periodic job.

    ``scheduler_state.claim_slot`` writes ``scheduler:<name> = <slot>``, so the
    stored value is a timestamp-shaped string. An empty list means nothing has
    run yet in this database, which is itself worth seeing.
    """
    rows = (
        (
            await db.execute(
                select(SystemSetting).where(
                    SystemSetting.key.startswith(SCHEDULER_KEY_PREFIX)
                )
            )
        )
        .scalars()
        .all()
    )
    jobs = [
        {"name": row.key[len(SCHEDULER_KEY_PREFIX) :], "last_slot": row.value or ""}
        for row in rows
    ]
    return sorted(jobs, key=lambda job: job["name"])


async def collect_metrics(db: AsyncSession, uptime_seconds: float) -> dict[str, Any]:
    """Snapshot of the account/asset counters an operator checks by hand."""
    now = utcnow()
    accounts_total = await _count(
        db, select(func.count()).select_from(User).where(User.deleted_at.is_(None))
    )
    accounts_active = await _count(
        db,
        select(func.count())
        .select_from(User)
        .where(User.deleted_at.is_(None), User.is_active.is_(True)),
    )
    accounts_locked = await _count(
        db,
        select(func.count())
        .select_from(User)
        .where(User.deleted_at.is_(None), User.locked_until.is_not(None), User.locked_until > now),
    )
    sessions_active = await _count(
        db,
        select(func.count())
        .select_from(UserSession)
        .where(UserSession.is_active.is_(True)),
    )
    cameras_active = await _count(
        db,
        select(func.count())
        .select_from(UserCamera)
        .where(UserCamera.status == "active"),
    )

    return {
        "generated_at": now.isoformat(),
        "uptime_seconds": uptime_seconds,
        "accounts": {
            "total": accounts_total,
            "active": accounts_active,
            "locked": accounts_locked,
        },
        "sessions_active": sessions_active,
        "cameras_active": cameras_active,
        "jobs": await scheduler_jobs(db),
    }


def process_uptime(started_at: float) -> float:
    return round(time.time() - started_at, 1)
