"""Add users.fuel_history column for FuelCalcWidget cross-device sync

Revision ID: 20261229_user_fuel_history
Revises: 20261202_user_company_holidays
Create Date: 2026-12-29 15:35:00.000000
"""

from alembic import op
import sqlalchemy as sa


revision = "20261229_user_fuel_history"
down_revision = "20261202_user_company_holidays"
branch_labels = None
depends_on = None


def _columns(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns(table)}


def upgrade() -> None:
    if "fuel_history" not in _columns("users"):
        with op.batch_alter_table("users") as batch:
            batch.add_column(sa.Column("fuel_history", sa.Text(), nullable=True))


def downgrade() -> None:
    if "fuel_history" in _columns("users"):
        with op.batch_alter_table("users") as batch:
            batch.drop_column("fuel_history")
