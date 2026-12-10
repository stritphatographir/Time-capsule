from datetime import datetime
from enum import Enum
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import BeforeValidator, ConfigDict, Field, model_validator

from app.schemas.base import CamelModel
from app.schemas.user import UserCard

Visibility = Literal["private", "friends", "public"]
MemberRole = Literal["recipient", "contributor"]
Emoji = Literal["heart", "tear", "laugh", "wow", "fire"]
Username = Annotated[str, Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9_]+$")]


class MediaOut(CamelModel):
    id: int
    kind: Literal["photo", "audio"]
    mime: str
    size: int
    url: str
    created_at: datetime


class MemberOut(CamelModel):
    user: UserCard
    role: MemberRole


class ReactionOut(CamelModel):
    reaction_counts: dict[Emoji, int]
    my_reaction: Emoji | None


class CapsuleStatus(str, Enum):
    sealed = "sealed"
    ready = "ready"  # Срок уже наступил, но письмо ещё никто не открыл.
    opened = "opened"


APPLE_MEDIA_DOMAINS = ("apple.com", "mzstatic.com")


def apple_media_url(value: object) -> str | None:
    """Keep only links to Apple's media servers: the page loads them straight into <img> and <audio>."""
    if not isinstance(value, str) or len(value) > 1000:
        return None
    try:
        url = urlsplit(value)
        host = url.hostname or ""
        if url.scheme != "https" or url.username is not None or url.port not in (None, 443):
            return None
    except ValueError:
        return None
    if any(host == domain or host.endswith(f".{domain}") for domain in APPLE_MEDIA_DOMAINS):
        return value
    return None


MediaUrl = Annotated[str | None, BeforeValidator(apple_media_url)]


class Song(CamelModel):
    title: str = Field(min_length=1, max_length=200)
    artist: str = Field(min_length=1, max_length=200)
    preview_url: MediaUrl = None
    artwork: MediaUrl = None


class CapsuleCreate(CamelModel):
    visibility: Visibility = "private"
    hide_open_date: bool = False
    recipient_usernames: list[Username] = Field(default_factory=list, max_length=20)
    contributor_usernames: list[Username] = Field(default_factory=list, max_length=20)
    title: str = Field(min_length=1, max_length=100)
    message: str = Field(min_length=1, max_length=5000)
    prediction: str | None = Field(default=None, min_length=1, max_length=240)
    open_at: datetime
    song: Song | None = None

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "title": "A letter to myself",
                "prediction": "I will be teaching art.",
                "message": "Dear me,\nI hope the project is finished.",
                "openAt": "2030-01-01T12:00:00Z",
                "song": {"title": "Here Comes the Sun", "artist": "The Beatles"},
            }
        }
    )


class CapsuleUpdate(CamelModel):
    """Частичное обновление (PATCH): передаются только изменяемые поля."""

    title: str | None = Field(default=None, min_length=1, max_length=100)
    message: str | None = Field(default=None, min_length=1, max_length=5000)
    prediction: str | None = Field(default=None, min_length=1, max_length=240)
    open_at: datetime | None = None
    visibility: Visibility | None = None
    song: Song | None = None  # В PATCH явный null убирает песню.

    @model_validator(mode="after")
    def check_fields(self):
        if not self.model_fields_set:
            raise ValueError("Send at least one field to update.")
        for name in ("title", "message", "open_at", "visibility"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null.")
        return self


class CapsuleOut(ReactionOut):
    visibility: Visibility
    mystery: bool
    owner: UserCard | None
    my_role: Literal["owner", "recipient", "contributor", "viewer"]
    media_count: int
    comment_count: int
    id: int
    title: str
    created_at: datetime
    prediction: str | None = Field(default=None, min_length=1, max_length=240)
    open_at: datetime | None
    opened_at: datetime | None = None
    status: CapsuleStatus
    reflection: str | None = None
    recipient_count: int
    message: str | None = None
    song: Song | None = None


class Reflection(CamelModel):
    text: str = Field(min_length=1, max_length=1500)


class SignedNote(CamelModel):
    signature: str = Field(min_length=1, max_length=80)
    text: str = Field(min_length=1, max_length=600)


class NoteCount(CamelModel):
    note_count: int


class CapsuleDetail(CapsuleOut):
    media: list[MediaOut]
    members: list[MemberOut]
    note_count: int
    notes: list[SignedNote]
