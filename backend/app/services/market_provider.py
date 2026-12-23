"""Upstream market providers (FX, gold, SET index, watchlist quotes, candles).

Everything in this module talks to a third-party service: Frankfurter (ECB
reference rates), the Thai Gold Traders Association feed, and Yahoo Finance
(COMEX futures, SET index, watchlist quotes and OHLC candles). The endpoint
module keeps the public routes, rate limits, response models and the TTL cache
flow; this module owns the wire calls and provider-shape conversion so provider
changes stay here.
"""

import logging
from datetime import datetime
from typing import Any, Optional
from urllib.parse import quote
from zoneinfo import ZoneInfo

import httpx
from pydantic import BaseModel

logger = logging.getLogger(__name__)

# ═══════════════════════════════════════════════════════════════════════════════
# Upstream provider URLs (all public, no API key)
# ═══════════════════════════════════════════════════════════════════════════════
FRANKFURTER_URL = "https://api.frankfurter.dev/v2/rates"
GOLD_URL = "https://api.chnwt.dev/thai-gold-api/latest"
GOLD_FUTURES_URL = "https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=1d&range=5d"
SET_INDEX_URL = "https://query1.finance.yahoo.com/v8/finance/chart/%5ESET.BK?interval=1d&range=5d"
SET_HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; ARTWorkspace/1.0)"}

# Codes shown on the widget, with the unit each is quoted in. The yen is quoted
# per 100 so the number stays in a readable range, like a bank board.
CURRENCIES: tuple[tuple[str, str, int], ...] = (
    ("USD", "ดอลลาร์สหรัฐ", 1),
    ("EUR", "ยูโร", 1),
    ("GBP", "ปอนด์อังกฤษ", 1),
    ("CNY", "หยวนจีน", 1),
    ("JPY", "เยนญี่ปุ่น", 100),
)

BANGKOK = ZoneInfo("Asia/Bangkok")


# ═══════════════════════════════════════════════════════════════════════════════
# Currency + gold + SET index
# ═══════════════════════════════════════════════════════════════════════════════
def _currency_rows(rates: dict[str, Any]) -> list[dict[str, Any]]:
    """Convert provider THB→foreign quotes to the dashboard's baht units."""
    rows: list[dict[str, Any]] = []
    for code, name, unit in CURRENCIES:
        rate = rates.get(code)
        if rate:
            rows.append(
                {
                    "code": code,
                    "name": name,
                    "unit": unit,
                    "thb": round(unit / float(rate), 2),
                }
            )
    if not rows:
        raise ValueError("no supported currency rates in the payload")
    return rows


async def _fetch_frankfurter(provider: str | None = None) -> dict[str, Any]:
    """Daily blended or ECB-only central-bank reference rates."""
    params = {
        "base": "THB",
        "quotes": ",".join(code for code, _, _ in CURRENCIES),
    }
    if provider:
        params["providers"] = provider

    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(FRANKFURTER_URL, params=params)
        response.raise_for_status()
        body = response.json()

    rates: dict[str, float] = {}
    updated_at = None
    for row in body:
        if isinstance(row, dict) and row.get("quote") and row.get("rate"):
            rates[row["quote"]] = float(row["rate"])
            updated_at = max(updated_at or "", str(row.get("date") or "")) or None

    return {
        "id": "ecb" if provider == "ecb" else "frankfurter",
        "source": "Frankfurter · ECB" if provider == "ecb" else "Frankfurter · blended central-bank rates",
        "updated_at": updated_at,
        "rates": _currency_rows(rates),
    }


async def _fetch_currency() -> dict[str, Any]:
    return await _fetch_frankfurter()


async def _fetch_currency_ecb() -> dict[str, Any]:
    return await _fetch_frankfurter("ecb")


async def _fetch_gold() -> dict[str, Any]:
    """Gold bar (96.5%) buy/sell price per one baht-weight."""
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(GOLD_URL)
        response.raise_for_status()
        body = response.json()

    bar = (body.get("response") or {}).get("price", {}).get("gold_bar") or {}
    buy = float(str(bar.get("buy", "")).replace(",", ""))
    sell = float(str(bar.get("sell", "")).replace(",", ""))
    if buy <= 0 or sell <= 0:
        raise ValueError("gold payload has no usable price")

    update_date = (body.get("response") or {}).get("update_date") or ""
    update_time = (body.get("response") or {}).get("update_time") or ""
    return {
        "id": "thai_gold",
        "source": "สมาคมค้าทองคำ · ทองคำแท่ง 96.5%",
        "market": "ทองคำแท่งไทย 96.5% · บาททองคำ",
        "updated_at": " ".join(part for part in (update_date, update_time) if part).strip(),
        "buy": buy,
        "sell": sell,
    }


async def _fetch_gold_futures() -> dict[str, Any]:
    """COMEX gold futures quote; distinct from Thai retail bullion/spot gold."""
    async with httpx.AsyncClient(timeout=10, headers=SET_HEADERS) as client:
        response = await client.get(GOLD_FUTURES_URL)
        response.raise_for_status()
        body = response.json()

    result = (body.get("chart") or {}).get("result") or []
    if not result:
        raise ValueError("gold futures payload has no result")
    meta = result[0].get("meta") or {}
    value = float(meta["regularMarketPrice"])
    previous = float(meta.get("chartPreviousClose") or meta.get("previousClose") or value)
    change = value - previous
    market_time = meta.get("regularMarketTime")
    updated_at = (
        datetime.fromtimestamp(int(market_time), tz=BANGKOK).isoformat()
        if market_time
        else None
    )
    return {
        "id": "comex_gold",
        "source": "Yahoo Finance · COMEX Gold Futures (GC=F)",
        "market": "COMEX Gold Futures · USD/oz · อาจมีความล่าช้า",
        "updated_at": updated_at,
        "value": round(value, 2),
        "change": round(change, 2),
        "change_percent": round((change / previous * 100) if previous else 0.0, 2),
        "currency": meta.get("currency") or "USD",
    }


async def _fetch_set_index() -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=10, headers=SET_HEADERS) as client:
        response = await client.get(SET_INDEX_URL)
        response.raise_for_status()
        body = response.json()

    result = (body.get("chart") or {}).get("result") or []
    if not result:
        raise ValueError("SET payload has no result")
    meta = result[0].get("meta") or {}
    value = float(meta["regularMarketPrice"])

    previous = meta.get("chartPreviousClose") or meta.get("previousClose") or value
    previous = float(previous)
    change = value - previous
    percent = (change / previous * 100) if previous else 0.0

    updated_at: Optional[str] = None
    market_time = meta.get("regularMarketTime")
    if market_time:
        updated_at = datetime.fromtimestamp(int(market_time), tz=BANGKOK).isoformat()

    return {
        "source": "SET (Yahoo Finance)",
        "updated_at": updated_at,
        "value": round(value, 2),
        "change": round(change, 2),
        "change_percent": round(percent, 2),
    }


# ═══════════════════════════════════════════════════════════════════════════════
# Watchlist quotes
# ═══════════════════════════════════════════════════════════════════════════════
# One symbol = one upstream chart call, so the list is capped and every call is
# isolated: a delisted symbol must not blank out the whole widget.
QUOTE_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1d&range=5d"
MAX_QUOTE_SYMBOLS = 12


class QuoteItem(BaseModel):
    symbol: str
    price: Optional[float] = None
    change: Optional[float] = None
    change_percent: Optional[float] = None
    currency: Optional[str] = None
    name: Optional[str] = None


async def _fetch_quote(symbol: str) -> Optional[QuoteItem]:
    """Latest price + day change for one symbol, or ``None`` when unavailable."""
    try:
        async with httpx.AsyncClient(timeout=8, headers=SET_HEADERS) as client:
            response = await client.get(QUOTE_URL.format(symbol=quote(symbol, safe="")))
            response.raise_for_status()
            body = response.json()

        result = (body.get("chart") or {}).get("result") or []
        if not result:
            return None
        meta = result[0].get("meta") or {}
        price = meta.get("regularMarketPrice")
        if price is None:
            return None

        previous = meta.get("chartPreviousClose") or meta.get("previousClose") or price
        price = float(price)
        previous = float(previous)
        change = price - previous
        return QuoteItem(
            symbol=symbol,
            price=round(price, 4),
            change=round(change, 4),
            change_percent=round((change / previous * 100) if previous else 0.0, 2),
            currency=meta.get("currency"),
            name=meta.get("shortName") or meta.get("symbol"),
        )
    except Exception as exc:  # noqa: BLE001 - a bad symbol is data, not a crash
        logger.info("quote lookup failed for %s: %s", symbol, exc)
        return None


# ═══════════════════════════════════════════════════════════════════════════════
# Candles
# ═══════════════════════════════════════════════════════════════════════════════
# The chart used to be a TradingView embed, but that script is blocked on
# several Thai networks (ERR_CONNECTION_RESET), which left the card empty. The
# chart is drawn in-app instead, from Yahoo's OHLC payload for exactly the
# instruments this widget already tracks. The symbol set is a whitelist, so the
# proxy can never be bent into fetching an arbitrary upstream URL.
CANDLE_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval={interval}&range={range}"

# widget id -> (yahoo symbol, label)
CANDLE_SYMBOLS: dict[str, tuple[str, str]] = {
    "gold": ("GC=F", "ทองคำ COMEX · USD/oz"),
    "USD": ("THB=X", "ดอลลาร์สหรัฐ → บาท"),
    "EUR": ("EURTHB=X", "ยูโร → บาท"),
    "GBP": ("GBPTHB=X", "ปอนด์อังกฤษ → บาท"),
    "JPY": ("JPYTHB=X", "เยนญี่ปุ่น → บาท"),
}

# The upstream caps how far back each interval may reach.
CANDLE_INTERVALS: dict[str, str] = {
    "15m": "1mo",
    "60m": "3mo",
    "1d": "1y",
    "1wk": "5y",
}


async def _fetch_candles(symbol_id: str, interval: str) -> dict[str, Any]:
    """OHLC bars for one whitelisted instrument."""
    yahoo_symbol, label = CANDLE_SYMBOLS[symbol_id]
    url = CANDLE_URL.format(
        symbol=quote(yahoo_symbol, safe=""),
        interval=interval,
        range=CANDLE_INTERVALS[interval],
    )
    async with httpx.AsyncClient(timeout=12, headers=SET_HEADERS) as client:
        response = await client.get(url)
        response.raise_for_status()
        body = response.json()

    result = (body.get("chart") or {}).get("result") or []
    if not result:
        raise ValueError("candle payload has no result")

    row = result[0]
    stamps = row.get("timestamp") or []
    quote_block = ((row.get("indicators") or {}).get("quote") or [{}])[0]
    opens = quote_block.get("open") or []
    highs = quote_block.get("high") or []
    lows = quote_block.get("low") or []
    closes = quote_block.get("close") or []

    points: list[dict[str, Any]] = []
    for index, stamp in enumerate(stamps):
        if index >= min(len(opens), len(highs), len(lows), len(closes)):
            break
        values = (opens[index], highs[index], lows[index], closes[index])
        if any(value is None for value in values):
            continue
        open_, high, low, close = (float(value) for value in values)
        points.append(
            {
                "t": datetime.fromtimestamp(int(stamp), tz=BANGKOK),
                "o": open_,
                "h": high,
                "l": low,
                "c": close,
            }
        )

    if not points:
        raise ValueError("candle payload has no usable bars")

    return {
        "symbol": symbol_id,
        "label": label,
        "interval": interval,
        "updated_at": points[-1]["t"].isoformat(),
        "points": points,
    }
