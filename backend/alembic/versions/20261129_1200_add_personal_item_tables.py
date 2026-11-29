"""Add the quick-notes, reminders and watchlist tables

Revision ID: 20261129_personal_items
Revises: 20261129_user_cameras
Create Date: 2026-11-29 12:00:00.000000

Additive on purpose, like the finance migration: ``users.quick_notes``,
``users.personal_reminders`` and ``users.watchlist`` stay in place and are only
dropped in a later revision, once the tables have served real traffic. That
keeps rollback cheap — ``downgrade()`` first rebuilds the JSON from the tables
(rows written after the deploy exist nowhere else), then drops them.

The backfill lives in ``app.services.personal_items_service`` so the test suite
can drive it directly; it parses with the same functions the API used on read,
so a row visible before the migration is a row written to the tables.

The table checks make the revision safe against a database created straight from
the models (a fresh SQLite test run) and safe to re-run after a partial failure —
SQLite has no transactional DDL.
"""

from alembic import op
import sqlalchemy as sa

from app.services.personal_items_service import (
    backfill_personal_items_from_json,
    rebuild_personal_items_json,
)


# revision identifiers, used by Alembic.
revision = "20261129_personal_items"
down_revision = "20261129_user_cameras"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)

    if not inspector.has_table("user_quick_notes"):
        op.create_table(
            "user_quick_notes",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("client_id", sa.String(length=64), nullable=False),
            sa.Column("text", sa.String(length=200), nullable=False),
            sa.Column("done", sa.Boolean(), nullable=False),
            sa.Column("position", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "user_id", "client_id", name="uq_user_quick_notes_user_client"
            ),
        )
        op.create_index(
            "ix_user_quick_notes_user_position",
            "user_quick_notes",
            ["user_id", "position"],
            unique=False,
        )

    if not inspector.has_table("user_reminders"):
        op.create_table(
            "user_reminders",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("client_id", sa.String(length=64), nullable=False),
            sa.Column("reminder_date", sa.Date(), nullable=False),
            sa.Column("title", sa.String(length=120), nullable=False),
            sa.Column("kind", sa.String(length=16), nullable=False),
            sa.Column("note", sa.String(length=300), nullable=True),
            sa.Column("done", sa.Boolean(), nullable=False),
            sa.Column("position", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "user_id", "client_id", name="uq_user_reminders_user_client"
            ),
        )
        op.create_index(
            "ix_user_reminders_user_date_position",
            "user_reminders",
            ["user_id", "reminder_date", "position"],
            unique=False,
        )

    if not inspector.has_table("user_watchlist"):
        op.create_table(
            "user_watchlist",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("symbol", sa.String(length=24), nullable=False),
            sa.Column("label", sa.String(length=40), nullable=True),
            sa.Column("position", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "user_id", "symbol", name="uq_user_watchlist_user_symbol"
            ),
        )
        op.create_index(
            "ix_user_watchlist_user_position",
            "user_watchlist",
            ["user_id", "position"],
            unique=False,
        )

    backfill_personal_items_from_json(conn)


def downgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)

    # Rows written after the deploy live only in the tables.
    rebuild_personal_items_json(conn)

    for table in ("user_watchlist", "user_reminders", "user_quick_notes"):
        if inspector.has_table(table):
            op.drop_table(table)
