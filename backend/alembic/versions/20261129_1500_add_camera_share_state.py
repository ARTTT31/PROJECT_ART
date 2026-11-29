"""Camera shares wait for the recipient

Revision ID: 20261129_camera_shares
Revises: 20261129_personal_items
Create Date: 2026-11-29 15:00:00.000000

A share used to copy the camera straight into the recipient's account. It now
lands as a ``pending`` row: ``GET /cameras`` ignores it until the recipient
accepts, which keeps an unwanted camera (and its credentials) out of their wall.

``shared_by_name`` marks a camera this account did not add itself, so the UI can
show only its general details. Both columns are additive with defaults, so the
existing rows stay valid and ``downgrade()`` only drops them.
"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "20261129_camera_shares"
down_revision = "20261129_personal_items"
branch_labels = None
depends_on = None


def _columns() -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns("user_cameras")}


def upgrade() -> None:
    # SQLite has no transactional DDL, so a re-run after a partial failure has to
    # tolerate columns that already exist.
    existing = _columns()
    if "status" not in existing:
        op.add_column(
            "user_cameras",
            sa.Column("status", sa.String(length=16), nullable=False, server_default="active"),
        )
    if "shared_by_name" not in existing:
        op.add_column(
            "user_cameras",
            sa.Column("shared_by_name", sa.String(length=120), nullable=True),
        )


def downgrade() -> None:
    existing = _columns()
    if "shared_by_name" in existing:
        op.drop_column("user_cameras", "shared_by_name")
    if "status" in existing:
        op.drop_column("user_cameras", "status")
