"""Upstream weather / geocode providers and their HTTP resilience helpers.

Everything in this module talks to a third-party service: Open-Meteo (forecast
+ air quality), MET Norway (forecast failover), BigDataCloud (reverse geocode)
and OpenStreetMap Nominatim (geocode failover). The endpoint module keeps the
public routes, rate limits and L1/L2 caching flow; this module owns the wire
calls, retries and provider-shape conversion so provider changes stay here.
"""

import asyncio
import datetime
import logging
import math
from typing import Optional
from zoneinfo import ZoneInfo

import httpx
from fastapi import HTTPException

logger = logging.getLogger(__name__)

# ═══════════════════════════════════════════════════════════════════════════════
# Upstream provider URLs
# ═══════════════════════════════════════════════════════════════════════════════
OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
BIGDATACLOUD_REVERSE_URL = "https://api.bigdatacloud.net/data/reverse-geocode-client"

# Secondary forecast provider (MET Norway / api.met.no)
# Free, open, global forecast used when Open-Meteo throttles Render's shared IP.
MET_NORWAY_FORECAST_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
MET_NORWAY_HEADERS = {
    "User-Agent": "ARTWorkspace/1.0 (https://github.com/project-art)",
}

# Secondary reverse-geocode provider (OpenStreetMap Nominatim)
# Open, accurate address lookup used when BigDataCloud throttles or fails.
NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
NOMINATIM_HEADERS = {
    "User-Agent": "ARTWorkspace/1.0 (https://github.com/project-art)",
}


# ═══════════════════════════════════════════════════════════════════════════════
# HTTP helpers
# ═══════════════════════════════════════════════════════════════════════════════

# Upstream providers throttle per-IP. Render instances share egress IPs, so a
# 429 here is routine rather than exceptional — back off and retry before giving
# up, and let the caller fall back to stale cache.
RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
RETRY_DELAYS = (0.6, 1.8)
MAX_RETRY_AFTER_SECONDS = 5.0


def _retry_delay(attempt: int, response: httpx.Response | None) -> Optional[float]:
    """Seconds to wait before the next attempt, or ``None`` to stop retrying.

    A provider that answers 429 knows how long its window lasts; ignoring
    ``Retry-After`` and retrying on our own schedule just spends another request
    inside the same window, which is what turns a throttle into a cascade. If the
    window is longer than this request can afford to wait, we stop rather than
    fire a request we already know will be refused — the caller then falls back to
    stale cache instead of a hard 502.
    """
    fallback = RETRY_DELAYS[min(attempt, len(RETRY_DELAYS) - 1)]
    if response is None:
        return fallback

    raw = response.headers.get("Retry-After")
    if raw is None:
        return fallback
    try:
        seconds = float(raw)
    except ValueError:
        # HTTP-date form: cannot be honoured inside this request, keep our own schedule.
        return fallback
    if seconds > MAX_RETRY_AFTER_SECONDS:
        return None
    if seconds < 0:
        return fallback
    return seconds


async def _upstream_get(
    url: str,
    params: dict,
    timeout_seconds: float = 10.0,
    retries: int = 2,
    headers: Optional[dict] = None,
) -> dict:
    """GET an upstream provider, retrying throttled/transient failures.

    Raises 502 (or 504 on timeout) once retries are exhausted.
    """
    last_response: httpx.Response | None = None

    for attempt in range(retries + 1):
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(timeout_seconds, connect=5.0),
                follow_redirects=True,
            ) as client:
                get_kwargs: dict = {}
                if headers:
                    get_kwargs["headers"] = headers
                response = await client.get(url, params=params, **get_kwargs)
        except httpx.TimeoutException as exc:
            logger.warning("Upstream %s timeout: %s", url, exc)
            raise HTTPException(status_code=504, detail="Weather provider timed out")
        except httpx.HTTPError as exc:
            logger.warning("Upstream %s HTTP error: %s", url, exc)
            raise HTTPException(status_code=502, detail="Weather provider unreachable")

        last_response = response
        if response.status_code not in RETRY_STATUSES:
            break

        if attempt < retries:
            delay = _retry_delay(attempt, response)
            if delay is None:
                logger.warning(
                    "Upstream %s Retry-After exceeds %.0fs; not retrying a request we know will be refused",
                    url,
                    MAX_RETRY_AFTER_SECONDS,
                )
                break
            logger.warning(
                "Upstream %s returned HTTP %s; retry %d/%d in %.1fs",
                url,
                response.status_code,
                attempt + 1,
                retries,
                delay,
            )
            await asyncio.sleep(delay)

    # `response` is bound by the loop above on every path that reaches here.
    assert last_response is not None
    response = last_response

    if response.status_code != 200:
        logger.warning(
            "Upstream %s returned HTTP %s: %s",
            url,
            response.status_code,
            response.text[:200],
        )
        raise HTTPException(
            status_code=502,
            detail=f"Upstream provider returned HTTP {response.status_code}",
        )

    try:
        return response.json()
    except ValueError as exc:
        logger.warning("Upstream %s returned invalid JSON: %s", url, exc)
        raise HTTPException(status_code=502, detail="Weather provider returned invalid JSON")


# ═══════════════════════════════════════════════════════════════════════════════
# Secondary Provider (MET Norway) Helpers
# ═══════════════════════════════════════════════════════════════════════════════


def _symbol_to_wmo(symbol: str) -> int:
    """Map MET Norway symbol_code string to standard WMO code."""
    base = symbol.split("_")[0]
    mapping = {
        "clearsky": 0,
        "fair": 1,
        "partlycloudy": 2,
        "cloudy": 3,
        "fog": 45,
        "lightrain": 51,
        "lightrainshowers": 51,
        "rain": 61,
        "rainshowers": 61,
        "heavyrain": 81,
        "heavyrainshowers": 81,
        "lightsleet": 68,
        "lightsleetshowers": 68,
        "sleet": 68,
        "sleetshowers": 68,
        "heavysleet": 68,
        "heavysleetshowers": 68,
        "lightsnow": 71,
        "lightsnowshowers": 71,
        "snow": 71,
        "snowshowers": 71,
        "heavysnow": 85,
        "heavysnowshowers": 85,
        "lightrainandthunder": 95,
        "rainandthunder": 95,
        "heavyrainandthunder": 95,
        "lightrainshowersandthunder": 95,
        "rainshowersandthunder": 95,
        "heavyrainshowersandthunder": 95,
        "lightsleetandthunder": 95,
        "sleetandthunder": 95,
        "heavysleetandthunder": 95,
        "lightsnowandthunder": 95,
        "snowandthunder": 95,
        "heavysnowandthunder": 95,
    }
    return mapping.get(base, 2)


def _calc_apparent_temp(temp: float, rh: float, wind_speed_kmh: float) -> float:
    """Steadman apparent temperature / heat index approximation."""
    try:
        e = (rh / 100.0) * 6.105 * math.exp((17.27 * temp) / (237.7 + temp))
        ws_ms = wind_speed_kmh / 3.6
        return round(temp + 0.33 * e - 0.70 * ws_ms - 4.0, 1)
    except Exception:
        return temp


def _calc_rain_prob(precip_mm: float, symbol: str) -> int:
    """Derive estimated rain probability % from precipitation amount or symbol."""
    if precip_mm >= 5.0:
        return 85
    elif precip_mm >= 2.0:
        return 70
    elif precip_mm >= 0.5:
        return 50
    elif precip_mm > 0.0:
        return 30
    elif "rain" in symbol:
        return 40
    elif "drizzle" in symbol:
        return 25
    return 0


def _convert_met_norway_to_open_meteo(
    data: dict,
    latitude: float,
    longitude: float,
    timezone_str: str = "Asia/Bangkok",
    forecast_days: int = 2,
) -> dict:
    """Convert MET Norway GeoJSON timeseries into the Open-Meteo response shape."""
    timeseries = data.get("properties", {}).get("timeseries", [])
    if not timeseries:
        raise ValueError("MET Norway returned empty timeseries")

    try:
        tz = ZoneInfo(timezone_str)
    except Exception:
        tz = ZoneInfo("Asia/Bangkok")

    now_local = datetime.datetime.now(tz)
    first = timeseries[0]
    instant = first.get("data", {}).get("instant", {}).get("details", {})
    n1 = first.get("data", {}).get("next_1_hours", {})
    symbol = n1.get("summary", {}).get("symbol_code", "partlycloudy_day")
    w_code = _symbol_to_wmo(symbol)
    temp = instant.get("air_temperature", 28.0)
    rh = instant.get("relative_humidity", 60.0)
    ws_kmh = round(instant.get("wind_speed", 0.0) * 3.6, 1)
    app_temp = _calc_apparent_temp(temp, rh, ws_kmh)

    hourly_time: list[str] = []
    hourly_temp: list[float] = []
    hourly_code: list[int] = []
    hourly_rain: list[int] = []
    daily_temps: dict[str, list[float]] = {}
    daily_rains: dict[str, list[int]] = {}

    max_hours = forecast_days * 24

    for item in timeseries:
        utc_raw = item.get("time", "")
        if not utc_raw:
            continue
        try:
            utc_str = utc_raw.replace("Z", "+00:00")
            dt_local = datetime.datetime.fromisoformat(utc_str).astimezone(tz)
        except Exception:
            continue

        date_key = dt_local.strftime("%Y-%m-%d")
        time_key = dt_local.strftime("%Y-%m-%dT%H:00")

        dtl = item.get("data", {}).get("instant", {}).get("details", {})
        t_val = dtl.get("air_temperature")
        if t_val is None:
            continue

        n_1 = item.get("data", {}).get("next_1_hours", {})
        n_6 = item.get("data", {}).get("next_6_hours", {})
        sym = (
            n_1.get("summary", {}).get("symbol_code")
            or n_6.get("summary", {}).get("symbol_code")
            or "partlycloudy_day"
        )
        code = _symbol_to_wmo(sym)
        precip = (
            n_1.get("details", {}).get("precipitation_amount")
            or n_6.get("details", {}).get("precipitation_amount")
            or 0.0
        )
        r_prob = _calc_rain_prob(precip, sym)

        if len(hourly_time) < max_hours:
            hourly_time.append(time_key)
            hourly_temp.append(t_val)
            hourly_code.append(code)
            hourly_rain.append(r_prob)

        daily_temps.setdefault(date_key, []).append(t_val)
        daily_rains.setdefault(date_key, []).append(r_prob)

    sorted_dates = sorted(daily_temps.keys())[:forecast_days]
    daily_max = [max(daily_temps[d]) for d in sorted_dates]
    daily_min = [min(daily_temps[d]) for d in sorted_dates]
    daily_rain_max = [max(daily_rains[d]) for d in sorted_dates]

    return {
        "_provider": "met_norway",
        "latitude": latitude,
        "longitude": longitude,
        "timezone": timezone_str,
        "current": {
            "time": now_local.strftime("%Y-%m-%dT%H:%M"),
            "temperature_2m": temp,
            "relative_humidity_2m": rh,
            "apparent_temperature": app_temp,
            "weather_code": w_code,
            "wind_speed_10m": ws_kmh,
        },
        "hourly": {
            "time": hourly_time,
            "temperature_2m": hourly_temp,
            "weather_code": hourly_code,
            "precipitation_probability": hourly_rain,
        },
        "daily": {
            "time": sorted_dates,
            "temperature_2m_max": daily_max,
            "temperature_2m_min": daily_min,
            "precipitation_probability_max": daily_rain_max,
        },
    }


async def _fetch_secondary_forecast(
    latitude: float,
    longitude: float,
    timezone: str = "Asia/Bangkok",
    forecast_days: int = 2,
) -> dict:
    """Fetch forecast from MET Norway (api.met.no) and adapt to the Open-Meteo response shape."""
    params = {"lat": round(latitude, 2), "lon": round(longitude, 2)}
    raw_data = await _upstream_get(
        MET_NORWAY_FORECAST_URL,
        params=params,
        headers=MET_NORWAY_HEADERS,
        retries=1,
    )
    return _convert_met_norway_to_open_meteo(
        raw_data,
        latitude=latitude,
        longitude=longitude,
        timezone_str=timezone,
        forecast_days=forecast_days,
    )


async def _fetch_secondary_geocode(
    latitude: float,
    longitude: float,
    locality_language: str = "th",
) -> dict:
    """Fetch reverse geocoding from OpenStreetMap Nominatim when BigDataCloud fails."""
    params = {
        "lat": round(latitude, 2),
        "lon": round(longitude, 2),
        "format": "json",
        "accept-language": locality_language,
    }
    raw = await _upstream_get(
        NOMINATIM_REVERSE_URL,
        params=params,
        headers=NOMINATIM_HEADERS,
        retries=1,
    )
    addr = raw.get("address", {})
    locality = (
        addr.get("suburb")
        or addr.get("city_district")
        or addr.get("district")
        or addr.get("county")
        or addr.get("town")
        or ""
    )
    city = addr.get("city") or addr.get("province") or addr.get("state") or ""
    province = addr.get("province") or addr.get("state") or ""
    country = addr.get("country") or "ประเทศไทย"

    return {
        "_provider": "nominatim",
        "latitude": latitude,
        "longitude": longitude,
        "locality": locality,
        "city": city,
        "principalSubdivision": province,
        "countryName": country,
    }
