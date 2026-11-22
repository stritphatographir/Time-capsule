"""Назначает пользователя администратором: python -m app.make_admin ana@example.com

Через API админом стать нельзя, регистрация всегда создаёт обычного пользователя.
"""
import sys

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database import engine
from app.models import User


def main(login: str) -> None:
    login = login.lower()
    with Session(engine()) as db:
        user = db.scalar(select(User).where(or_(User.email == login, User.username == login)))
        if user is None:
            raise SystemExit(f"User {login!r} was not found.")
        user.role = "admin"
        db.commit()
        print(f"{user.username} is now an administrator.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python -m app.make_admin <email or username>")
    main(sys.argv[1])
