"""Parse which dashboard widgets an account has enabled.

The frontend persists ``{"widgets": [...], "visibleWidgetIds": [...]}`` on
``User.dashboard_layout``. An account that has never customised its dashboard
(or has unreadable JSON) falls back to the default widget set so scheduled
notifications keep working for new users.
"""

from __future__ import annotations

import json
from typing import Any

# Mirrors defaultWidgets in frontend/src/hooks/useDashboardLayout.ts
DEFAULT_WIDGET_IDS: frozenset[str] = frozenset(
    {
        "notes",
        "calc",
        "focustimer",
        "calendar",
        "market",
        "finance",
        "watchlist",
        "converter",
        "holidays",
        "weather",
        "oilprice",
        "fuelcalc",
        "epl",
        "qrcode",
    }
)


def parse_enabled_widgets(raw_layout: str | None) -> set[str]:
    """Return enabled widget ids from a raw ``dashboard_layout`` JSON string."""
    if not raw_layout or not raw_layout.strip():
        return set(DEFAULT_WIDGET_IDS)
    try:
        parsed: Any = json.loads(raw_layout)
    except (TypeError, ValueError):
        return set(DEFAULT_WIDGET_IDS)

    if isinstance(parsed, dict):
        visible = parsed.get("visibleWidgetIds")
        if isinstance(visible, list):
            return {
                item.strip()
                for item in visible
                if isinstance(item, str) and item.strip()
            }
        # Envelope missing visibleWidgetIds: fall back to the widgets array if present.
        widgets = parsed.get("widgets")
        if isinstance(widgets, list):
            return {
                str(item["id"]).strip()
                for item in widgets
                if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"].strip()
            }
        return set(DEFAULT_WIDGET_IDS)

    if isinstance(parsed, list):
        return {
            str(item["id"]).strip()
            for item in parsed
            if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"].strip()
        }

    return set(DEFAULT_WIDGET_IDS)


def get_enabled_widgets(user: Any) -> set[str]:
    """Return enabled widget ids for a user-like object."""
    return parse_enabled_widgets(getattr(user, "dashboard_layout", None))
