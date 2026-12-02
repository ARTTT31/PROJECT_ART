"""Remove the retired AI Copilot storage

Revision ID: 20261202_remove_ai_copilot
Revises: 20261201_camera_share_origin
Create Date: 2026-12-02 10:00:00.000000

The Copilot endpoints (`/api/v1/ai/chat`, `/ai/settings`) no longer exist, so the
daily quota table and the four per-account provider columns have no reader or
writer. The deployment-wide vision model used by the holiday PDF/image import
lives in the environment, not on the user row.

``downgrade()`` recreates the empty structures so an older image can still boot
against this schema; it cannot restore the individual keys, which were sealed
with a key that is not part of the migration.
"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "20261202_remove_ai_copilot"
down_revision = "20261201_camera_share_origin"
branch_labels = None
depends_on = None

_AI_USER_COLUMNS = (
    ("ai_provider", sa.String(length=20)),
    ("ai_api_key_enc", sa.Text()),
    ("ai_base_url", sa.String(length=500)),
    ("ai_model", sa.String(length=100)),
)


def _columns(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "ai_usage" in inspector.get_table_names():
        op.drop_table("ai_usage")

    existing = _columns("users")
    for name, _type in _AI_USER_COLUMNS:
        if name in existing:
            with op.batch_alter_table("users") as batch:
                batch.drop_column(name)


def downgrade() -> None:
    existing = _columns("users")
    for name, column_type in _AI_USER_COLUMNS:
        if name not in existing:
            with op.batch_alter_table("users") as batch:
                batch.add_column(sa.Column(name, column_type, nullable=True))

    inspector = sa.inspect(op.get_bind())
    if "ai_usage" not in inspector.get_table_names():
        op.create_table(
            "ai_usage",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "user_id",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("day", sa.String(length=10), nullable=False),
            sa.Column("requests", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(), nullable=True),
            sa.Column("updated_at", sa.DateTime(), nullable=True),
            sa.UniqueConstraint("user_id", "day", name="uq_ai_usage_user_day"),
        )
        op.create_index("ix_ai_usage_id", "ai_usage", ["id"])
        op.create_index("ix_ai_usage_user_id", "ai_usage", ["user_id"])
        op.create_index("ix_ai_usage_day", "ai_usage", ["day"])
