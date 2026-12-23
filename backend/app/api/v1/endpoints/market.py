# -*- coding: utf-8 -*-
"""Market summary proxy for the dashboard widget.

The browser must not call these providers directly: it would leak the user's IP
to three third parties, trip CORS, and let any page in the app hammer them. The
proxy keeps one short-lived cache per source so a busy dashboard costs the
upstreams one request per TTL window instead of one per viewer.

Each source is fetched independently. When one provider is down the other two
still render — the failing block comes back as ``null`` (or as its last known
value, flagged ``is_stale``), never as a whole-endpoint error.

Upstream HTTP calls and provider-shape conversion live in
``app.services.market_provider``; this module keeps the routes, rate limits,
response models and the TTL cache flow.
"""

import asyncio
import logging
from datetime import datetime
from typing import Any, Awaitable, Callable, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_user
from app.core.config import settings
from app.core.rate_limit import limiter
from app.core.utils import utcnow
from app.models.user import User
from app.services.market_provider import (
    CANDLE_INTERVALS,
    CANDLE_SYMBOLS,
    MAX_QUOTE_SYMBOLS,
    QuoteItem,
    _fetch_candles,
    _fetch_currency,
    _fetch_currency_ecb,
    _fetch_gold,
    _fetch_gold_futures,
    _fetch_quote,
    _fetch_set_index,
)

logger = logging.getLogger(__name__)
router = APIRouter()

_GENERAL_LIMIT = f"{settings.RATE_LIMIT_GENERAL_PER_MINUTE}/minute"

# TTLs follow how often each source actually moves: the exchange-rate feed is
# daily, gold is quoted a handful of times a day, and the index changes only
# while the market is open.
CURRENCY_TTL = 6 * 3600
GOLD_TTL = 10 * 60
SET_TTL = 5 * 60
CANDLE_TTL = 10 * 60

# Each source is fetched independently, but the card waits for the slowest one.
# A provider that hangs (the Thai gold API does, from some networks) used to
# hold /market/summary for its full 10s timeout on every refresh; past this
# limit the block falls back to its cached value instead.
SOURCE_TIMEOUT = 6.0

# key -> (fetched_at, payload)
_CACHE: dict[str, tuple[datetime, dict[str, Any]]] = {}


# ═══════════════════════════════════════════════════════════════════════════════
# Cache
# ═══════════════════════════════════════════════════════════════════════════════
async def _cached(
    key: str,
    ttl: int,
    loader: Callable[[], Awaitable[dict[str, Any]]],
    timeout: float = SOURCE_TIMEOUT,
) -> tuple[Optional[dict[str, Any]], bool]:
    """Return ``(payload, is_stale)`` for one source.

    A fresh entry is served as-is. On expiry the loader runs; if it fails, the
    previous payload is served with ``is_stale=True`` so the widget keeps
    showing yesterday's price instead of an empty card.
    """
    entry = _CACHE.get(key)
    if entry and (utcnow() - entry[0]).total_seconds() <= ttl:
        return entry[1], False

    try:
        payload = await asyncio.wait_for(loader(), timeout)
    except Exception as exc:  # noqa: BLE001 - a dead provider is data, not a crash
        # One line, not a traceback: these public upstreams time out routinely
        # from some networks, and a full stack dump per source per refresh
        # buried every real error in the log.
        logger.warning(
            "market source %s unavailable: %s", key, str(exc) or type(exc).__name__
        )
        if entry:
            return entry[1], True
        return None, False

    _CACHE[key] = (utcnow(), payload)
    return payload, False


def reset_cache() -> None:
    """Drop every cached payload (used by tests and after a config change)."""
    _CACHE.clear()


# ═══════════════════════════════════════════════════════════════════════════════
# Response models
# ═══════════════════════════════════════════════════════════════════════════════
class CurrencyRate(BaseModel):
    code: str
    name: str
    unit: int
    thb: float = Field(..., description="บาทต่อ 1 หน่วย (หรือต่อ `unit` หน่วย)")


class CurrencyBlock(BaseModel):
    id: str = "frankfurter"
    source: str
    updated_at: Optional[str] = None
    rates: list[CurrencyRate]


class GoldBlock(BaseModel):
    id: str = "thai_gold"
    source: str
    market: Optional[str] = None
    updated_at: Optional[str] = None
    buy: Optional[float] = None
    sell: Optional[float] = None
    value: Optional[float] = None
    change: Optional[float] = None
    change_percent: Optional[float] = None
    currency: Optional[str] = None


class SetIndexBlock(BaseModel):
    source: str
    updated_at: Optional[str] = None
    value: float
    change: float
    change_percent: float


class MarketSummary(BaseModel):
    """Any block may be ``null``: a provider that is down must not fail the rest."""

    currency: Optional[CurrencyBlock] = None
    currency_sources: list[CurrencyBlock] = Field(default_factory=list)
    gold: Optional[GoldBlock] = None
    gold_sources: list[GoldBlock] = Field(default_factory=list)
    set_index: Optional[SetIndexBlock] = None
    fetched_at: datetime
    is_stale: bool = False


class CandlePoint(BaseModel):
    t: datetime
    o: float
    h: float
    l: float
    c: float


class CandleSeries(BaseModel):
    symbol: str
    label: str
    interval: str
    source: str = "Yahoo Finance"
    updated_at: Optional[str] = None
    points: list[CandlePoint] = Field(default_factory=list)


# ═══════════════════════════════════════════════════════════════════════════════
# Endpoints
# ═══════════════════════════════════════════════════════════════════════════════
@router.get("/quotes", response_model=list[QuoteItem])
@limiter.limit(_GENERAL_LIMIT)
async def market_quotes(
    request: Request,
    symbols: str = Query(..., max_length=400),
    current_user: User = Depends(get_current_user),
):
    """Quotes for the watchlist widget. Unknown symbols are simply omitted."""
    wanted: list[str] = []
    for raw in symbols.split(","):
        symbol = raw.strip().upper()
        if symbol and symbol not in wanted:
            wanted.append(symbol)
    wanted = wanted[:MAX_QUOTE_SYMBOLS]

    quotes = await asyncio.gather(*(_fetch_quote(s) for s in wanted), return_exceptions=True)
    return [quote for quote in quotes if isinstance(quote, QuoteItem)]


@router.get("/candles", response_model=CandleSeries)
@limiter.limit(_GENERAL_LIMIT)
async def market_candles(
    request: Request,
    symbol: str = Query(..., max_length=12),
    interval: str = Query("1d", max_length=4),
    current_user: User = Depends(get_current_user),
):
    """OHLC bars for the dashboard's candlestick chart.

    Authenticated like the summary endpoint: this is a proxy to a public API and
    should not become an open relay. An unknown symbol is a 404, not a fetch of
    whatever the caller typed.
    """
    key = symbol.strip()
    if key not in CANDLE_SYMBOLS:
        raise HTTPException(status_code=404, detail="ไม่พบสินทรัพย์กราฟที่เลือก")
    chosen = interval if interval in CANDLE_INTERVALS else "1d"

    payload, _stale = await _cached(
        f"candles:{key}:{chosen}",
        CANDLE_TTL,
        lambda: _fetch_candles(key, chosen),
    )
    if not payload:
        raise HTTPException(status_code=503, detail="ดึงข้อมูลกราฟไม่สำเร็จ")
    return CandleSeries(**payload)


@router.get("/summary", response_model=MarketSummary)
@limiter.limit(_GENERAL_LIMIT)
async def market_summary(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    """Exchange rates, Thai gold price and the SET index in one response.

    Authenticated on purpose: the widget only renders inside the dashboard, and
    requiring a session keeps this from being an open relay to three providers.
    """
    (
        (frankfurter, frankfurter_stale),
        (ecb, ecb_stale),
        (thai_gold, thai_gold_stale),
        (comex_gold, comex_gold_stale),
        (set_index, set_stale),
    ) = await asyncio.gather(
        _cached("currency:frankfurter", CURRENCY_TTL, _fetch_currency),
        _cached("currency:ecb", CURRENCY_TTL, _fetch_currency_ecb),
        _cached("gold:thai_gold", GOLD_TTL, _fetch_gold),
        _cached("gold:comex", SET_TTL, _fetch_gold_futures),
        _cached("set", SET_TTL, _fetch_set_index),
    )

    currency_sources = [
        CurrencyBlock(**source)
        for source in (frankfurter, ecb)
        if source
    ]
    gold_sources = [
        GoldBlock(**source) for source in (thai_gold, comex_gold) if source
    ]

    return MarketSummary(
        # Keep the original primary fields for compatibility with older clients.
        currency=currency_sources[0] if currency_sources else None,
        currency_sources=currency_sources,
        gold=gold_sources[0] if gold_sources else None,
        gold_sources=gold_sources,
        set_index=SetIndexBlock(**set_index) if set_index else None,
        fetched_at=utcnow(),
        is_stale=any(
            (frankfurter_stale, ecb_stale, thai_gold_stale, comex_gold_stale, set_stale)
        ),
    )
