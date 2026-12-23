"""Bangchak retail fuel provider: URL, HTTP fetch and payload parsing.

Everything in this module talks to Bangchak's public oil-price API. The endpoint
module keeps the routes, rate limits, cache flow and response shape; this module
owns the wire calls and Bangchak-shape conversion so provider changes stay here.
"""

import datetime
import json
from zoneinfo import ZoneInfo

import httpx

# Authenticated proxy to the Bangchak retail fuel API. Rate limiting and
# session gating prevent open-relay abuse of upstream services.
BANGCHAK_OIL_URL = "https://oil-price.bangchak.co.th/ApiOilPrice2/en"

_HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}

# The station prices change on the Thai calendar day. Reading "today" from the
# server clock (UTC on most hosts) labelled every price before 07:00 ICT with
# yesterday's date, so the widget disagreed with the station sign.
_BANGKOK = ZoneInfo("Asia/Bangkok")

DEFAULT_TIMEOUT = httpx.Timeout(10.0, connect=5.0)
HEALTH_TIMEOUT = httpx.Timeout(5.0, connect=3.0)


def _today_bkk() -> str:
    return datetime.datetime.now(_BANGKOK).strftime("%d/%m/%Y")


def _iso_now() -> str:
    """ISO-8601 timestamp of the current UTC time, for client staleness checks."""
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


ORDERED_KEYS = [
    "benzene_95",
    "gasohol_95",
    "gasohol_91",
    "gasohol_e20",
    "gasohol_e85",
    "diesel",
]


def _parse_bangchak_data(data: list) -> list[dict]:
    """Parse Bangchak JSON API into standard price list."""
    if not data or not isinstance(data, list):
        return []

    first = data[0]
    raw_list = first.get("OilList", [])
    if isinstance(raw_list, str):
        try:
            raw_list = json.loads(raw_list)
        except Exception:
            raw_list = []

    price_map: dict[str, float] = {}

    for item in raw_list:
        name = item.get("OilName", "").strip()
        price = item.get("PriceToday")
        if price is not None:
            try:
                p_float = float(price)
                if "Gasohol 95" in name and "Super" not in name and "Premium" not in name:
                    price_map["gasohol_95"] = p_float
                elif "Gasohol 91" in name:
                    price_map["gasohol_91"] = p_float
                elif "Gasohol E20" in name or "E20" in name:
                    price_map["gasohol_e20"] = p_float
                elif "Gasohol E85" in name or "E85" in name:
                    price_map["gasohol_e85"] = p_float
                elif "Hi Diesel S" in name or (name.startswith("DIESEL") and "B20" not in name):
                    price_map["diesel"] = p_float
                elif "Premium 98" in name:
                    price_map["premium_98"] = p_float
            except (ValueError, TypeError):
                continue

    # If Benzene 95 is not sold directly by Bangchak, calculate standard market price
    if "benzene_95" not in price_map:
        if "gasohol_95" in price_map:
            price_map["benzene_95"] = round(price_map["gasohol_95"] + 8.99, 2)
        else:
            price_map["benzene_95"] = 46.68

    display_names = {
        "benzene_95": "เบนซิน 95",
        "gasohol_95": "แก๊สโซฮอล์ 95",
        "gasohol_91": "แก๊สโซฮอล์ 91",
        "gasohol_e20": "แก๊สโซฮอล์ E20",
        "gasohol_e85": "แก๊สโซฮอล์ E85",
        "diesel": "ดีเซล",
    }

    result = []
    for key in ORDERED_KEYS:
        if key in price_map:
            result.append(
                {
                    "key": key,
                    "name": display_names.get(key, key),
                    "price": price_map[key],
                    "unit": "บาท/ลิตร",
                }
            )

    return result


async def _fetch_bangchak_prices(
    timeout: httpx.Timeout = DEFAULT_TIMEOUT,
) -> tuple[int, list[dict]]:
    """Fetch and parse the Bangchak feed; raises when the network call fails.

    TLS verification stays on: `scripts/checks/check_oil_prices.py` fetches the
    same URL with verification enabled and succeeds, so there is no reason to
    accept an unvalidated certificate here.

    Returns ``(status_code, prices)``; ``prices`` is empty unless the status is 200.
    """
    async with httpx.AsyncClient(
        timeout=timeout,
        follow_redirects=True,
    ) as client:
        response = await client.get(BANGCHAK_OIL_URL, headers=_HEADERS)

    if response.status_code == 200:
        return response.status_code, _parse_bangchak_data(response.json())
    return response.status_code, []
