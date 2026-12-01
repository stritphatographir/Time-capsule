from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("role IN ('user', 'admin')", name="valid_role"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    # Уникальность email и username гарантирует сама база, а не только проверка в коде.
    email: Mapped[str] = mapped_column(String(254), unique=True)
    username: Mapped[str] = mapped_column(String(30), unique=True)
    # Здесь лежит только bcrypt-хеш. Пароль в открытом виде нигде не хранится.
    password_hash: Mapped[str | None] = mapped_column(String(100))
    google_sub: Mapped[str | None] = mapped_column(String(255), unique=True)
    role: Mapped[str] = mapped_column(String(10), default="user", server_default="user")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    display_name: Mapped[str | None] = mapped_column(String(100))
    bio: Mapped[str | None] = mapped_column(String(280))
    avatar_file: Mapped[str | None] = mapped_column(String(80), unique=True)
    avatar_mime: Mapped[str | None] = mapped_column(String(30))

    @property
    def avatar_url(self) -> str | None:
        if self.avatar_file:
            return f"/avatars/{self.avatar_file}"
        return None

    capsules: Mapped[list["Capsule"]] = relationship(back_populates="owner", cascade="all, delete-orphan", passive_deletes=True)


class Capsule(Base):
    __tablename__ = "capsules"
    __table_args__ = (
        CheckConstraint("open_at > created_at", name="valid_open_date"),
        CheckConstraint("opened_at IS NULL OR opened_at >= open_at", name="valid_seal"),
        CheckConstraint("reflection IS NULL OR opened_at IS NOT NULL", name="reflection_after_opening"),
        Index("ix_capsules_open_at_id", "open_at", "id"),
        CheckConstraint("visibility IN ('private', 'friends', 'public')", name="valid_visibility"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(100))
    message: Mapped[str] = mapped_column(String(5000))
    # Если песню убрали через PATCH, в колонке должен остаться SQL NULL.
    song: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    prediction: Mapped[str | None] = mapped_column(String(240))
    reflection: Mapped[str | None] = mapped_column(String(1500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    open_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # open_at — запланированная дата, opened_at — когда читатель снял печать.
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # NULL бывает только у капсул, созданных до появления пользователей. Их видит только админ.
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    visibility: Mapped[str] = mapped_column(String(10), default="private", server_default="private")
    hide_open_date: Mapped[bool] = mapped_column(default=False, server_default="false")
    members: Mapped[list["CapsuleMember"]] = relationship(passive_deletes="all")
    owner: Mapped["User | None"] = relationship(back_populates="capsules")
    notes: Mapped[list["CapsuleNote"]] = relationship(back_populates="capsule", cascade="all, delete-orphan", passive_deletes=True)
    recipients: Mapped[list["Recipient"]] = relationship(back_populates="capsule", cascade="all, delete-orphan", passive_deletes=True)


class Recipient(Base):
    __tablename__ = "recipients"
    __table_args__ = (UniqueConstraint("capsule_id", "email", name="uq_capsule_recipient"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    capsule_id: Mapped[int] = mapped_column(ForeignKey("capsules.id", ondelete="CASCADE"))
    email: Mapped[str] = mapped_column(String(254))
    name: Mapped[str | None] = mapped_column(String(100))
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    capsule: Mapped[Capsule] = relationship(back_populates="recipients")


class CapsuleNote(Base):
    __tablename__ = "capsule_notes"
    __table_args__ = (
        CheckConstraint("length(trim(signature)) > 0 AND length(trim(text)) > 0", name="nonempty_note"),
        Index("ix_capsule_notes_capsule_id_id", "capsule_id", "id"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    capsule_id: Mapped[int] = mapped_column(ForeignKey("capsules.id", ondelete="CASCADE"))
    signature: Mapped[str] = mapped_column(String(80))
    text: Mapped[str] = mapped_column(String(600))
    capsule: Mapped[Capsule] = relationship(back_populates="notes")


class Friendship(Base):
    __tablename__ = "friendships"
    __table_args__ = (
        UniqueConstraint("low_id", "high_id", name="uq_friendship_pair"),
        CheckConstraint("low_id < high_id", name="ordered_friendship_pair"),
        CheckConstraint("sender_id IN (low_id, high_id)", name="valid_friendship_sender"),
        Index("ix_friendships_high_id", "high_id"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    low_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    high_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    sender_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def receiver_id(self) -> int:
        return self.high_id if self.sender_id == self.low_id else self.low_id


class CapsuleMember(Base):
    __tablename__ = "capsule_members"
    __table_args__ = (
        CheckConstraint("role IN ('recipient', 'contributor')", name="valid_member_role"),
        Index("ix_capsule_members_user_id", "user_id"),
    )
    capsule_id: Mapped[int] = mapped_column(ForeignKey("capsules.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    role: Mapped[str] = mapped_column(String(12), primary_key=True)
    user: Mapped[User] = relationship()


class Media(Base):
    __tablename__ = "media"
    id: Mapped[int] = mapped_column(primary_key=True)
    capsule_id: Mapped[int] = mapped_column(ForeignKey("capsules.id", ondelete="CASCADE"), index=True)
    uploader_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    filename: Mapped[str] = mapped_column(String(80), unique=True)
    mime: Mapped[str] = mapped_column(String(30))
    size: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    @property
    def kind(self) -> str:
        return "photo" if self.mime.startswith("image/") else "audio"

    @property
    def url(self) -> str:
        return f"/media/{self.id}"


class Activity(Base):
    __tablename__ = "activities"
    __table_args__ = (
        CheckConstraint("type IN ('sealed', 'opened', 'friends')", name="valid_activity_type"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[str] = mapped_column(String(10))
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    friend_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    capsule_id: Mapped[int | None] = mapped_column(ForeignKey("capsules.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    actor: Mapped[User] = relationship(foreign_keys=[actor_id])
    friend: Mapped[User | None] = relationship(foreign_keys=[friend_id])
    capsule: Mapped[Capsule | None] = relationship()


Index("ix_activities_actor_feed", Activity.actor_id, Activity.created_at.desc(), Activity.id.desc())


class Reaction(Base):
    __tablename__ = "reactions"
    __table_args__ = (CheckConstraint("emoji IN ('heart','tear','laugh','wow','fire')", name="valid_reaction"),)
    capsule_id: Mapped[int] = mapped_column(ForeignKey("capsules.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    emoji: Mapped[str] = mapped_column(String(5))


class Comment(Base):
    __tablename__ = "comments"
    id: Mapped[int] = mapped_column(primary_key=True)
    capsule_id: Mapped[int] = mapped_column(ForeignKey("capsules.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    text: Mapped[str] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    author: Mapped[User] = relationship()


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("user_id", "ready_capsule_id", name="uq_notification_ready"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    ready_capsule_id: Mapped[int | None] = mapped_column(ForeignKey("capsules.id", ondelete="CASCADE"))
    type: Mapped[str] = mapped_column(String(30))
    payload: Mapped[dict] = mapped_column(JSONB)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    @property
    def read(self) -> bool:
        return self.read_at is not None
