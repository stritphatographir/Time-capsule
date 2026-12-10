import os
import re
from functools import lru_cache

from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport.requests import Request
from google.oauth2 import id_token

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.exceptions import DuplicateUserError, GoogleUnavailableError, InvalidCredentialsError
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
    ok = verify_password(payload.password, user.password_hash if user and user.password_hash else _dummy_hash())
    if user is None or not user.password_hash or not ok:
        # Одно и то же сообщение для неверного логина и неверного пароля.
        raise InvalidCredentialsError("Incorrect login or password.")
    return create_access_token(user.id), user


def update_profile(db, user, payload):
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(user, field, value)
    db.commit()
    return user


def login_google(db: Session, credential: str) -> tuple[str, User]:
    client_id = os.getenv("GOOGLE_CLIENT_ID")
    if not client_id:
        raise GoogleUnavailableError("Google sign-in is not configured.")
    try:
        claims = id_token.verify_oauth2_token(credential, Request(), audience=client_id)
        if (claims.get("iss") not in ("accounts.google.com", "https://accounts.google.com")
                or claims.get("email_verified") is not True
                or not isinstance(claims.get("sub"), str) or not claims["sub"]
                or len(claims["sub"]) > 255
                or not isinstance(claims.get("email"), str)
                or "@" not in claims["email"] or len(claims["email"]) > 254):
            raise ValueError("Invalid Google claims")
    except TransportError:
        raise GoogleUnavailableError("Google is not responding. Try again in a moment.") from None
    except (GoogleAuthError, ValueError):
        raise InvalidCredentialsError("Invalid Google credential.") from None
    subject, email = claims["sub"], claims["email"].lower()
    user = db.scalar(select(User).where(User.google_sub == subject))
    if user is None:
        user = db.scalar(select(User).where(func.lower(User.email) == email))
        if user is not None:
            if user.google_sub is not None:
                raise InvalidCredentialsError("Invalid Google credential.")
            user.google_sub = subject
        else:
            base = re.sub(r"[^a-z0-9_]", "", email.split("@", 1)[0])[:30]
            if len(base) < 3:
                base = (base + "user")[:30]
            username, suffix = base, 0
            while db.scalar(select(User.id).where(func.lower(User.username) == username)) is not None:
                suffix += 1
                tail = str(suffix)
                username = base[:30 - len(tail)] + tail
            name = claims.get("name")
            user = User(email=email, username=username, google_sub=subject,
                        display_name=name[:100] if isinstance(name, str) and name else None,
                        password_hash=None, role="user", created_at=utcnow())
            db.add(user)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise DuplicateUserError("This email or username is already registered.") from None
    return create_access_token(user.id), user
