"""Пользователи и владелец капсулы.

Revision ID: a3f1c9d27b40
Revises: 847d963bf201
"""
from alembic import op
import sqlalchemy as sa

revision = "a3f1c9d27b40"
down_revision = "847d963bf201"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column("username", sa.String(length=30), nullable=False),
        sa.Column("password_hash", sa.String(length=100), nullable=False),
        sa.Column("role", sa.String(length=10), server_default="user", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("role IN ('user', 'admin')", name="valid_role"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("email"),
        sa.UniqueConstraint("username"),
    )
    # Колонка допускает NULL, чтобы миграция прошла и на базе, где уже есть капсулы без владельца.
    op.add_column("capsules", sa.Column("owner_id", sa.Integer(), nullable=True))
    op.create_foreign_key("fk_capsules_owner_id_users", "capsules", "users", ["owner_id"], ["id"], ondelete="CASCADE")
    op.create_index("ix_capsules_owner_id", "capsules", ["owner_id"])


def downgrade():
    op.drop_index("ix_capsules_owner_id", table_name="capsules")
    op.drop_constraint("fk_capsules_owner_id_users", "capsules", type_="foreignkey")
    op.drop_column("capsules", "owner_id")
    op.drop_table("users")
