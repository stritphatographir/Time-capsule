"""Зависимости FastAPI: кто делает запрос и что ему разрешено."""
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.database import DB
from app.exceptions import NotAuthenticatedError, PermissionDeniedError
from app.models import User
from app.security import decode_access_token

# auto_error=False: ошибку 401 в нужном формате выбрасываем сами.
bearer_scheme = HTTPBearer(auto_error=False, description="JWT из POST /auth/login")


def get_optional_user(
    db: DB, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)]
) -> User | None:
    if credentials is None:
        return None
    user_id = decode_access_token(credentials.credentials)
    user = db.get(User, user_id) if user_id is not None else None
    if user is None:
        # Токен подписан верно, но пользователя уже удалили. Это тоже 401.
        raise NotAuthenticatedError("Invalid or expired token.")
    return user


OptionalUser = Annotated[User | None, Depends(get_optional_user)]


def get_current_user(user: OptionalUser) -> User:
    if user is None:
        raise NotAuthenticatedError("Authentication required.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_admin(user: CurrentUser) -> User:
    if user.role != "admin":
        raise PermissionDeniedError("Administrator access required.")
    return user


AdminUser = Annotated[User, Depends(require_admin)]
