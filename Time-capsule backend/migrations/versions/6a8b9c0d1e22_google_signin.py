"""Add Google identity and optional password hashes."""
from alembic import op
import sqlalchemy as sa

revision = "6a8b9c0d1e22"
down_revision = "5d275d99ea11"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("google_sub", sa.String(255), nullable=True))
    op.create_unique_constraint("uq_users_google_sub", "users", ["google_sub"])
    op.alter_column("users", "password_hash", existing_type=sa.String(100), nullable=True)


def downgrade():
    # Preserve accounts on rollback. Each receives a hash of a discarded random
    # password, so the old NOT NULL schema remains safe for password login.
    import bcrypt
    import secrets
    connection = op.get_bind()
    ids = connection.execute(sa.text("SELECT id FROM users WHERE password_hash IS NULL")).scalars().all()
    for user_id in ids:
        disabled_hash = bcrypt.hashpw(secrets.token_bytes(32), bcrypt.gensalt()).decode()
        connection.execute(sa.text("UPDATE users SET password_hash = :hash WHERE id = :id"),
                           {"hash": disabled_hash, "id": user_id})
    op.alter_column("users", "password_hash", existing_type=sa.String(100), nullable=False)
    op.drop_constraint("uq_users_google_sub", "users", type_="unique")
    op.drop_column("users", "google_sub")
