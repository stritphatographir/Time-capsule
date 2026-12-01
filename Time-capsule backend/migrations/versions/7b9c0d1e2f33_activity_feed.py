"""Enforce activity types and index feed lookups."""

import sqlalchemy as sa
from alembic import op

revision = "7b9c0d1e2f33"
down_revision = "6a8b9c0d1e22"
branch_labels = None
depends_on = None


def upgrade():
    op.create_check_constraint("valid_activity_type", "activities", "type IN ('sealed', 'opened', 'friends')")
    op.create_index(
        "ix_activities_actor_feed", "activities",
        ["actor_id", sa.text("created_at DESC"), sa.text("id DESC")],
    )
    op.create_index("ix_activities_friend_id", "activities", ["friend_id"])


def downgrade():
    op.drop_index("ix_activities_friend_id", table_name="activities")
    op.drop_index("ix_activities_actor_feed", table_name="activities")
    op.drop_constraint("valid_activity_type", "activities", type_="check")
