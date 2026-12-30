"""Add share_expires_at column to user_cameras

Revision ID: 20261231_camera_share_expires_at
Revises: 20261229_user_fuel_history
Create Date: 2026-12-31 10:00:00.000000
"""

from alembic import op
import sqlalchemy as sa


revision = "20261231_camera_share_expires_at"
down_revision = "20261229_user_fuel_history"
branch_labels = None
depends_on = None


def _columns() -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns("user_cameras")}


def upgrade() -> None:
    if "share_expires_at" not in _columns():
        with op.batch_alter_table("user_cameras") as batch:
            batch.add_column(
                sa.Column("share_expires_at", sa.DateTime(timezone=True), nullable=True)
            )


def downgrade() -> None:
    if "share_expires_at" in _columns():
        with op.batch_alter_table("user_cameras") as batch:
            batch.drop_column("share_expires_at")
