"""The quick-notes, reminders and watchlist tables.

These lists used to be whole-document JSON columns, so a save replaced every
row and two devices could silently overwrite each other. They are real rows
now; the endpoints keep the same whole-list contract, which is what these tests
pin: each save replaces the list, the order is preserved, the legacy column is
left untouched, and the one-off backfill copies what the old parser accepted.
"""

from datetime import date

import pytest
from sqlalchemy import select

from app.models.personal_items import PersonalReminderRow, QuickNoteRow, WatchlistRow
from app.models.user import User


async def _csrf_header(client) -> dict[str, str]:
    token = client.cookies.get("csrf_token")
    if not token:
        token = (await client.get("/api/v1/auth/csrf")).json()["data"]["csrf_token"]
    return {"X-CSRF-Token": token}


# ── Endpoints: the contract is unchanged, the storage is not ────────────────


@pytest.mark.asyncio
async def test_notes_are_stored_as_rows_and_ordered(
    client, logged_in_user, registered_user, db_session
):
    csrf = await _csrf_header(client)
    notes = [
        {"id": "n1", "text": "งานแรก", "done": False},
        {"id": "n2", "text": "งานที่สอง", "done": True},
    ]

    saved = await client.put(
        "/api/v1/profile/quick-notes", json={"notes": notes}, headers=csrf
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["notes"] == notes

    user_id = registered_user["data"]["user_id"]
    rows = (
        await db_session.execute(
            select(QuickNoteRow)
            .where(QuickNoteRow.user_id == user_id)
            .order_by(QuickNoteRow.position)
        )
    ).scalars().all()
    assert [row.client_id for row in rows] == ["n1", "n2"]
    assert [row.done for row in rows] == [False, True]

    # The legacy column is the rollback target and stays empty on a new write.
    user = await db_session.get(User, user_id)
    await db_session.refresh(user, ["quick_notes"])
    assert user.quick_notes is None


@pytest.mark.asyncio
async def test_replacing_the_list_deletes_removed_rows(
    client, logged_in_user, registered_user, db_session
):
    csrf = await _csrf_header(client)
    await client.put(
        "/api/v1/profile/quick-notes",
        json={"notes": [{"id": "a", "text": "A"}, {"id": "b", "text": "B"}]},
        headers=csrf,
    )
    await client.put(
        "/api/v1/profile/quick-notes",
        json={"notes": [{"id": "b", "text": "B"}]},
        headers=csrf,
    )

    user_id = registered_user["data"]["user_id"]
    rows = (
        await db_session.execute(
            select(QuickNoteRow.client_id).where(QuickNoteRow.user_id == user_id)
        )
    ).scalars().all()
    assert list(rows) == ["b"]


@pytest.mark.asyncio
async def test_reminders_round_trip_sorted_by_date(
    client, logged_in_user, registered_user, db_session
):
    csrf = await _csrf_header(client)
    reminders = [
        {"id": "r2", "date": "2026-12-10", "title": "ประชุม", "kind": "other"},
        {"id": "r1", "date": "2026-12-01", "title": "ลาหยุด", "kind": "leave", "note": "อนุมัติแล้ว"},
    ]

    saved = await client.put(
        "/api/v1/planner/reminders", json={"reminders": reminders}, headers=csrf
    )
    assert saved.status_code == 200, saved.text
    # Soonest first, regardless of the order the client sent.
    assert [item["id"] for item in saved.json()["reminders"]] == ["r1", "r2"]

    fetched = await client.get("/api/v1/planner/reminders")
    assert [item["id"] for item in fetched.json()["reminders"]] == ["r1", "r2"]

    user_id = registered_user["data"]["user_id"]
    row = (
        await db_session.execute(
            select(PersonalReminderRow).where(PersonalReminderRow.client_id == "r1")
        )
    ).scalar_one()
    assert row.user_id == user_id
    assert row.reminder_date == date(2026, 12, 1)
    assert row.note == "อนุมัติแล้ว"


@pytest.mark.asyncio
async def test_watchlist_rows_keep_the_normalised_symbol(
    client, logged_in_user, registered_user, db_session
):
    csrf = await _csrf_header(client)
    saved = await client.put(
        "/api/v1/profile/watchlist",
        json={"symbols": [{"symbol": " ptt.bk ", "label": "PTT"}, {"symbol": "ptt.bk"}]},
        headers=csrf,
    )
    assert saved.status_code == 200, saved.text
    assert [item["symbol"] for item in saved.json()["symbols"]] == ["PTT.BK"]

    user_id = registered_user["data"]["user_id"]
    rows = (
        await db_session.execute(
            select(WatchlistRow).where(WatchlistRow.user_id == user_id)
        )
    ).scalars().all()
    assert [(row.symbol, row.label) for row in rows] == [("PTT.BK", "PTT")]


# ── The migration backfill ──────────────────────────────────────────────────


def test_backfill_copies_the_lists_the_parser_accepted():
    """A row visible before the migration is a row written to the tables."""
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session

    from app.models.base import Base
    from app.services.personal_items_service import backfill_personal_items_from_json

    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)

    with Session(engine) as session:
        user = User(
            email="backfill@example.com",
            name="Backfill",
            hashed_password="x",
            quick_notes='[{"id":"n1","text":"งาน","done":false},{"id":"","text":"bad"}]',
            personal_reminders='[{"id":"r1","date":"2026-12-05","title":"ธุระ","kind":"errand"}]',
            watchlist='[{"symbol":"ptt.bk"},{"symbol":"PTT.BK"}]',
        )
        session.add(user)
        session.commit()
        user_id = user.id

        backend = session.connection()
        counters = backfill_personal_items_from_json(backend)

        assert counters["notes"] == 1
        assert counters["reminders"] == 1
        assert counters["watchlist"] == 1

        # Re-running must not duplicate: the account already has rows.
        again = backfill_personal_items_from_json(backend)
        assert again["skipped"] == 1

        notes = session.execute(
            select(QuickNoteRow).where(QuickNoteRow.user_id == user_id)
        ).scalars().all()
        assert [(row.client_id, row.text) for row in notes] == [("n1", "งาน")]

        reminders = session.execute(
            select(PersonalReminderRow).where(PersonalReminderRow.user_id == user_id)
        ).scalars().all()
        assert reminders[0].reminder_date == date(2026, 12, 5)

        symbols = session.execute(
            select(WatchlistRow.symbol).where(WatchlistRow.user_id == user_id)
        ).scalars().all()
        assert list(symbols) == ["PTT.BK"]
