"""Create independent AI Studio preview drafts.

Revision ID: ai20261217_studio_drafts
Revises: delete20261016_requests
"""
from alembic import op
import sqlalchemy as sa

revision = "ai20261217_studio_drafts"
down_revision = "delete20261016_requests"
branch_labels = None
depends_on = None


def upgrade():
    # Development/runtime create_all may already have created the new table.
    if sa.inspect(op.get_bind()).has_table("ai_studio_drafts"):
        return
    op.create_table(
        "ai_studio_drafts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(255), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("service_id", sa.String(32), nullable=False),
        sa.Column("style_id", sa.String(32), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("reference_present", sa.Boolean(), nullable=False),
        sa.Column("price_kzt", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_ai_studio_drafts_user_id", "ai_studio_drafts", ["user_id"])


def downgrade():
    op.drop_index("ix_ai_studio_drafts_user_id", table_name="ai_studio_drafts")
    op.drop_table("ai_studio_drafts")
