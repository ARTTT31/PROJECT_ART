"""Store imported company holiday calendars per user account

Revision ID: 20261202_user_company_holidays
Revises: 20261202_remove_ai_copilot
Create Date: 2026-12-02 18:00:00.000000

Previously ``/api/v1/planner/holidays`` stored one global JSON blob in
``system_settings`` (``company_holidays``), so any account saw and could edit
another account's uploaded calendar. Moving storage onto ``users.company_holidays``
keeps each account's imported calendar isolated to that account.
"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "20261202_user_company_holidays"
down_revision = "20261202_remove_ai_copilot"
branch_labels = None
depends_on = None


def _columns(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns(table)}


def upgrade() -> None:
    if "company_holidays" not in _columns("users"):
        with op.batch_alter_table("users") as batch:
            batch.add_column(sa.Column("company_holidays", sa.Text(), nullable=True))


def downgrade() -> None:
    if "company_holidays" in _columns("users"):
        with op.batch_alter_table("users") as batch:
            batch.drop_column("company_holidays")
