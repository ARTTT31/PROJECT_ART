"""Storage for the three per-account dashboard lists.

``PersonalItemsService`` is the only reader/writer the API uses: quick notes,
planner reminders and the watchlist. Each keeps the widget's original contract
exactly — the client sends its whole list, ``position`` preserves the order it
sent, and a malformed or duplicate entry is dropped by the same serialisers that
used to write the JSON columns.

``backfill_personal_items_from_json`` / ``rebuild_personal_items_json`` take a
*synchronous* SQLAlchemy ``Connection`` because that is what Alembic hands a
revision through ``op.get_bind()``. They disappear together with the legacy
columns they serve.
"""

from __future__ import annotations

import logging
from datetime import date
from typing import Any, Iterable, Sequence

from sqlalchemy import Connection, insert, literal, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.personal_lists import parse_watchlist, serialize_watchlist
from app.domain.personal_reminders import (
    parse_personal_reminders,
    serialize_personal_reminders,
)
from app.domain.quick_notes import parse_quick_notes, serialize_quick_notes
from app.models.personal_items import (
    PersonalReminderRow,
    QuickNoteRow,
    WatchlistRow,
)
from app.models.user import User

logger = logging.getLogger(__name__)


# ── Normalisation ────────────────────────────────────────────────────────────
# Every request goes through the serialiser that used to write the column and
# then the parser that used to read it. Storing and returning values therefore
# stay byte-identical to the JSON implementation (text trimmed, symbols
# upper-cased, unusable rows dropped) without a second validator drifting from
# the first. The one deliberate difference is that a duplicate id collapses to
# its first occurrence, which the unique constraint forces.


def _clean_notes(notes: Iterable[Any]) -> list[dict[str, Any]]:
    parsed = parse_quick_notes(serialize_quick_notes(notes))
    unique: dict[str, dict[str, Any]] = {}
    for note in parsed:
        unique.setdefault(note["id"], note)
    return list(unique.values())


def _clean_reminders(reminders: Iterable[Any]) -> list[dict[str, Any]]:
    parsed = parse_personal_reminders(serialize_personal_reminders(reminders))
    unique: dict[str, dict[str, Any]] = {}
    for reminder in parsed:
        unique.setdefault(reminder["id"], reminder)
    return list(unique.values())


def _clean_watchlist(symbols: Iterable[Any]) -> list[dict[str, Any]]:
    return parse_watchlist(serialize_watchlist(symbols))


def _note_payload(row: QuickNoteRow) -> dict[str, Any]:
    return {"id": row.client_id, "text": row.text, "done": bool(row.done)}


def _reminder_payload(row: PersonalReminderRow) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "id": row.client_id,
        "date": row.reminder_date.isoformat(),
        "title": row.title,
        "kind": row.kind,
        "done": bool(row.done),
    }
    if row.note:
        payload["note"] = row.note
    return payload


def _watchlist_payload(row: WatchlistRow) -> dict[str, Any]:
    payload: dict[str, Any] = {"symbol": row.symbol}
    if row.label:
        payload["label"] = row.label
    return payload


class PersonalItemsService:
    """Read and replace one account's notes, reminders and watchlist.

    ``replace_*`` writes inside the caller's transaction and never commits, so
    the rows and the ``profile_version`` bump either all land or none of them.
    """

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    # ── Quick notes ──────────────────────────────────────────────────────

    async def read_quick_notes(self, user_id: int) -> list[dict[str, Any]]:
        rows = (
            await self.db.execute(
                select(QuickNoteRow)
                .where(QuickNoteRow.user_id == user_id)
                .order_by(QuickNoteRow.position, QuickNoteRow.id)
            )
        ).scalars()
        return [_note_payload(row) for row in rows]

    async def replace_quick_notes(
        self, user_id: int, notes: Iterable[Any]
    ) -> list[dict[str, Any]]:
        cleaned = _clean_notes(notes)
        existing = {
            row.client_id: row
            for row in (
                await self.db.execute(
                    select(QuickNoteRow).where(QuickNoteRow.user_id == user_id)
                )
            ).scalars()
        }

        wanted = {note["id"] for note in cleaned}
        for client_id, row in existing.items():
            if client_id not in wanted:
                await self.db.delete(row)

        for position, note in enumerate(cleaned):
            stored = existing.get(note["id"])
            if stored is None:
                self.db.add(
                    QuickNoteRow(
                        user_id=user_id,
                        client_id=note["id"],
                        text=note["text"],
                        done=note["done"],
                        position=position,
                    )
                )
                continue
            stored.text = note["text"]
            stored.done = note["done"]
            stored.position = position

        await self.db.flush()
        return cleaned

    # ── Planner reminders ────────────────────────────────────────────────

    async def read_reminders(self, user_id: int) -> list[dict[str, Any]]:
        rows = (
            await self.db.execute(
                select(PersonalReminderRow)
                .where(PersonalReminderRow.user_id == user_id)
                .order_by(
                    PersonalReminderRow.reminder_date,
                    PersonalReminderRow.position,
                    PersonalReminderRow.id,
                )
            )
        ).scalars()
        return [_reminder_payload(row) for row in rows]

    async def replace_reminders(
        self, user_id: int, reminders: Iterable[Any]
    ) -> list[dict[str, Any]]:
        # ``_clean_reminders`` sorts by date, which is the order the API returns.
        cleaned = _clean_reminders(reminders)
        existing = {
            row.client_id: row
            for row in (
                await self.db.execute(
                    select(PersonalReminderRow).where(
                        PersonalReminderRow.user_id == user_id
                    )
                )
            ).scalars()
        }

        wanted = {reminder["id"] for reminder in cleaned}
        for client_id, row in existing.items():
            if client_id not in wanted:
                await self.db.delete(row)

        for position, reminder in enumerate(cleaned):
            values = {
                "reminder_date": date.fromisoformat(reminder["date"]),
                "title": reminder["title"],
                "kind": reminder["kind"],
                "note": reminder.get("note"),
                "done": reminder["done"],
                "position": position,
            }
            stored = existing.get(reminder["id"])
            if stored is None:
                self.db.add(
                    PersonalReminderRow(
                        user_id=user_id, client_id=reminder["id"], **values
                    )
                )
                continue
            for field, value in values.items():
                setattr(stored, field, value)

        await self.db.flush()
        return cleaned

    # ── Watchlist ────────────────────────────────────────────────────────

    async def read_watchlist(self, user_id: int) -> list[dict[str, Any]]:
        rows = (
            await self.db.execute(
                select(WatchlistRow)
                .where(WatchlistRow.user_id == user_id)
                .order_by(WatchlistRow.position, WatchlistRow.id)
            )
        ).scalars()
        return [_watchlist_payload(row) for row in rows]

    async def replace_watchlist(
        self, user_id: int, symbols: Iterable[Any]
    ) -> list[dict[str, Any]]:
        cleaned = _clean_watchlist(symbols)
        existing = {
            row.symbol: row
            for row in (
                await self.db.execute(
                    select(WatchlistRow).where(WatchlistRow.user_id == user_id)
                )
            ).scalars()
        }

        wanted = {item["symbol"] for item in cleaned}
        for symbol, row in existing.items():
            if symbol not in wanted:
                await self.db.delete(row)

        for position, item in enumerate(cleaned):
            stored = existing.get(item["symbol"])
            if stored is None:
                self.db.add(
                    WatchlistRow(
                        user_id=user_id,
                        symbol=item["symbol"],
                        label=item.get("label"),
                        position=position,
                    )
                )
                continue
            stored.label = item.get("label")
            stored.position = position

        await self.db.flush()
        return cleaned


# ── Migration helpers (synchronous: called from an Alembic revision) ─────────


_LIST_TABLES = (
    (QuickNoteRow.__table__, "quick_notes"),
    (PersonalReminderRow.__table__, "personal_reminders"),
    (WatchlistRow.__table__, "watchlist"),
)


def _has_rows(conn: Connection, table: Any, user_id: int) -> bool:
    found = conn.execute(
        select(literal(1)).select_from(table).where(table.c.user_id == user_id).limit(1)
    ).first()
    return found is not None


def backfill_personal_items_from_json(conn: Connection) -> dict[str, int]:
    """Copy the three legacy JSON columns into their tables; returns counters.

    Parsing uses the same functions the API used on read, so a row a user could
    see before the migration is a row written here, and a row the API already
    dropped stays dropped. Re-runnable: an account that already has rows in a
    table is skipped, so a partially applied revision never duplicates data.
    """
    counters = {
        "users": 0,
        "notes": 0,
        "reminders": 0,
        "watchlist": 0,
        "duplicates": 0,
        "dropped": 0,
        "skipped": 0,
    }

    legacy = conn.execute(
        select(
            User.id,
            User.quick_notes,
            User.personal_reminders,
            User.watchlist,
        ).where(
            (User.quick_notes.is_not(None))
            | (User.personal_reminders.is_not(None))
            | (User.watchlist.is_not(None))
        )
    ).all()

    for user_id, notes_raw, reminders_raw, watchlist_raw in legacy:
        counters["users"] += 1

        skipped_user = False
        for table, _ in _LIST_TABLES:
            if _has_rows(conn, table, user_id):
                skipped_user = True
                break
        if skipped_user:
            counters["skipped"] += 1
            continue

        note_rows: list[dict[str, Any]] = []
        seen_notes: set[str] = set()
        for note in parse_quick_notes(notes_raw):
            if note["id"] in seen_notes:
                counters["duplicates"] += 1
                continue
            seen_notes.add(note["id"])
            note_rows.append(
                {
                    "user_id": user_id,
                    "client_id": note["id"],
                    "text": note["text"],
                    "done": note["done"],
                    "position": len(note_rows),
                }
            )
        if note_rows:
            conn.execute(insert(QuickNoteRow), note_rows)
            counters["notes"] += len(note_rows)

        reminder_rows: list[dict[str, Any]] = []
        seen_reminders: set[str] = set()
        for reminder in parse_personal_reminders(reminders_raw):
            if reminder["id"] in seen_reminders:
                counters["duplicates"] += 1
                continue
            seen_reminders.add(reminder["id"])
            try:
                reminder_date = date.fromisoformat(reminder["date"])
            except ValueError:
                # ``parse_personal_reminders`` already validates the date; this
                # only guards a future change to that parser.
                counters["dropped"] += 1
                continue
            reminder_rows.append(
                {
                    "user_id": user_id,
                    "client_id": reminder["id"],
                    "reminder_date": reminder_date,
                    "title": reminder["title"],
                    "kind": reminder["kind"],
                    "note": reminder.get("note"),
                    "done": reminder["done"],
                    "position": len(reminder_rows),
                }
            )
        if reminder_rows:
            conn.execute(insert(PersonalReminderRow), reminder_rows)
            counters["reminders"] += len(reminder_rows)

        watchlist_rows: Sequence[dict[str, Any]] = [
            {
                "user_id": user_id,
                "symbol": item["symbol"],
                "label": item.get("label"),
                "position": position,
            }
            for position, item in enumerate(parse_watchlist(watchlist_raw))
        ]
        if watchlist_rows:
            conn.execute(insert(WatchlistRow), watchlist_rows)
            counters["watchlist"] += len(watchlist_rows)

    logger.info(
        "personal items backfill: users=%(users)s notes=%(notes)s "
        "reminders=%(reminders)s watchlist=%(watchlist)s duplicates=%(duplicates)s "
        "dropped=%(dropped)s skipped=%(skipped)s",
        counters,
    )
    return counters


def rebuild_personal_items_json(conn: Connection) -> dict[str, int]:
    """Write the tables back into the legacy columns; returns counters.

    The downgrade path: rows written after the deploy exist only in the tables,
    so rolling the revision back must first put them where the old code reads.
    Every account is written, not just the ones with rows, so an emptied list
    overwrites the old column instead of resurrecting deleted entries.
    """
    counters = {"users": 0, "notes": 0, "reminders": 0, "watchlist": 0}

    user_ids = list(conn.execute(select(User.id).order_by(User.id)).scalars())
    for user_id in user_ids:
        notes = conn.execute(
            select(QuickNoteRow.client_id, QuickNoteRow.text, QuickNoteRow.done)
            .where(QuickNoteRow.user_id == user_id)
            .order_by(QuickNoteRow.position, QuickNoteRow.id)
        ).all()
        reminders = conn.execute(
            select(
                PersonalReminderRow.client_id,
                PersonalReminderRow.reminder_date,
                PersonalReminderRow.title,
                PersonalReminderRow.kind,
                PersonalReminderRow.note,
                PersonalReminderRow.done,
            )
            .where(PersonalReminderRow.user_id == user_id)
            .order_by(
                PersonalReminderRow.reminder_date,
                PersonalReminderRow.position,
                PersonalReminderRow.id,
            )
        ).all()
        watchlist = conn.execute(
            select(WatchlistRow.symbol, WatchlistRow.label)
            .where(WatchlistRow.user_id == user_id)
            .order_by(WatchlistRow.position, WatchlistRow.id)
        ).all()

        note_payload = [
            {"id": row.client_id, "text": row.text, "done": bool(row.done)}
            for row in notes
        ]
        reminder_payload = [
            {
                "id": row.client_id,
                "date": row.reminder_date.isoformat(),
                "title": row.title,
                "kind": row.kind,
                "note": row.note,
                "done": bool(row.done),
            }
            for row in reminders
        ]
        watchlist_payload = [
            {"symbol": row.symbol, "label": row.label} for row in watchlist
        ]

        conn.execute(
            update(User)
            .where(User.id == user_id)
            .values(
                quick_notes=serialize_quick_notes(note_payload) if note_payload else None,
                personal_reminders=(
                    serialize_personal_reminders(reminder_payload)
                    if reminder_payload
                    else None
                ),
                watchlist=serialize_watchlist(watchlist_payload) if watchlist_payload else None,
            )
        )

        counters["users"] += 1
        counters["notes"] += len(note_payload)
        counters["reminders"] += len(reminder_payload)
        counters["watchlist"] += len(watchlist_payload)

    logger.info(
        "personal items rebuild: users=%(users)s notes=%(notes)s "
        "reminders=%(reminders)s watchlist=%(watchlist)s",
        counters,
    )
    return counters
