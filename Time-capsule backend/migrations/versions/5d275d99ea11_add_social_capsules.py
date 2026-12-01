"""add social capsules

Revision ID: 5d275d99ea11
Revises: a3f1c9d27b40
Create Date: 2026-12-01 23:51:22.302132

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = '5d275d99ea11'
down_revision: Union[str, Sequence[str], None] = 'a3f1c9d27b40'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('friendships',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('low_id', sa.Integer(), nullable=False),
        sa.Column('high_id', sa.Integer(), nullable=False),
        sa.Column('sender_id', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('accepted_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint('low_id < high_id', name='ordered_friendship_pair'),
        sa.CheckConstraint('sender_id IN (low_id, high_id)', name='valid_friendship_sender'),
        sa.ForeignKeyConstraint(['high_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['low_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['sender_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('low_id', 'high_id', name='uq_friendship_pair'),
    )
    op.create_index('ix_friendships_high_id', 'friendships', ['high_id'], unique=False)
    op.create_table('activities',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('type', sa.String(length=10), nullable=False),
        sa.Column('actor_id', sa.Integer(), nullable=False),
        sa.Column('friend_id', sa.Integer(), nullable=True),
        sa.Column('capsule_id', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['actor_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['capsule_id'], ['capsules.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['friend_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_activities_actor_id'), 'activities', ['actor_id'], unique=False)
    op.create_index(op.f('ix_activities_capsule_id'), 'activities', ['capsule_id'], unique=False)
    op.create_table('capsule_members',
        sa.Column('capsule_id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('role', sa.String(length=12), nullable=False),
        sa.CheckConstraint("role IN ('recipient', 'contributor')", name='valid_member_role'),
        sa.ForeignKeyConstraint(['capsule_id'], ['capsules.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('capsule_id', 'user_id', 'role'),
    )
    op.create_index('ix_capsule_members_user_id', 'capsule_members', ['user_id'], unique=False)
    op.create_table('comments',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('capsule_id', sa.Integer(), nullable=False),
        sa.Column('author_id', sa.Integer(), nullable=False),
        sa.Column('text', sa.String(length=500), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['author_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['capsule_id'], ['capsules.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_comments_capsule_id'), 'comments', ['capsule_id'], unique=False)
    op.create_table('media',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('capsule_id', sa.Integer(), nullable=False),
        sa.Column('uploader_id', sa.Integer(), nullable=True),
        sa.Column('filename', sa.String(length=80), nullable=False),
        sa.Column('mime', sa.String(length=30), nullable=False),
        sa.Column('size', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['capsule_id'], ['capsules.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['uploader_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('filename'),
    )
    op.create_index(op.f('ix_media_capsule_id'), 'media', ['capsule_id'], unique=False)
    op.create_table('notifications',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('ready_capsule_id', sa.Integer(), nullable=True),
        sa.Column('type', sa.String(length=30), nullable=False),
        sa.Column('payload', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column('read_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['ready_capsule_id'], ['capsules.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('user_id', 'ready_capsule_id', name='uq_notification_ready'),
    )
    op.create_index(op.f('ix_notifications_user_id'), 'notifications', ['user_id'], unique=False)
    op.create_table('reactions',
        sa.Column('capsule_id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('emoji', sa.String(length=5), nullable=False),
        sa.CheckConstraint("emoji IN ('heart','tear','laugh','wow','fire')", name='valid_reaction'),
        sa.ForeignKeyConstraint(['capsule_id'], ['capsules.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('capsule_id', 'user_id'),
    )
    op.add_column('capsules', sa.Column('visibility', sa.String(length=10), server_default='private', nullable=False))
    op.add_column('capsules', sa.Column('hide_open_date', sa.Boolean(), server_default='false', nullable=False))
    op.add_column('users', sa.Column('display_name', sa.String(length=100), nullable=True))
    op.add_column('users', sa.Column('bio', sa.String(length=280), nullable=True))
    op.add_column('users', sa.Column('avatar_file', sa.String(length=80), nullable=True))
    op.add_column('users', sa.Column('avatar_mime', sa.String(length=30), nullable=True))
    op.create_check_constraint("valid_visibility", "capsules", "visibility IN ('private', 'friends', 'public')")
    op.create_unique_constraint("uq_users_avatar_file", "users", ["avatar_file"])


def downgrade() -> None:
    op.drop_constraint("uq_users_avatar_file", "users", type_="unique")
    op.drop_constraint("valid_visibility", "capsules", type_="check")
    op.drop_column('users', 'avatar_mime')
    op.drop_column('users', 'avatar_file')
    op.drop_column('users', 'bio')
    op.drop_column('users', 'display_name')
    op.drop_column('capsules', 'hide_open_date')
    op.drop_column('capsules', 'visibility')
    op.drop_table('reactions')
    op.drop_index(op.f('ix_notifications_user_id'), table_name='notifications')
    op.drop_table('notifications')
    op.drop_index(op.f('ix_media_capsule_id'), table_name='media')
    op.drop_table('media')
    op.drop_index(op.f('ix_comments_capsule_id'), table_name='comments')
    op.drop_table('comments')
    op.drop_index('ix_capsule_members_user_id', table_name='capsule_members')
    op.drop_table('capsule_members')
    op.drop_index(op.f('ix_activities_capsule_id'), table_name='activities')
    op.drop_index(op.f('ix_activities_actor_id'), table_name='activities')
    op.drop_table('activities')
    op.drop_index('ix_friendships_high_id', table_name='friendships')
    op.drop_table('friendships')
