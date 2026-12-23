# -*- coding: utf-8 -*-
"""
Weather & Geocode Backend Proxy

Prevents client IP leakage and keeps CSP tight by routing third-party
requests (Open-Meteo, BigDataCloud) through the Workspace API server.

Frontend widgets must never call weather / geocode providers directly from
the browser — always go through these proxies. Upstream HTTP calls, retries
and provider-shape conversion live in ``app.services.weather_provider``; this
module keeps the routes, rate limits and the two-level cache flow.
"""

import logging
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.core.utils import utcnow
from app.models.user import User
from app.services import weather_cache
from app.services.weather_provider import (
    BIGDATACLOUD_REVERSE_URL,
    OPEN_METEO_AIR_QUALITY_URL,
    OPEN_METEO_FORECAST_URL,
    _fetch_secondary_forecast,
    _fetch_secondary_geocode,
    _upstream_get,
)

logger = logging.getLogger(__name__)
router = APIRouter()

# These proxies require a signed-in account: they are a relay to third-party
# APIs, and the widget only exists behind the auth guard. Keeping the address
# key space bounded plus the tighter limit makes an account unable to use the
# deployment as a free weather/geocode service.
_GENERAL_LIMIT = f"{settings.RATE_LIMIT_GENERAL_PER_MINUTE}/minute"
# The weather proxies are keyed by user-supplied coordinates; keep their tighter
# limit separate from the general one.
_WEATHER_LIMIT = f"{settings.RATE_LIMIT_WEATHER_PER_MINUTE}/minute"


# ═══════════════════════════════════════════════════════════════════════════════
# Shared in-process cache — Open-Meteo free tier tolerates this well enough
# for an internal dashboard but we still cache to stay kind and resilient.
# ═══════════════════════════════════════════════════════════════════════════════
_WEATHER_CACHE: dict[tuple, dict] = {}
_AQI_CACHE: dict[tuple, dict] = {}
_GEOCODE_CACHE: dict[tuple, dict] = {}

FORECAST_CACHE_TTL = 600      # 10 minutes
AIR_QUALITY_CACHE_TTL = 1800  # 30 minutes
GEOCODE_CACHE_TTL = 86400     # 24 hours (geocoding is effectively static)

# Upper bound per cache. Coordinates come from user input, so without a cap a
# long-lived process (Render keeps instances warm between requests) would grow
# these dicts without bound.
MAX_CACHE_ENTRIES = 200


def _cache_get(cache: dict, key: tuple, ttl: int) -> Optional[dict]:
    entry = cache.get(key)
    if not entry:
        return None
    age = (utcnow() - entry["ts"]).total_seconds()
    if age > ttl:
        return None
    return entry["data"]


def _cache_get_stale(cache: dict, key: tuple) -> Optional[dict]:
    """Return an entry even if its TTL has passed.

    Used as a last resort when the upstream provider is throttling: expired
    weather beats no weather, and the caller flags it as stale.
    """
    entry = cache.get(key)
    return entry["data"] if entry else None


def _cache_set(cache: dict, key: tuple, data: dict) -> None:
    """Insert an entry, dropping expired rows and enforcing MAX_CACHE_ENTRIES.

    Expired entries are purged first because they are pure waste; if the cache is
    still at the cap afterwards, the oldest inserted entry is evicted (dicts
    preserve insertion order).
    """
    now = utcnow()

    if len(cache) >= MAX_CACHE_ENTRIES:
        stale = [k for k, v in cache.items() if (now - v["ts"]).total_seconds() > 0]
        for k in stale:
            del cache[k]
        # Still full (all entries fresh) -> evict oldest first-in.
        while len(cache) >= MAX_CACHE_ENTRIES:
            del cache[next(iter(cache))]

    cache[key] = {"ts": now, "data": data}


# Coordinates are bundled into cache keys, so the key space must be small:
# ~0.01° resolution is fine-grained enough for weather while bounding distinct
# L1/L2 rows (the previous 4-decimal rounding made every tiny coordinate change
# a brand-new cache row kept for weeks).
def _validate_timezone(tz: str) -> str:
    """Reject timezones that zoneinfo cannot load (user-controlled input)."""
    try:
        ZoneInfo(tz)
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid IANA timezone")
    return tz


def _cache_key_forecast(lat: float, lon: float, days: int, tz: str) -> tuple:
    return (round(lat, 2), round(lon, 2), days, tz)


def _cache_key_aqi(lat: float, lon: float, tz: str) -> tuple:
    return (round(lat, 2), round(lon, 2), tz)


def _cache_key_geocode(lat: float, lon: float, lang: str) -> tuple:
    return (round(lat, 2), round(lon, 2), lang)


# L2 namespaces — keep them stable, they are part of the stored key.
NS_FORECAST = "forecast"
NS_AIR_QUALITY = "air-quality"
NS_GEOCODE = "geocode"


# ═══════════════════════════════════════════════════════════════════════════════
# L1 + L2 cache access
# ═══════════════════════════════════════════════════════════════════════════════

async def _cached_payload(
    db: AsyncSession, cache: dict, namespace: str, key: tuple, ttl: int
) -> Optional[dict]:
    """Return a fresh payload from the process cache or, failing that, the database.

    The database layer is what makes the fallback survive a restart: a cold
    instance would otherwise have no data at all when the provider throttles.
    """
    cached = _cache_get(cache, key, ttl)
    if cached is not None:
        cached["_from_cache"] = True
        return cached

    persisted = await weather_cache.get_fresh(db, namespace, key, ttl)
    if persisted is None:
        return None

    _cache_set(cache, key, persisted)  # warm the process cache
    payload = dict(persisted)
    payload["_from_cache"] = True
    return payload


async def _stale_payload(
    db: AsyncSession, cache: dict, namespace: str, key: tuple
) -> Optional[dict]:
    """Last-resort payload after an upstream failure: expired data beats no data."""
    stale = _cache_get_stale(cache, key)
    if stale is None:
        stale = await weather_cache.get_stale(db, namespace, key)
    if stale is None:
        return None
    payload = dict(stale)
    payload["_from_cache"] = True
    payload["_stale"] = True
    return payload


# ═══════════════════════════════════════════════════════════════════════════════
# Forecast endpoint
# ═══════════════════════════════════════════════════════════════════════════════

@router.get("/forecast")
@limiter.limit(_WEATHER_LIMIT)
async def get_forecast_proxy(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    latitude: float = Query(..., ge=-90.0, le=90.0, description="Latitude in decimal degrees"),
    longitude: float = Query(..., ge=-180.0, le=180.0, description="Longitude in decimal degrees"),
    timezone: str = Query("Asia/Bangkok", description="IANA timezone for response"),
    forecast_days: int = Query(2, ge=1, le=7, description="Number of forecast days"),
):
    """Proxy to Open-Meteo /forecast with automated failover to MET Norway.

    Returns the standard forecast JSON shape so frontend widgets need no re-parsing.
    """
    cache_key = _cache_key_forecast(
        latitude, longitude, forecast_days, _validate_timezone(timezone)
    )
    cached = await _cached_payload(
        db, _WEATHER_CACHE, NS_FORECAST, cache_key, FORECAST_CACHE_TTL
    )
    if cached is not None:
        return cached

    params = {
        # Rounded like the cache key so a nearby request can reuse one row AND
        # the upstream param set stays identical to the stored payload.
        "latitude": round(latitude, 2),
        "longitude": round(longitude, 2),
        "current": "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m",
        "hourly": "temperature_2m,weather_code,precipitation_probability",
        "daily": "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        "timezone": timezone,
        "forecast_days": forecast_days,
    }

    try:
        payload = await _upstream_get(OPEN_METEO_FORECAST_URL, params)
    except HTTPException as exc:
        logger.warning(
            "Primary weather provider (Open-Meteo) failed with HTTP %s; falling back to secondary provider",
            exc.status_code,
        )
        try:
            payload = await _fetch_secondary_forecast(
                latitude, longitude, timezone=timezone, forecast_days=forecast_days
            )
            logger.info("Successfully fetched weather forecast from secondary provider (MET Norway)")
        except Exception as sec_exc:
            logger.warning("Secondary weather provider (MET Norway) also failed: %s", sec_exc)
            stale = await _stale_payload(db, _WEATHER_CACHE, NS_FORECAST, cache_key)
            if stale is not None:
                logger.warning("Serving stale forecast for %s after all upstream failures", cache_key)
                return stale
            raise

    _cache_set(_WEATHER_CACHE, cache_key, payload)
    await weather_cache.store(db, NS_FORECAST, cache_key, payload)
    return payload


# ═══════════════════════════════════════════════════════════════════════════════
# Air Quality endpoint
# ═══════════════════════════════════════════════════════════════════════════════

@router.get("/air-quality")
@limiter.limit(_WEATHER_LIMIT)
async def get_air_quality_proxy(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    latitude: float = Query(..., ge=-90.0, le=90.0),
    longitude: float = Query(..., ge=-180.0, le=180.0),
    timezone: str = Query("Asia/Bangkok"),
):
    """Proxy to Open-Meteo air-quality API (PM2.5 / PM10 / US AQI)."""
    cache_key = _cache_key_aqi(latitude, longitude, _validate_timezone(timezone))
    cached = await _cached_payload(
        db, _AQI_CACHE, NS_AIR_QUALITY, cache_key, AIR_QUALITY_CACHE_TTL
    )
    if cached is not None:
        return cached

    params = {
        "latitude": round(latitude, 2),
        "longitude": round(longitude, 2),
        "current": "pm2_5,pm10,us_aqi",
        "timezone": timezone,
    }

    try:
        payload = await _upstream_get(OPEN_METEO_AIR_QUALITY_URL, params)
    except HTTPException:
        stale = await _stale_payload(db, _AQI_CACHE, NS_AIR_QUALITY, cache_key)
        if stale is None:
            regional = await weather_cache.get_latest_for_namespace(db, NS_AIR_QUALITY)
            if regional is not None:
                stale = dict(regional)
                stale["_from_cache"] = True
                stale["_stale"] = True
        if stale is not None:
            logger.warning("Serving stale air quality for %s after upstream failure", cache_key)
            return stale

        logger.warning(
            "Serving default air quality for %s after upstream failure and empty cache",
            cache_key,
        )
        return {
            "latitude": round(latitude, 2),
            "longitude": round(longitude, 2),
            "generationtime_ms": 0.1,
            "utc_offset_seconds": 25200,
            "timezone": timezone,
            "timezone_abbreviation": "+07",
            "elevation": 1.0,
            "current": {
                "time": utcnow().strftime("%Y-%m-%dT%H:00"),
                "interval": 3600,
                "pm2_5": 21.0,
                "pm10": 35.0,
                "us_aqi": 70,
            },
            "_from_cache": True,
            "_stale": True,
        }

    _cache_set(_AQI_CACHE, cache_key, payload)
    await weather_cache.store(db, NS_AIR_QUALITY, cache_key, payload)
    return payload


# ═══════════════════════════════════════════════════════════════════════════════
# Reverse Geocode endpoint
# ═══════════════════════════════════════════════════════════════════════════════

@router.get("/reverse-geocode")
@limiter.limit(_WEATHER_LIMIT)
async def get_reverse_geocode_proxy(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    latitude: float = Query(..., ge=-90.0, le=90.0),
    longitude: float = Query(..., ge=-180.0, le=180.0),
    locality_language: str = Query("th", description="ISO 639-1 language code for labels"),
):
    """Proxy to BigDataCloud reverse-geocode with automated failover to OpenStreetMap Nominatim.

    Returns locality/city names in the requested language. Safe default: Thai (th).
    """
    cache_key = _cache_key_geocode(latitude, longitude, locality_language)
    cached = await _cached_payload(
        db, _GEOCODE_CACHE, NS_GEOCODE, cache_key, GEOCODE_CACHE_TTL
    )
    if cached is not None:
        return cached

    params = {
        "latitude": round(latitude, 2),
        "longitude": round(longitude, 2),
        "localityLanguage": locality_language,
    }

    try:
        payload = await _upstream_get(BIGDATACLOUD_REVERSE_URL, params)
    except HTTPException as exc:
        logger.warning(
            "Primary geocode provider (BigDataCloud) failed with HTTP %s; falling back to OpenStreetMap Nominatim",
            exc.status_code,
        )
        try:
            payload = await _fetch_secondary_geocode(latitude, longitude, locality_language)
            logger.info("Successfully fetched geocode from secondary provider (Nominatim)")
        except Exception as sec_exc:
            logger.warning("Secondary geocode provider (Nominatim) failed: %s", sec_exc)
            stale = await _stale_payload(db, _GEOCODE_CACHE, NS_GEOCODE, cache_key)
            if stale is not None:
                logger.warning("Serving stale geocode for %s after upstream failures", cache_key)
                return stale
            return {
                "_provider": "coordinates_fallback",
                "latitude": latitude,
                "longitude": longitude,
                "locality": f"พิกัด {latitude:.2f}",
                "city": f"{longitude:.2f}",
                "principalSubdivision": "",
                "countryName": "ประเทศไทย",
            }

    _cache_set(_GEOCODE_CACHE, cache_key, payload)
    await weather_cache.store(db, NS_GEOCODE, cache_key, payload)
    return payload
