"""Camera shares remember which camera they came from

Revision ID: 20261201_camera_share_origin
Revises: 20261129_camera_shares
Create Date: 2026-12-01 10:00:00.000000

A share is copied into the recipient's account, so the sender had no link back
to the copy: they could not list who holds their camera, and could not revoke
one. ``shared_from_id`` points a copy at the owner's row, which is what
``GET /cameras/{id}/shares`` and ``DELETE /cameras/{id}/shares/{share_id}`` read.

Additive and nullable: existing rows keep working (their shares simply predate
the link and are not listed), and ``downgrade()`` only drops the column.
"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "20261201_camera_share_origin"
down_revision = "20261129_camera_shares"
branch_labels = None
depends_on = None


def _columns() -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns("user_cameras")}


def upgrade() -> None:
    # SQLite has no transactional DDL, so a re-run after a partial failure has to
    # tolerate a column that already exists.
    if "shared_from_id" not in _columns():
        op.add_column(
            "user_cameras",
            sa.Column("shared_from_id", sa.Integer(), nullable=True),
        )
        op.create_foreign_key(
            "fk_user_cameras_shared_from_id",
            "user_cameras",
            "user_cameras",
            ["shared_from_id"],
            ["id"],
            ondelete="SET NULL",
        )
        op.create_index(
            "ix_user_cameras_shared_from_id",
            "user_cameras",
            ["shared_from_id"],
        )


def downgrade() -> None:
    existing = _columns()
    if "shared_from_id" in existing:
        op.drop_index("ix_user_cameras_shared_from_id", table_name="user_cameras")
        op.drop_constraint(
            "fk_user_cameras_shared_from_id", "user_cameras", type_="foreignkey"
        )
        op.drop_column("user_cameras", "shared_from_id")
