# -*- coding: utf-8 -*-
"""
Oil Prices API Endpoint

Fetches retail fuel prices from the Bangchak Open Web API and returns
standardised retail prices as JSON for the frontend widget.

The price is cached twice: a process dict (L1) for the common case, and the
shared ``weather_cache`` table (L2) so a restart, redeploy or scale event does
not come up empty while Bangchak is unreachable. An earlier version of this
module scraped EPPO's HTML; that provider and its dead URL constant are gone.

Bangchak calls and payload parsing live in ``app.services.oil_prices_provider``;
this module keeps the routes, rate limits and the cache flow. The provider
symbols are re-exported for existing imports.
"""

import logging
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.core.utils import utcnow
from app.models.user import User
from app.services import weather_cache
from app.services.oil_prices_provider import (  # noqa: F401
    BANGCHAK_OIL_URL,
    HEALTH_TIMEOUT,
    ORDERED_KEYS,
    _fetch_bangchak_prices,
    _iso_now,
    _parse_bangchak_data,
    _today_bkk,
)

logger = logging.getLogger(__name__)
router = APIRouter()

_GENERAL_LIMIT = f"{settings.RATE_LIMIT_GENERAL_PER_MINUTE}/minute"

# Annotated explicitly: mypy infers dict[str, None] from bare None values and
# then rejects every later assignment into it.
_cache: dict[str, Any] = {
    "timestamp": None,
    "data": None,
}
CACHE_TTL = 1800  # 30 minutes in seconds

# Namespace in the shared persistent cache. The single key is intentional: the
# response is a snapshot of "today's retail prices", not a per-user value.
NS_OIL_PRICES = "oil-prices"
_L2_KEY: tuple = ("latest",)


def _mark_stale(payload: dict) -> dict:
    """Copy a cached payload and flag it as no longer current."""
    stale = dict(payload)
    stale["is_stale"] = True
    source = str(stale.get("source") or "Bangchak")
    if "(cache)" not in source:
        stale["source"] = f"{source} (cache)"
    return stale


async def _stale_from_l2(db: AsyncSession) -> Optional[dict]:
    """Last known good prices from the database, however old they are."""
    persisted = await weather_cache.get_stale(db, NS_OIL_PRICES, _L2_KEY)
    return _mark_stale(persisted) if persisted else None


@router.get("/health", response_model=dict)
@limiter.limit(_GENERAL_LIMIT)
async def check_oil_prices_health(
    request: Request, current_user: User = Depends(get_current_user)
):
    """
    Health check endpoint to verify oil price providers accessibility
    """
    status: dict[str, Any] = {
        "service": "Oil Prices API",
        "bangchak_url": BANGCHAK_OIL_URL,
        "cache_age_seconds": None,
        "cache_available": bool(_cache["data"]),
        "is_accessible": False,
        "message": "",
    }

    if _cache["timestamp"]:
        age = (utcnow() - _cache["timestamp"]).total_seconds()
        status["cache_age_seconds"] = int(age)
        status["cache_is_fresh"] = age < CACHE_TTL

    try:
        status_code, prices = await _fetch_bangchak_prices(timeout=HEALTH_TIMEOUT)

        if status_code == 200:
            if prices:
                status["is_accessible"] = True
                status["message"] = f"✅ Bangchak API is accessible and returning {len(prices)} prices"
                status["last_fetch_success"] = True
            else:
                status["is_accessible"] = False
                status["message"] = "⚠️ Bangchak API is accessible but no prices found in payload"
                status["last_fetch_success"] = False
        else:
            status["is_accessible"] = False
            status["message"] = f"❌ Bangchak API returned HTTP {status_code}"
            status["last_fetch_success"] = False

    except Exception as e:
        status["is_accessible"] = False
        status["message"] = f"❌ Error connecting to oil price provider: {str(e)}"
        status["last_fetch_success"] = False

    return status


@router.post("/check-warning", response_model=dict)
@limiter.limit(_GENERAL_LIMIT)
async def trigger_fuel_warning_check(
    request: Request,
    force: bool = False,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Check Bangchak API for tomorrow's price changes and dispatch early warnings."""
    from app.services.fuel_warning_service import dispatch_fuel_warning_if_changed
    return await dispatch_fuel_warning_if_changed(db, force=force)


@router.get("", response_model=dict)
@router.get("/", response_model=dict)
@router.get("/oil-prices", response_model=dict)
@limiter.limit(_GENERAL_LIMIT)
async def get_oil_prices(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Fetch current retail fuel prices from Bangchak API (with fallback cache).

    Resolution order: fresh L1 → fresh L2 → Bangchak → stale L1 → stale L2 →
    maintained constants. Only the last of those is not an observed price, and it
    is still flagged ``is_stale`` so the widget can say so.
    """
    now = utcnow()

    # 1. Fresh process cache
    if _cache["data"] and _cache["timestamp"] and (now - _cache["timestamp"]).total_seconds() < CACHE_TTL:
        logger.info("Serving oil prices from the fresh process cache")
        return _cache["data"]

    # 2. Fresh persistent cache: covers a restart, a redeploy or a sibling
    #    instance that already paid for the upstream request.
    persisted = await weather_cache.get_fresh(db, NS_OIL_PRICES, _L2_KEY, CACHE_TTL)
    if persisted:
        logger.info("Serving oil prices from the persistent cache")
        _cache["data"] = persisted
        _cache["timestamp"] = now
        return persisted

    # 3. Primary: fetch fresh data from the Bangchak web service
    try:
        logger.info("Fetching fresh oil prices from Bangchak API: %s", BANGCHAK_OIL_URL)

        status_code, prices = await _fetch_bangchak_prices()

        if status_code == 200:
            if prices:
                today = _today_bkk()
                data = {
                    "success": True,
                    "prices": prices,
                    "update_date": today,
                    "fetched_at": _iso_now(),
                    "is_stale": False,
                    "source": "Bangchak / Retail Station",
                }
                _cache["data"] = data
                _cache["timestamp"] = now
                await weather_cache.store(db, NS_OIL_PRICES, _L2_KEY, data)
                logger.info("Fetched %d oil prices from Bangchak API", len(prices))
                return data
            else:
                logger.warning("Bangchak API payload parsed but no prices extracted")
        else:
            logger.error("Bangchak API fetch failed: HTTP %s", status_code)

    except httpx.TimeoutException as e:
        logger.error("Bangchak fetch timeout: %s", e)
    except Exception as e:
        logger.error("Bangchak fetch error: %s", e)

    # 4. Fallback to the stale process cache
    if _cache["data"]:
        logger.warning("Returning stale process cache due to fetch failure")
        return _mark_stale(_cache["data"])

    # 5. Not in this process at all: the last good prices from the database
    stale = await _stale_from_l2(db)
    if stale is not None:
        logger.warning("Returning stale persistent cache due to fetch failure")
        return stale

    # 6. Never fetched anything successfully: maintained constants
    logger.warning("Returning hardcoded fallback prices")
    return _fallback_prices()


def _fallback_prices():
    """
    Accurate fallback retail fuel prices — Bangkok & perimeter
    """
    today = _today_bkk()
    return {
        "success": True,
        "prices": [
            {
                "key": "benzene_95",
                "name": "เบนซิน 95",
                "price": 46.68,
                "unit": "บาท/ลิตร",
            },
            {
                "key": "gasohol_95",
                "name": "แก๊สโซฮอล์ 95",
                "price": 37.69,
                "unit": "บาท/ลิตร",
            },
            {
                "key": "gasohol_91",
                "name": "แก๊สโซฮอล์ 91",
                "price": 37.32,
                "unit": "บาท/ลิตร",
            },
            {
                "key": "gasohol_e20",
                "name": "แก๊สโซฮอล์ E20",
                "price": 32.69,
                "unit": "บาท/ลิตร",
            },
            {
                "key": "gasohol_e85",
                "name": "แก๊สโซฮอล์ E85",
                "price": 28.63,
                "unit": "บาท/ลิตร",
            },
            {
                "key": "diesel",
                "name": "ดีเซล",
                "price": 38.39,
                "unit": "บาท/ลิตร",
            },
        ],
        "update_date": today,
        "fetched_at": None,
        "is_stale": True,
        "source": "Market Base Rate",
    }
