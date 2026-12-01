"""Outbound bandwidth usage for the admin card on /camera.

Render reports bandwidth through its metrics API as time buckets in GB. The
monthly *included* amount is a billing figure that API does not expose, so the
plan allowance comes from configuration (`BANDWIDTH_MONTHLY_LIMIT_GB`).

Another host is a first-class case, not an error: with no provider configured
the answer is ``configured: false`` and the camera page hides the card instead
of drawing a meter that can never fill.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

RENDER_BANDWIDTH_URL = "https://api.render.com/v1/metrics/bandwidth"
# Render rate-limits its metrics API and the camera page can be reloaded often,
# so one answer is reused for a few minutes.
CACHE_TTL = timedelta(minutes=5)

_cached: dict | None = None
_cached_at: datetime | None = None


def provider_name() -> str:
    """The metrics provider this deployment can query, or "" when none is set."""
    if settings.RENDER_API_KEY.strip() and settings.RENDER_SERVICE_ID.strip():
        return "render"
    return ""


_UNIT_TO_GB = {
    "b": 1 / (1024**3),
    "byte": 1 / (1024**3),
    "bytes": 1 / (1024**3),
    "kb": 1 / (1024**2),
    "mb": 1 / 1024,
    "gb": 1.0,
    "tb": 1024.0,
}


def _sum_gb(payload: object) -> float:
    """Total GB across the returned time series, converting each series' unit."""
    total = 0.0
    if not isinstance(payload, list):
        return total
    for series in payload:
        if not isinstance(series, dict):
            continue
        values = series.get("values")
        if not isinstance(values, list):
            continue
        unit = str(series.get("unit") or "gb").strip().lower()
        factor = _UNIT_TO_GB.get(unit, 1.0)
        for point in values:
            value = point.get("value") if isinstance(point, dict) else None
            if isinstance(value, (int, float)):
                total += float(value) * factor
    return total


def _rfc3339(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


async def _render_usage(start: datetime, end: datetime) -> float:
    async with httpx.AsyncClient(timeout=10.0) as client:
        res = await client.get(
            RENDER_BANDWIDTH_URL,
            params={
                "resource": settings.RENDER_SERVICE_ID.strip(),
                "startTime": _rfc3339(start),
                "endTime": _rfc3339(end),
            },
            headers={
                "Authorization": f"Bearer {settings.RENDER_API_KEY.strip()}",
                "accept": "application/json",
            },
        )
        res.raise_for_status()
        return _sum_gb(res.json())


async def bandwidth_usage() -> dict:
    """This billing month's outbound bandwidth, or ``configured: false``."""
    global _cached, _cached_at

    provider = provider_name()
    if not provider:
        return {"configured": False, "provider": "", "error": None}

    now = datetime.now(timezone.utc)
    if _cached is not None and _cached_at is not None and now - _cached_at < CACHE_TTL:
        return _cached

    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    limit_gb = max(float(settings.BANDWIDTH_MONTHLY_LIMIT_GB or 0.0), 0.0)

    error: str | None = None
    try:
        used_gb = round(await _render_usage(start, now), 3)
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("bandwidth usage request failed: %s", exc)
        used_gb = 0.0
        error = "อ่านข้อมูลการใช้แบนด์วิดท์จากผู้ให้บริการไม่สำเร็จ"

    payload = {
        "configured": True,
        "provider": provider,
        "used_gb": used_gb,
        "limit_gb": limit_gb,
        "remaining_gb": round(max(limit_gb - used_gb, 0.0), 3),
        "percent": round((used_gb / limit_gb) * 100, 1) if limit_gb > 0 else 0.0,
        "period_start": start.isoformat(),
        "updated_at": now.isoformat(),
        "error": error,
    }
    # A failed read is not cached: the next visit should try the provider again.
    if error is None:
        _cached, _cached_at = payload, now
    return payload
