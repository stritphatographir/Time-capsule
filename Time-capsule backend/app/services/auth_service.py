from functools import lru_cache

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.exceptions import DuplicateUserError, InvalidCredentialsError
from app.models import User
from app.schemas.user import UserLogin, UserRegister
from app.security import create_access_token, hash_password, verify_password
from app.services.capsule_service import utcnow

@lru_cache
def _dummy_hash() -> str:
    # Проверяем пароль по этому хешу, когда пользователя нет, чтобы время ответа не выдавало,
    # существует ли такой email.
    return hash_password("not-a-real-password")


def register_user(db: Session, payload: UserRegister) -> User:
    taken = db.scalar(select(User).where(or_(User.email == payload.email, User.username == payload.username)))
    if taken is not None:
        field = "email" if taken.email == payload.email else "username"
        raise DuplicateUserError(f"This {field} is already registered.")
    # Роль не берём из запроса: иначе любой мог бы зарегистрироваться админом.
    user = User(email=payload.email, username=payload.username, display_name=payload.display_name,
                password_hash=hash_password(payload.password), role="user", created_at=utcnow())
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        # Два одинаковых запроса пришли одновременно: уникальные индексы в базе остановят второй.
        db.rollback()
        raise DuplicateUserError("This email or username is already registered.")
    return user


def login_user(db: Session, payload: UserLogin) -> tuple[str, User]:
    user = db.scalar(select(User).where(or_(User.email == payload.login, User.username == payload.login)))
    ok = verify_password(payload.password, user.password_hash if user else _dummy_hash())
    if user is None or not ok:
        # Одно и то же сообщение для неверного логина и неверного пароля.
        raise InvalidCredentialsError("Incorrect login or password.")
    return create_access_token(user.id), user


def update_profile(db, user, payload):
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(user, field, value)
    db.commit()
    return user
