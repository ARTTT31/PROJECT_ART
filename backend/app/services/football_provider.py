"""ESPN Premier League provider: scoreboard, standings and payload parsing.

Everything in this module talks to ESPN's public soccer API. The endpoint module
keeps the routes, date validation, rate limits and the L1/L2 cache flow; this
module owns the wire calls and ESPN-shape conversion so provider changes stay
here.
"""

import logging
from typing import Optional

import httpx

from app.core.utils import utcnow

logger = logging.getLogger(__name__)

ESPN_SCOREBOARD_URL = (
    "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard"
)
ESPN_STANDINGS_URL = (
    "https://site.api.espn.com/apis/v2/sports/soccer/eng.1/standings"
)
_HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; ARTWorkspace/1.0)"}


def _iso_now() -> str:
    return utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")


def _team(competitor: dict) -> dict:
    team = competitor.get("team") or {}
    score = competitor.get("score")
    try:
        numeric_score: Optional[int] = int(score) if score not in (None, "") else None
    except (TypeError, ValueError):
        numeric_score = None
    return {
        "id": str(team.get("id") or competitor.get("id") or ""),
        "name": team.get("shortDisplayName") or team.get("displayName") or "—",
        "full_name": team.get("displayName") or "",
        "abbreviation": team.get("abbreviation") or "",
        "logo": team.get("logo") or None,
        "score": numeric_score,
        "winner": bool(competitor.get("winner")),
    }


def _parse_events(payload: dict) -> list[dict]:
    """Turn ESPN's scoreboard payload into the widget's flat match list."""
    parsed: list[dict] = []
    for raw in payload.get("events") or []:
        competitions = raw.get("competitions") or []
        competition = competitions[0] if competitions else {}
        competitors = competition.get("competitors") or []
        home = next((c for c in competitors if c.get("homeAway") == "home"), None)
        away = next((c for c in competitors if c.get("homeAway") == "away"), None)
        if home is None or away is None:
            continue

        status = raw.get("status") or {}
        status_type = status.get("type") or {}
        venue = competition.get("venue") or {}
        broadcasts = competition.get("broadcasts") or []
        broadcast_names: list[str] = []
        for entry in broadcasts:
            broadcast_names.extend(entry.get("names") or [])

        details = competition.get("details") or []
        goals = []
        cards = []
        for det in details:
            clock = det.get("clock", {}).get("displayValue") or ""
            team_id = str(det.get("team", {}).get("id") or "")
            athletes = det.get("athletesInvolved") or []
            player_name = athletes[0].get("displayName") if athletes else ""

            if det.get("scoringPlay"):
                goal_type = (
                    "penalty"
                    if det.get("penaltyKick")
                    else "own_goal"
                    if det.get("ownGoal")
                    else "goal"
                )
                goals.append(
                    {
                        "clock": clock,
                        "team_id": team_id,
                        "player": player_name,
                        "type": goal_type,
                    }
                )
            elif det.get("redCard"):
                cards.append(
                    {
                        "clock": clock,
                        "team_id": team_id,
                        "player": player_name,
                        "type": "red",
                    }
                )
            elif det.get("yellowCard"):
                cards.append(
                    {
                        "clock": clock,
                        "team_id": team_id,
                        "player": player_name,
                        "type": "yellow",
                    }
                )

        headlines = competition.get("headlines") or []
        headline_desc = headlines[0].get("description") if headlines else None

        parsed.append(
            {
                "id": str(raw.get("id") or ""),
                "kickoff": raw.get("date"),
                "status": status_type.get("description") or "",
                "detail": status_type.get("shortDetail") or "",
                "clock": status.get("displayClock") or "",
                "state": status_type.get("state") or "pre",
                "completed": bool(status_type.get("completed")),
                "home": _team(home),
                "away": _team(away),
                "venue": venue.get("fullName") or "",
                "broadcast": ", ".join(dict.fromkeys(broadcast_names)),
                "goals": goals,
                "cards": cards,
                "headline": headline_desc,
                "attendance": competition.get("attendance"),
            }
        )
    return parsed


async def _fetch_events(date: Optional[str]) -> dict:
    """Fetch and parse one scoreboard day; raises when ESPN fails."""
    params = {"dates": date} if date else None
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(10.0, connect=5.0),
        follow_redirects=True,
    ) as client:
        response = await client.get(ESPN_SCOREBOARD_URL, params=params, headers=_HEADERS)
        response.raise_for_status()
        raw_json = response.json()
        events = _parse_events(raw_json)

        # When viewing the default matchday (no explicit date) and the feed answers with
        # a future day where no matches have kicked off yet, include the latest completed
        # matchday so users immediately see recent results instead of an empty scoreboard.
        if not date:
            has_live = any(e.get("state") == "in" for e in events)
            has_completed = any(e.get("completed") for e in events)
            if not has_live and not has_completed:
                calendar = (
                    raw_json.get("leagues", [{}])[0].get("calendar", [])
                    if raw_json.get("leagues")
                    else []
                )
                now_iso = utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
                past_dates = [
                    c[:10].replace("-", "")
                    for c in calendar
                    if isinstance(c, str) and c[:10] <= now_iso[:10]
                ]
                if past_dates:
                    latest_past = past_dates[-1]
                    try:
                        past_resp = await client.get(
                            ESPN_SCOREBOARD_URL,
                            params={"dates": latest_past},
                            headers=_HEADERS,
                        )
                        if past_resp.is_success:
                            past_events = _parse_events(past_resp.json())
                            seen_ids = {e["id"] for e in past_events}
                            merged = list(past_events)
                            for ev in events:
                                if ev["id"] not in seen_ids:
                                    seen_ids.add(ev["id"])
                                    merged.append(ev)
                            events = merged
                    except Exception as err:
                        logger.warning(
                            "Failed to fetch latest past matchday (%s): %s",
                            latest_past,
                            err,
                        )

    return {
        "success": True,
        "league": "English Premier League",
        "date": date,
        "events": events,
        "is_live": any(event["state"] == "in" for event in events),
        "fetched_at": _iso_now(),
        "is_stale": False,
        "source": "ESPN",
    }


def _parse_standings(payload: dict) -> list[dict]:
    entries: list[dict] = []
    children = payload.get("children") or []
    if not children:
        return entries
    raw_entries = children[0].get("standings", {}).get("entries", [])
    for entry in raw_entries:
        team = entry.get("team") or {}
        logos = team.get("logos") or []
        logo_url = logos[0].get("href") if logos else None
        stats_map = {
            s.get("name"): s.get("displayValue", s.get("value"))
            for s in entry.get("stats") or []
        }

        try:
            rank = int(stats_map.get("rank") or 0)
        except (ValueError, TypeError):
            rank = 0

        try:
            played = int(stats_map.get("gamesPlayed") or 0)
        except (ValueError, TypeError):
            played = 0

        try:
            won = int(stats_map.get("wins") or 0)
        except (ValueError, TypeError):
            won = 0

        try:
            drawn = int(stats_map.get("ties") or 0)
        except (ValueError, TypeError):
            drawn = 0

        try:
            lost = int(stats_map.get("losses") or 0)
        except (ValueError, TypeError):
            lost = 0

        try:
            points = int(stats_map.get("points") or 0)
        except (ValueError, TypeError):
            points = 0

        goal_diff = str(stats_map.get("pointDifferential") or "0")

        entries.append(
            {
                "rank": rank,
                "team": {
                    "id": str(team.get("id") or ""),
                    "name": team.get("shortDisplayName") or team.get("displayName") or "",
                    "full_name": team.get("displayName") or "",
                    "abbreviation": team.get("abbreviation") or "",
                    "logo": logo_url,
                },
                "played": played,
                "won": won,
                "drawn": drawn,
                "lost": lost,
                "goal_diff": goal_diff,
                "points": points,
            }
        )
    entries.sort(key=lambda x: x["rank"])
    return entries


async def _fetch_standings() -> dict:
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(10.0, connect=5.0),
        follow_redirects=True,
    ) as client:
        response = await client.get(ESPN_STANDINGS_URL, headers=_HEADERS)
    response.raise_for_status()
    standings = _parse_standings(response.json())
    return {
        "success": True,
        "league": "English Premier League",
        "season": 2026,
        "standings": standings,
        "fetched_at": _iso_now(),
        "is_stale": False,
        "source": "ESPN",
    }
