from sqlalchemy import and_, func, literal, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import contains_eager, selectinload

from app.exceptions import CapsuleLockedError, CapsuleNotFoundError, NotFoundError, PermissionDeniedError
from app.models import Activity, Capsule, CapsuleMember, Comment, Notification, Reaction, User
from app.services import capsule_service, friend_service
from app.services.social_common import friend_ids, notification_actor, notify, utcnow


def search_users(db, prefix):
    return db.scalars(select(User).where(or_(
        User.username.istartswith(prefix, autoescape=True),
        User.display_name.istartswith(prefix, autoescape=True),
    )).order_by(User.username).limit(20)).all()


def profile(db, viewer, username):
    target = friend_service.find_user(db, username)
    available = (Capsule.owner_id == target.id, capsule_service.visible_capsules(viewer))
    opened = Capsule.opened_at.is_not(None)
    sealed_count, opened_count = db.execute(select(
        func.count().filter(~opened), func.count().filter(opened),
    ).where(*available)).one()
    album = select(Capsule).options(*capsule_service.CARD_LOADERS).where(*available, opened)
    if viewer.id != target.id:
        album = album.where(Capsule.visibility != "private")
    cards = db.scalars(album.order_by(
        Capsule.opened_at.desc(), Capsule.id.desc(),
    ).limit(50)).all()
    now = utcnow()
    return {
        "user": target, "friendship": friend_service.friendship_status(db, viewer, target),
        "stats": {"sealed": sealed_count, "opened": opened_count},
        "capsules": list(capsule_service.capsule_cards(db, cards, now, viewer).values()),
    }


def feed(db, user, before, limit):
    friends = friend_ids(user.id)
    sealed_visible = or_(Capsule.owner_id == user.id, and_(
        Capsule.visibility.in_(("friends", "public")), Capsule.owner_id.in_(friends),
    ))
    actor_visible = or_(Activity.actor_id == user.id, Activity.actor_id.in_(friends))
    audience = or_(
        and_(Activity.type == "friends", or_(
            actor_visible, Activity.friend_id == user.id, Activity.friend_id.in_(friends),
        )),
        and_(Activity.type == "sealed", actor_visible, Capsule.opened_at.is_(None), sealed_visible),
        and_(
            Activity.type == "opened",
            or_(actor_visible, Capsule.owner_id == user.id),
            capsule_service.visible_capsules(user),
        ),
    )
    query = select(Activity).outerjoin(Capsule, Activity.capsule_id == Capsule.id).where(audience)
    if before is not None:
        cursor = db.execute(query.with_only_columns(Activity.created_at, Activity.id).where(
            Activity.id == before,
        )).one_or_none()
        if cursor is None:
            return {"items": [], "next_before": None}
        query = query.where(or_(
            Activity.created_at < cursor.created_at,
            and_(Activity.created_at == cursor.created_at, Activity.id < cursor.id),
        ))
    activities = db.scalars(query.options(
        selectinload(Activity.actor),
        selectinload(Activity.friend),
        # Use the same capsule snapshot for visibility and serialization.
        contains_eager(Activity.capsule).options(*capsule_service.CARD_LOADERS),
    ).order_by(Activity.created_at.desc(), Activity.id.desc()).limit(limit + 1)).all()
    page = activities[:limit]
    cards = capsule_service.capsule_cards(
        db, (activity.capsule for activity in page if activity.capsule is not None), utcnow(), user,
    )
    items = []
    for activity in page:
        item = {"id": activity.id, "type": activity.type, "actor": activity.actor, "created_at": activity.created_at}
        if activity.capsule_id in cards:
            item["capsule"] = cards[activity.capsule_id]
        if activity.friend is not None:
            item["friend"] = activity.friend
        items.append(item)
    return {"items": items, "next_before": items[-1]["id"] if len(activities) > limit else None}


def require_opened(db, capsule_id, user, *, lock=False):
    row = capsule_service.get_visible(db, capsule_id, user, lock=lock)
    if row.opened_at is None:
        raise CapsuleLockedError("Break the seal first.")
    return row


def change_reaction(db, user, capsule_id, emoji):
    row = require_opened(db, capsule_id, user, lock=True)
    reaction = db.get(Reaction, (row.id, user.id))
    if emoji is None:
        if reaction is not None:
            db.delete(reaction)
    elif reaction is None or reaction.emoji != emoji:
        if reaction is None:
            db.add(Reaction(capsule_id=row.id, user_id=user.id, emoji=emoji))
        else:
            reaction.emoji = emoji
        if row.owner_id != user.id:
            notify(db, row.owner_id, "reaction", actor=user, capsule=row, emoji=emoji)
    db.flush()
    result = capsule_service.reaction_data(db, row.id, user)
    db.commit()
    return result


def list_comments(db, user, capsule_id, limit, before):
    require_opened(db, capsule_id, user)
    query = select(Comment).options(selectinload(Comment.author)).where(Comment.capsule_id == capsule_id)
    if before is not None:
        query = query.where(Comment.id < before)
    return db.scalars(query.order_by(Comment.id.desc()).limit(limit)).all()


def add_comment(db, user, capsule_id, text):
    row = require_opened(db, capsule_id, user, lock=True)
    comment = Comment(capsule_id=row.id, author_id=user.id, text=text, created_at=utcnow())
    db.add(comment)
    db.flush()
    if row.owner_id != user.id:
        notify(db, row.owner_id, "comment", actor=user, capsule=row, commentId=comment.id)
    db.commit()
    return comment


def delete_comment(db, user, comment_id):
    comment = db.get(Comment, comment_id)
    if comment is None:
        raise NotFoundError("Comment not found.")
    try:
        row = capsule_service.get_visible(db, comment.capsule_id, user, lock=True)
    except CapsuleNotFoundError:
        raise NotFoundError("Comment not found.") from None
    comment = db.get(Comment, comment_id, populate_existing=True)
    if comment is None:
        raise NotFoundError("Comment not found.")
    if user.role != "admin" and user.id not in (row.owner_id, comment.author_id):
        raise PermissionDeniedError("You cannot delete this comment.")
    db.delete(comment)
    db.commit()


def _generate_ready(db, user):
    now = utcnow()
    ready = select(
        literal(user.id), Capsule.id, literal("ready"),
        func.jsonb_build_object("capsuleId", Capsule.id, "capsuleTitle", Capsule.title), literal(now),
    ).where(
        Capsule.opened_at.is_(None), Capsule.open_at <= now,
        or_(Capsule.owner_id == user.id, capsule_service.member_filter(user.id, "recipient")),
        ~select(Notification.id).where(
            Notification.ready_capsule_id == Capsule.id, Notification.user_id == user.id,
        ).exists(),
    )
    db.execute(insert(Notification).from_select(
        ["user_id", "ready_capsule_id", "type", "payload", "created_at"], ready,
    ).on_conflict_do_nothing(constraint="uq_notification_ready"))


def list_notifications(db, user, limit):
    _generate_ready(db, user)
    rows = db.scalars(select(Notification).where(Notification.user_id == user.id).order_by(
        Notification.created_at.desc(), Notification.id.desc(),
    ).limit(limit)).all()
    items = _notification_items(db, rows)
    db.commit()
    return items


def _notification_items(db, rows):
    payloads = [row.payload.copy() for row in rows]
    for row, payload in zip(rows, payloads):
        if row.ready_capsule_id is not None:
            payload.setdefault("capsuleId", row.ready_capsule_id)
    actor_ids = {p["userId"] for p in payloads if "userId" in p and "actor" not in p}
    capsule_ids = {p["capsuleId"] for p in payloads if "capsuleId" in p and "capsuleTitle" not in p}
    actors = {
        actor.id: notification_actor(actor)
        for actor in db.scalars(select(User).where(User.id.in_(actor_ids)))
    } if actor_ids else {}
    titles = dict(db.execute(
        select(Capsule.id, Capsule.title).where(Capsule.id.in_(capsule_ids)),
    ).all()) if capsule_ids else {}

    items = []
    for row, payload in zip(rows, payloads):
        actor_id = payload.get("userId")
        capsule_id = payload.get("capsuleId")
        if actor_id in actors:
            payload.setdefault("actor", actors[actor_id])
        elif "username" in payload:
            payload.setdefault("actor", {"username": payload["username"], "displayName": None})
        if capsule_id in titles:
            payload.setdefault("capsuleTitle", titles[capsule_id])
        if row.type == "reaction" and "emoji" not in payload and capsule_id and actor_id:
            reaction = db.get(Reaction, (capsule_id, actor_id))
            if reaction is not None:
                payload["emoji"] = reaction.emoji
        if row.type == "capsule_member" and "role" not in payload and capsule_id:
            roles = db.scalars(select(CapsuleMember.role).where(
                CapsuleMember.capsule_id == capsule_id, CapsuleMember.user_id == row.user_id,
            )).all()
            if len(roles) == 1:
                payload["role"] = roles[0]
        items.append({
            "id": row.id, "type": row.type, "payload": payload,
            "read": row.read, "created_at": row.created_at,
        })
    return items


def unread_count(db, user):
    _generate_ready(db, user)
    count = db.scalar(select(func.count()).select_from(Notification).where(
        Notification.user_id == user.id, Notification.read_at.is_(None),
    ))
    db.commit()
    return {"count": count}


def mark_all_read(db, user):
    _generate_ready(db, user)
    db.execute(update(Notification).where(
        Notification.user_id == user.id, Notification.read_at.is_(None),
    ).values(read_at=utcnow()))
    db.commit()


def mark_read(db, user, notification_id):
    result = db.execute(update(Notification).where(
        Notification.id == notification_id, Notification.user_id == user.id,
    ).values(read_at=func.coalesce(Notification.read_at, utcnow())))
    if result.rowcount == 0:
        raise NotFoundError("Notification not found.")
    db.commit()


def stats(db, user):
    now = utcnow()
    opened = Capsule.opened_at.is_not(None)
    future = Capsule.open_at > now
    owned = Capsule.owner_id == user.id
    recipient = capsule_service.member_filter(user.id, "recipient")
    sealed, ready, opened_count, next_open, predictions = db.execute(select(
        func.count().filter(owned & ~opened & future),
        func.count().filter(~opened & ~future),
        func.count().filter(owned & opened),
        func.min(Capsule.open_at).filter(owned & ~opened & future),
        func.count().filter(owned & Capsule.prediction.is_not(None)),
    ).where(or_(owned, and_(recipient, ~opened, ~future)))).one()
    friends = db.scalar(select(func.count()).select_from(friend_ids(user.id).subquery()))
    inbox = db.scalar(select(func.count()).select_from(Capsule).where(capsule_service.member_filter(user.id)))
    return {
        "sealed": sealed, "ready": ready, "opened": opened_count, "inbox": inbox, "friends": friends,
        "next_open_at": next_open, "predictions": predictions,
    }
