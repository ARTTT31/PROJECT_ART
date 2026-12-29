# -*- coding: utf-8 -*-
"""Tests for /api/v1/profile/fuel-history persistence and concurrency."""


def _entry(entry_id: str, distance: float = 100.0, total_cost: float = 500.0) -> dict:
    return {
        "id": entry_id,
        "mode": "efficiency",
        "createdAt": "2026-12-29T10:00:00.000Z",
        "amount": total_cost,
        "pricePerLiter": 35.0,
        "distance": distance,
        "liters": round(total_cost / 35.0, 2),
        "kmPerLiter": round(distance / (total_cost / 35.0), 2),
        "bahtPerKm": round(total_cost / distance, 2),
        "totalCost": total_cost,
        "note": "test fill",
    }


async def test_fuel_history_round_trip_and_version_bump(client, logged_in_user):
    empty = await client.get("/api/v1/profile/fuel-history")
    assert empty.status_code == 200
    assert empty.json()["entries"] == []
    version = int(empty.headers["x-profile-version"])

    saved = await client.put(
        "/api/v1/profile/fuel-history",
        json={"entries": [_entry("f1")], "base_version": version},
    )
    assert saved.status_code == 200
    assert int(saved.headers["x-profile-version"]) == version + 1
    assert [e["id"] for e in saved.json()["entries"]] == ["f1"]

    fetched = await client.get("/api/v1/profile/fuel-history")
    assert fetched.status_code == 200
    assert [e["id"] for e in fetched.json()["entries"]] == ["f1"]


async def test_fuel_history_stale_base_version_returns_409(client, logged_in_user):
    initial = await client.get("/api/v1/profile/fuel-history")
    version = int(initial.headers["x-profile-version"])

    first = await client.put(
        "/api/v1/profile/fuel-history",
        json={"entries": [_entry("f1")], "base_version": version},
    )
    assert first.status_code == 200

    stale = await client.put(
        "/api/v1/profile/fuel-history",
        json={"entries": [_entry("f2")], "base_version": version},
    )
    assert stale.status_code == 409

    fetched = await client.get("/api/v1/profile/fuel-history")
    assert [e["id"] for e in fetched.json()["entries"]] == ["f1"]


async def test_fuel_history_rejects_over_50_entries(client, logged_in_user):
    entries = [_entry(f"f{i}") for i in range(51)]
    res = await client.put(
        "/api/v1/profile/fuel-history",
        json={"entries": entries},
    )
    assert res.status_code == 422


async def test_fuel_history_requires_auth(client):
    assert (await client.get("/api/v1/profile/fuel-history")).status_code == 401
    # Unauthenticated PUT is rejected by auth (401) or CSRF protection (403).
    assert (
        await client.put("/api/v1/profile/fuel-history", json={"entries": []})
    ).status_code in (401, 403)
