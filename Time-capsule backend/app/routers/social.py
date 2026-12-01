from typing import Annotated

from fastapi import APIRouter, Path, Query

from app.auth import CurrentUser
from app.database import DB
from app.routers.capsules import CapsuleId
from app.schemas.capsule import CapsuleDetail, ReactionOut, Username
from app.schemas.social import (
    CommentIn, CommentOut, FeedOut, FriendRequest, FriendRequests, FriendTarget,
    MyStats, NotificationOut, Profile, ReactionIn, UnreadCount,
)
from app.schemas.user import UserCard
from app.services import capsule_service, friend_service, social_service

router = APIRouter(tags=["Social"])
RecordId = Annotated[int, Path(ge=1)]


@router.get("/users/search", response_model=list[UserCard] | Profile)
def search(db: DB, user: CurrentUser, q: Annotated[str | None, Query(min_length=1, max_length=100)] = None):
    if q is None:
        return social_service.profile(db, user, "search")
    return social_service.search_users(db, q)


@router.get("/users/{username}", response_model=Profile)
def profile(db: DB, user: CurrentUser, username: Username):
    return social_service.profile(db, user, username)


@router.get("/friends", response_model=list[UserCard])
def friends(db: DB, user: CurrentUser):
    return friend_service.list_friends(db, user)


@router.get("/friends/requests", response_model=FriendRequests)
def requests(db: DB, user: CurrentUser):
    return friend_service.list_requests(db, user)


@router.post("/friends/requests", response_model=FriendRequest, status_code=201)
def send_request(db: DB, user: CurrentUser, payload: FriendTarget):
    return friend_service.send_request(db, user, payload.username)


@router.post("/friends/requests/{request_id}/accept", response_model=UserCard)
def accept_request(db: DB, user: CurrentUser, request_id: RecordId):
    return friend_service.accept_request(db, user, request_id)


@router.delete("/friends/requests/{request_id}", status_code=204)
def delete_request(db: DB, user: CurrentUser, request_id: RecordId):
    friend_service.delete_request(db, user, request_id)


@router.delete("/friends/{username}", status_code=204)
def delete_friend(db: DB, user: CurrentUser, username: Username):
    friend_service.delete_friend(db, user, username)


@router.get("/public/capsules/{capsule_id}", response_model=CapsuleDetail)
def public_capsule(db: DB, capsule_id: CapsuleId):
    return capsule_service.get_capsule(db, capsule_id, None)


@router.get("/feed", response_model=FeedOut, response_model_exclude_unset=True)
def feed(db: DB, user: CurrentUser, before: Annotated[int | None, Query(ge=1)] = None,
         limit: Annotated[int, Query(ge=1, le=100)] = 20):
    return social_service.feed(db, user, before, limit)


@router.put("/capsules/{capsule_id}/reaction", response_model=ReactionOut)
def react(db: DB, user: CurrentUser, capsule_id: CapsuleId, payload: ReactionIn):
    return social_service.change_reaction(db, user, capsule_id, payload.emoji)


@router.delete("/capsules/{capsule_id}/reaction", response_model=ReactionOut)
def remove_reaction(db: DB, user: CurrentUser, capsule_id: CapsuleId):
    return social_service.change_reaction(db, user, capsule_id, None)


@router.get("/capsules/{capsule_id}/comments", response_model=list[CommentOut])
def comments(db: DB, user: CurrentUser, capsule_id: CapsuleId,
             limit: Annotated[int, Query(ge=1, le=100)] = 50,
             before: Annotated[int | None, Query(ge=1)] = None):
    return social_service.list_comments(db, user, capsule_id, limit, before)


@router.post("/capsules/{capsule_id}/comments", response_model=CommentOut, status_code=201)
def comment(db: DB, user: CurrentUser, capsule_id: CapsuleId, payload: CommentIn):
    return social_service.add_comment(db, user, capsule_id, payload.text)


@router.delete("/comments/{comment_id}", status_code=204)
def delete_comment(db: DB, user: CurrentUser, comment_id: RecordId):
    social_service.delete_comment(db, user, comment_id)


@router.get("/notifications", response_model=list[NotificationOut])
def notifications(db: DB, user: CurrentUser, limit: Annotated[int, Query(ge=1, le=100)] = 30):
    return social_service.list_notifications(db, user, limit)


@router.get("/notifications/unread-count", response_model=UnreadCount)
def unread_count(db: DB, user: CurrentUser):
    return social_service.unread_count(db, user)


@router.post("/notifications/read-all", status_code=204)
def read_all(db: DB, user: CurrentUser):
    social_service.mark_all_read(db, user)


@router.post("/notifications/{id}/read", status_code=204)
def read_notification(db: DB, user: CurrentUser, id: RecordId):
    social_service.mark_read(db, user, id)


@router.get("/me/stats", response_model=MyStats)
def stats(db: DB, user: CurrentUser):
    return social_service.stats(db, user)
