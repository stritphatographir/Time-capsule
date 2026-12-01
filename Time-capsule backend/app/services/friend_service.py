from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert

from app.exceptions import ConflictError, NotFoundError, PermissionDeniedError, FieldError
from app.models import Friendship, User
from app.services.social_common import friend_ids, notify, record_activity, utcnow


def find_user(db, username):
    target = db.scalar(select(User).where(User.username == username.lower()))
    if target is None:
        raise NotFoundError("User not found.")
    return target


def find_pair(db, first_id, second_id, *, lock=False):
    low_id, high_id = sorted((first_id, second_id))
    query = select(Friendship).where(Friendship.low_id == low_id, Friendship.high_id == high_id)
    return db.scalar(query.with_for_update() if lock else query)


def friendship_status(db, viewer, target):
    if viewer.id == target.id:
        return "self"
    row = find_pair(db, viewer.id, target.id)
    if row is None:
        return "none"
    if row.accepted_at:
        return "friends"
    return "outgoing" if row.sender_id == viewer.id else "incoming"


def list_friends(db, user):
    return db.scalars(select(User).where(User.id.in_(friend_ids(user.id))).order_by(User.username)).all()


def request_data(row, sender, receiver):
    return {
        "id": row.id,
        "from_user": sender,
        "to_user": receiver,
        "created_at": row.created_at,
    }


def list_requests(db, user):
    rows = db.scalars(select(Friendship).where(
        or_(Friendship.low_id == user.id, Friendship.high_id == user.id),
        Friendship.accepted_at.is_(None),
    ).order_by(Friendship.id.desc()).limit(100)).all()
    result = {"incoming": [], "outgoing": []}
    if rows:
        ids = {user_id for row in rows for user_id in (row.sender_id, row.receiver_id)}
        users = {person.id: person for person in db.scalars(select(User).where(User.id.in_(ids)))}
        for row in rows:
            direction = "outgoing" if row.sender_id == user.id else "incoming"
            result[direction].append(request_data(row, users[row.sender_id], users[row.receiver_id]))
    return result


def _accept(db, row, user):
    row.accepted_at = utcnow()
    notify(db, row.sender_id, "friend_accepted", userId=user.id, username=user.username)
    # Both participants and both sets of friends can see this shared event.
    record_activity(db, "friends", user.id, friend_id=row.sender_id)


def send_request(db, user, username):
    target = find_user(db, username)
    if target.id == user.id:
        raise FieldError([{"field": "body.username", "message": "Choose another user."}])
    low_id, high_id = sorted((user.id, target.id))
    request_id = db.scalar(insert(Friendship).values(
        low_id=low_id, high_id=high_id, sender_id=user.id, created_at=utcnow(),
    ).on_conflict_do_nothing(constraint="uq_friendship_pair").returning(Friendship.id))
    if request_id is not None:
        row = db.get(Friendship, request_id)
        notify(db, target.id, "friend_request", requestId=row.id, userId=user.id, username=user.username)
    else:
        row = find_pair(db, user.id, target.id, lock=True)
        if row is None:
            raise ConflictError("The request changed. Try again.")
        if row.accepted_at or row.sender_id == user.id:
            raise ConflictError("A friendship or outgoing request already exists.")
        _accept(db, row, user)
    data = request_data(row, db.get(User, row.sender_id), db.get(User, row.receiver_id))
    db.commit()
    return data


def _pending(db, user, request_id):
    row = db.scalar(select(Friendship).where(Friendship.id == request_id).with_for_update())
    if row is None or row.accepted_at or user.id not in (row.low_id, row.high_id):
        raise NotFoundError("Friend request not found.")
    return row


def accept_request(db, user, request_id):
    row = _pending(db, user, request_id)
    if row.receiver_id != user.id:
        raise PermissionDeniedError("Only the recipient can accept a friend request.")
    _accept(db, row, user)
    friend = db.get(User, row.sender_id)
    db.commit()
    return friend


def delete_request(db, user, request_id):
    db.delete(_pending(db, user, request_id))
    db.commit()


def delete_friend(db, user, username):
    target = find_user(db, username)
    row = find_pair(db, user.id, target.id, lock=True)
    if row is None or row.accepted_at is None:
        raise NotFoundError("Friendship not found.")
    db.delete(row)
    db.commit()