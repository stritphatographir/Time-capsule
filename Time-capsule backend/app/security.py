"""Хеширование паролей (bcrypt) и JWT-токены. Секрет берём из переменной окружения."""
import os
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

ALGORITHM = "HS256"
TOKEN_LIFETIME = timedelta(minutes=int(os.getenv("ACCESS_TOKEN_MINUTES", "60")))


def jwt_secret() -> str:
    secret = os.environ.get("JWT_SECRET")
    if not secret or len(secret) < 32:
        raise RuntimeError("Set JWT_SECRET to a random string of at least 32 characters.")
    return secret


def hash_password(password: str) -> str:
    # bcrypt сам добавляет случайную соль и хранит её внутри хеша.
    # Раунды можно уменьшить только в тестах, чтобы они не ждали медленный хеш.
    rounds = int(os.getenv("BCRYPT_ROUNDS", "12"))
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds)).decode()


def verify_password(password: str, password_hash: str) -> bool:
    if len(password.encode()) > 72:  # bcrypt 5 бросает ValueError на длинных паролях
        return False
    return bcrypt.checkpw(password.encode(), password_hash.encode())


def create_access_token(user_id: int) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user_id), "iat": now, "exp": now + TOKEN_LIFETIME}
    return jwt.encode(payload, jwt_secret(), algorithm=ALGORITHM)


def decode_access_token(token: str) -> int | None:
    """Возвращает id пользователя или None, если токен поддельный, просроченный или битый."""
    try:
        payload = jwt.decode(token, jwt_secret(), algorithms=[ALGORITHM], options={"require": ["exp", "sub"]})
        return int(payload["sub"])
    except (jwt.PyJWTError, ValueError):
        return None
