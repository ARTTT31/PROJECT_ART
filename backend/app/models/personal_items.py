"""Per-account dashboard lists as real tables.

Three widget lists used to live as whole-document JSON columns on ``users``:
quick notes (``quick_notes``), planner reminders (``personal_reminders``) and
the watchlist (``watchlist``). Every save replaced the entire list, so two
devices could silently overwrite each other with no way to tell which row was
lost — the same problem finance had before its 2026-11-27 migration.

These tables keep the widget contract unchanged (one whole-list replace) but
store one row per entry, which gives every row a stable identity, a real
per-account index and an order that survives concurrent reads. The legacy JSON
columns stay in place for one release as the rollback target; nothing reads or
writes them once the endpoints move to ``PersonalItemsService``.

Column names deliberately differ from the API field names: ``client_id`` is the
id the browser generated, and ``reminder_date`` avoids shadowing the ``date``
builtin.
"""

from datetime import date

from sqlalchemy import Boolean, Date, ForeignKey, Index, Integer, String
from sqlalchemy import UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class QuickNoteRow(Base, TimestampMixin):
    """One item of the dashboard "โน้ตด่วน / To-do วันนี้" list."""

    __tablename__ = "user_quick_notes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # The id the browser already uses; unique per account, not globally.
    client_id: Mapped[str] = mapped_column(String(64))
    text: Mapped[str] = mapped_column(String(200))
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    # The widget renders its list in this order; a set of rows has none.
    position: Mapped[int] = mapped_column(Integer, default=0)

    __table_args__ = (
        UniqueConstraint("user_id", "client_id", name="uq_user_quick_notes_user_client"),
        Index("ix_user_quick_notes_user_position", "user_id", "position"),
    )

    user = relationship("User", back_populates="quick_note_rows")


class PersonalReminderRow(Base, TimestampMixin):
    """One dated planner entry (ธุระ / ลาหยุด / อื่น ๆ)."""

    __tablename__ = "user_reminders"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    client_id: Mapped[str] = mapped_column(String(64))
    reminder_date: Mapped[date] = mapped_column(Date)
    title: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(16), default="errand")
    note: Mapped[str | None] = mapped_column(String(300))
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    # Keeps insertion order inside one day; the API sorts by date first.
    position: Mapped[int] = mapped_column(Integer, default=0)

    __table_args__ = (
        UniqueConstraint("user_id", "client_id", name="uq_user_reminders_user_client"),
        Index(
            "ix_user_reminders_user_date_position",
            "user_id",
            "reminder_date",
            "position",
        ),
    )

    user = relationship("User", back_populates="reminder_rows")


class WatchlistRow(Base, TimestampMixin):
    """One symbol followed by the watchlist widget."""

    __tablename__ = "user_watchlist"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # The symbol is the natural key: the widget never follows one twice.
    symbol: Mapped[str] = mapped_column(String(24))
    label: Mapped[str | None] = mapped_column(String(40))
    position: Mapped[int] = mapped_column(Integer, default=0)

    __table_args__ = (
        UniqueConstraint("user_id", "symbol", name="uq_user_watchlist_user_symbol"),
        Index("ix_user_watchlist_user_position", "user_id", "position"),
    )

    user = relationship("User", back_populates="watchlist_rows")
