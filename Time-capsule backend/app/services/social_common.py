from datetime import datetime, timezone

from sqlalchemy import case, or_, select

from app.models import Activity, Friendship, Notification


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def friend_ids(user_id):
    return select(case((Friendship.low_id == user_id, Friendship.high_id), else_=Friendship.low_id)).where(
        or_(Friendship.low_id == user_id, Friendship.high_id == user_id),
        Friendship.accepted_at.is_not(None),
    )


def notify(db, user_id, kind, **payload):
    if user_id is not None:
        db.add(Notification(user_id=user_id, type=kind, payload=payload, created_at=utcnow()))


def record_activity(db, kind, actor_id, *, capsule_id=None, friend_id=None):
    db.add(Activity(type=kind, actor_id=actor_id, friend_id=friend_id, capsule_id=capsule_id, created_at=utcnow()))