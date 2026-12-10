import os
from datetime import datetime, timedelta, timezone
from typing import get_args

from sqlalchemy import and_, case, extract, func, or_, select, true
from sqlalchemy.orm import Session, selectinload

from app.models import Capsule, CapsuleMember, CapsuleNote, Comment, Media, Reaction, User
from app.exceptions import (
    AlreadyOpenedError,
    CapsuleLockedError,
    CapsuleNotEditableError,
    CapsuleNotFoundError,
    FieldError,
    InvalidOpenDateError,
    NoteLimitError,
    PermissionDeniedError,
)
from app.schemas.capsule import CapsuleCreate, CapsuleStatus, CapsuleUpdate, Emoji, SignedNote
from app.services import storage
from app.services.social_common import friend_ids, notify, record_activity, utcnow

# Для короткого показа можно задать CAPSULE_MIN_LEAD_SECONDS=5.
MIN_LEAD = timedelta(seconds=int(os.getenv("CAPSULE_MIN_LEAD_SECONDS", "60")))
MAX_LEAD = timedelta(days=365 * 50)
CARD_LOADERS = (
    selectinload(Capsule.owner),
    selectinload(Capsule.members),
    selectinload(Capsule.recipients),
)


def _as_utc(value: datetime) -> datetime:
    """Дату без часового пояса считаем заданной в UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    try:
        return value.astimezone(timezone.utc)
    except OverflowError:
        raise InvalidOpenDateError("Choose a date within the next 50 years.") from None


def _check_open_at(open_at: datetime) -> None:
    now = utcnow()
    if open_at < now + MIN_LEAD:
        seconds = int(MIN_LEAD.total_seconds())
        raise InvalidOpenDateError(f"The opening date must be at least {seconds} seconds from now.")
    if open_at > now + MAX_LEAD:
        raise InvalidOpenDateError("Choose a date within the next 50 years.")


def get_record(db: Session, capsule_id: int, *, lock=False) -> Capsule:
    query = select(Capsule).where(Capsule.id == capsule_id)
    # Перед записью берём блокировку на капсулу: иначе два запроса могут занять последнее место.
    row = db.scalar(query.with_for_update() if lock else query)
    if row is None:
        raise CapsuleNotFoundError(f"Capsule {capsule_id} was not found.")
    return row


def check_access(row: Capsule, user: User) -> None:
    """Капсулу может менять и читать её владелец или администратор."""
    if user.role != "admin" and row.owner_id != user.id:
        raise PermissionDeniedError("You do not have access to this capsule.")


def get_authorized(db: Session, capsule_id: int, user: User, *, lock=False) -> Capsule:
    row = get_record(db, capsule_id, lock=lock)
    check_access(row, user)
    return row


def member_filter(user_id, role=None):
    query = select(CapsuleMember.capsule_id).where(
        CapsuleMember.capsule_id == Capsule.id, CapsuleMember.user_id == user_id,
    )
    if role is not None:
        query = query.where(CapsuleMember.role == role)
    return query.exists()


def visible_capsules(user):
    if user is None:
        return and_(Capsule.opened_at.is_not(None), Capsule.visibility == "public")
    if user.role == "admin":
        return true()
    return or_(
        Capsule.owner_id == user.id, member_filter(user.id),
        and_(Capsule.opened_at.is_not(None), or_(
            Capsule.visibility == "public",
            and_(Capsule.visibility == "friends", Capsule.owner_id.in_(friend_ids(user.id))),
        )),
    )


def get_visible(db, capsule_id, user, *, lock=False):
    query = select(Capsule).where(Capsule.id == capsule_id, visible_capsules(user))
    row = db.scalar(query.with_for_update() if lock else query)
    if row is None:
        raise CapsuleNotFoundError(f"Capsule {capsule_id} was not found.")
    return row


def member_roles(row, user):
    if user is None:
        return set()
    return {member.role for member in row.members if member.user_id == user.id}


def _batch_counts(db, model, ids):
    if not ids:
        return {}
    return dict(db.execute(select(model.capsule_id, func.count()).where(
        model.capsule_id.in_(ids),
    ).group_by(model.capsule_id)).tuples().all())


def _batch_reactions(db, ids, user):
    if not ids:
        return {}, {}
    counts = {}
    for capsule_id, emoji, count in db.execute(
        select(Reaction.capsule_id, Reaction.emoji, func.count()).where(
            Reaction.capsule_id.in_(ids),
        ).group_by(Reaction.capsule_id, Reaction.emoji)
    ):
        counts.setdefault(capsule_id, dict.fromkeys(get_args(Emoji), 0))[emoji] = count
    mine = {}
    if user is not None:
        mine = dict(db.execute(select(Reaction.capsule_id, Reaction.emoji).where(
            Reaction.capsule_id.in_(ids), Reaction.user_id == user.id,
        )).tuples().all())
    return counts, mine


def _reaction_fields(counts, mine, capsule_id):
    return {
        "reaction_counts": counts.get(capsule_id) or dict.fromkeys(get_args(Emoji), 0),
        "my_reaction": mine.get(capsule_id),
    }


def reaction_data(db, capsule_id, user):
    counts, mine = _batch_reactions(db, [capsule_id], user)
    return _reaction_fields(counts, mine, capsule_id)


def capsule_cards(db, rows, now, user):
    rows = list(rows)
    ids = {row.id for row in rows}
    opened_ids = {row.id for row in rows if row.opened_at is not None}
    media = _batch_counts(db, Media, ids)
    comments = _batch_counts(db, Comment, opened_ids)
    counts, mine = _batch_reactions(db, opened_ids, user)
    return {
        row.id: _capsule_card(
            row, now, user, media.get(row.id, 0), comments.get(row.id, 0),
            _reaction_fields(counts, mine, row.id),
        ) for row in rows
    }


def capsule_card(db, row, now, user):
    return capsule_cards(db, [row], now, user)[row.id]


def _capsule_card(row, now, user, media_count, comment_count, reactions):
    # Даже когда срок наступил, письмо остаётся закрытым, пока кто-нибудь не снимет печать.
    opened = row.opened_at is not None
    status = "opened" if opened else ("ready" if row.open_at <= now else "sealed")
    is_owner = user is not None and row.owner_id == user.id
    roles = member_roles(row, user)
    role = next((role for role in ("recipient", "contributor") if role in roles), "viewer")
    privileged = is_owner or (user is not None and user.role == "admin")
    hide_date = row.hide_open_date and not privileged and status == "sealed"
    return dict(
        id=row.id, title=row.title, created_at=row.created_at, open_at=None if hide_date else row.open_at,
        opened_at=row.opened_at if opened else None, status=status, recipient_count=len(row.recipients),
        message=row.message if opened else None, song=row.song if opened else None,
        prediction=row.prediction if opened else None, reflection=row.reflection if opened else None,
        owner=row.owner, visibility=row.visibility, mystery=row.hide_open_date,
        my_role="owner" if is_owner else role, media_count=media_count, comment_count=comment_count,
        **reactions,
    )


def require_sealed(row):
    if row.opened_at is not None or row.open_at <= utcnow():
        raise CapsuleNotEditableError("Only a sealed capsule can be edited.")


def create_capsule(db: Session, payload: CapsuleCreate, user: User):
    values = payload.model_dump(exclude={"recipient_usernames", "contributor_usernames"})
    members = []
    errors = []
    for role, field, usernames in (
        ("recipient", "recipientUsernames", payload.recipient_usernames),
        ("contributor", "contributorUsernames", payload.contributor_usernames),
    ):
        if not usernames:
            continue
        accepted = dict(db.execute(select(User.username, User.id).where(
            User.id.in_(friend_ids(user.id)), User.username.in_([name.lower() for name in usernames]),
        )).tuples().all())
        for index, username in enumerate(usernames):
            member_id = accepted.get(username.lower())
            if member_id is None:
                errors.append({"field": f"body.{field}.{index}", "message": "Choose an accepted friend."})
            else:
                members.append((member_id, role))
    if errors:
        raise FieldError(errors)
    values["open_at"] = _as_utc(payload.open_at)
    _check_open_at(values["open_at"])
    row = Capsule(**values, created_at=utcnow(), owner_id=user.id)
    db.add(row)
    db.flush()
    for member_id, role in dict.fromkeys(members):
        db.add(CapsuleMember(capsule_id=row.id, user_id=member_id, role=role))
        notify(db, member_id, "capsule_member", actor=user, capsule=row, role=role)
    record_activity(db, "sealed", user.id, capsule_id=row.id)
    db.commit()
    return capsule_card(db, row, utcnow(), user)


def list_capsules(db: Session, user: User, status=None, search=None, limit=20, offset=0, scope="mine"):
    now = utcnow()
    query = select(Capsule).options(*CARD_LOADERS)
    if scope == "inbox":
        query = query.where(member_filter(user.id))
    elif scope == "all":
        query = query.where(visible_capsules(user))
    elif user.role != "admin":
        # Обычный пользователь видит в списке только свои капсулы.
        query = query.where(Capsule.owner_id == user.id)
    if status == CapsuleStatus.opened:
        query = query.where(Capsule.opened_at.is_not(None))
    elif status in (CapsuleStatus.ready, CapsuleStatus.sealed):
        due = Capsule.open_at <= now
        query = query.where(Capsule.opened_at.is_(None), due if status == CapsuleStatus.ready else ~due)
    if search:
        query = query.where(Capsule.title.icontains(search, autoescape=True))
    order_date = Capsule.open_at
    if scope != "mine" and user.role != "admin":
        hidden = and_(Capsule.hide_open_date, Capsule.owner_id != user.id, Capsule.open_at > now)
        order_date = case((hidden, None), else_=Capsule.open_at)
    rows = db.scalars(query.order_by(order_date.asc().nulls_last(), Capsule.id).limit(limit).offset(offset))
    return list(capsule_cards(db, rows, now, user).values())


MAX_NOTES = 20


def note_count(db, capsule_id):
    return db.scalar(select(func.count()).select_from(CapsuleNote).where(CapsuleNote.capsule_id == capsule_id))


def capsule_detail(db, row, now, user):
    data = capsule_card(db, row, now, user)
    data["members"] = db.scalars(select(CapsuleMember).options(selectinload(CapsuleMember.user)).where(
        CapsuleMember.capsule_id == row.id,
    ).order_by(CapsuleMember.user_id, CapsuleMember.role)).all()
    data["media"] = []
    if row.opened_at is None:
        return {**data, "note_count": note_count(db, row.id), "notes": []}
    data["media"] = db.scalars(select(Media).where(Media.capsule_id == row.id).order_by(Media.id)).all()
    query = select(CapsuleNote.signature, CapsuleNote.text).where(CapsuleNote.capsule_id == row.id)
    notes = db.execute(query.order_by(CapsuleNote.id)).mappings().all()
    return {**data, "note_count": len(notes), "notes": notes}


def get_capsule(db, capsule_id, user):
    return capsule_detail(db, get_visible(db, capsule_id, user), utcnow(), user)


def add_note(db: Session, capsule_id: int, payload: SignedNote, user: User):
    row = get_visible(db, capsule_id, user, lock=True)
    if user.role != "admin" and row.owner_id != user.id and "contributor" not in member_roles(row, user):
        raise PermissionDeniedError("Only the owner, a contributor or an admin can add notes.")
    require_sealed(row)
    count = note_count(db, row.id)
    if count >= MAX_NOTES:
        raise NoteLimitError(f"A capsule can hold at most {MAX_NOTES} notes.")
    db.add(CapsuleNote(capsule_id=row.id, **payload.model_dump()))
    db.commit()
    return {"note_count": count + 1}


def update_capsule(db, capsule_id, payload: CapsuleUpdate, user):
    row = get_authorized(db, capsule_id, user, lock=True)
    changes = payload.model_dump(exclude_unset=True)
    if changes.keys() != {"visibility"}:
        require_sealed(row)
    if "open_at" in changes:
        changes["open_at"] = _as_utc(changes["open_at"])
        _check_open_at(changes["open_at"])
    for field, value in changes.items():
        setattr(row, field, value)
    db.commit()
    return capsule_card(db, row, utcnow(), user)


def delete_capsule(db, capsule_id, user):
    row = get_authorized(db, capsule_id, user, lock=True)
    files = db.scalars(select(Media.filename).where(Media.capsule_id == row.id)).all()
    db.delete(row)
    db.commit()
    for filename in files:
        storage.remove_file(filename)


def open_capsule(db, capsule_id, user):
    row = get_record(db, capsule_id, lock=True)
    roles = member_roles(row, user)
    if "recipient" not in roles:
        check_access(row, user)
    if row.opened_at is not None:
        raise AlreadyOpenedError("This capsule has already been opened.")
    now = utcnow()
    if now < row.open_at:
        if row.hide_open_date and row.owner_id != user.id and user.role != "admin":
            raise CapsuleLockedError("This capsule is not ready to open.")
        raise CapsuleLockedError(f"This capsule cannot be opened before {row.open_at.isoformat()}.")
    row.opened_at = now
    record_activity(db, "opened", user.id, capsule_id=row.id)
    db.commit()
    return capsule_detail(db, row, now, user)


def record_reflection(db, capsule_id, text, user):
    row = get_authorized(db, capsule_id, user, lock=True)
    if row.opened_at is None:
        raise CapsuleLockedError("Open your capsule before reflecting on it.")
    row.reflection = text
    db.commit()
    return capsule_card(db, row, utcnow(), user)


def anniversaries(db, day, limit, offset, user):
    # Годовщину считаем по дню открытия в UTC, независимо от часового пояса базы.
    opened_utc = func.timezone("UTC", Capsule.opened_at)
    query = select(Capsule).options(*CARD_LOADERS).where(
        extract("month", opened_utc) == day.month,
        extract("day", opened_utc) == day.day,
        extract("year", opened_utc) < day.year,
    )
    if user.role != "admin":
        query = query.where(Capsule.owner_id == user.id)
    rows = db.scalars(query.order_by(Capsule.opened_at.desc(), Capsule.id).limit(limit).offset(offset))
    return list(capsule_cards(db, rows, utcnow(), user).values())
