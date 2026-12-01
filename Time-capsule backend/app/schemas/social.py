from datetime import datetime
from typing import Literal

from pydantic import Field

from app.schemas.base import CamelModel
from app.schemas.capsule import CapsuleOut, Emoji, Username
from app.schemas.user import UserCard, UserProfile


class FriendTarget(CamelModel):
    username: Username


class FriendRequest(CamelModel):
    id: int
    from_user: UserCard = Field(serialization_alias="from")
    to_user: UserCard = Field(serialization_alias="to")
    created_at: datetime


class FriendRequests(CamelModel):
    incoming: list[FriendRequest]
    outgoing: list[FriendRequest]


class ProfileStats(CamelModel):
    sealed: int
    opened: int


class Profile(CamelModel):
    user: UserProfile
    friendship: Literal["none", "friends", "outgoing", "incoming", "self"]
    stats: ProfileStats
    capsules: list[CapsuleOut]


class ActivityOut(CamelModel):
    id: int
    type: Literal["sealed", "opened", "friends"]
    actor: UserCard
    created_at: datetime
    capsule: CapsuleOut | None = None
    friend: UserCard | None = None


class FeedOut(CamelModel):
    items: list[ActivityOut]
    next_before: int | None


class ReactionIn(CamelModel):
    emoji: Emoji


class CommentIn(CamelModel):
    text: str = Field(min_length=1, max_length=500)


class CommentOut(CommentIn):
    id: int
    author: UserCard
    created_at: datetime


class NotificationOut(CamelModel):
    id: int
    type: str
    payload: dict
    read: bool
    created_at: datetime


class UnreadCount(CamelModel):
    count: int


class MyStats(ProfileStats):
    ready: int
    inbox: int
    friends: int
    next_open_at: datetime | None
    predictions: int