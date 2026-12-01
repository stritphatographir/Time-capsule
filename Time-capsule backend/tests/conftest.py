"""Каждый тест получает свою схему PostgreSQL и накатывает на неё миграции."""
import os
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.schema import CreateSchema, DropSchema

from app.database import engine
from app.main import app

from app.services.rate_limit import AuthRateLimiter

TEST_SECRET = "test-secret-" + "x" * 52


def register_and_login(api, username, password="correct-horse-1"):
    """Создаёт пользователя и возвращает заголовок Authorization с его токеном."""
    body = {"email": f"{username}@example.com", "username": username, "password": password}
    assert api.post("/auth/register", json=body).status_code == 201
    token = api.post("/auth/login", json={"login": username, "password": password}).json()["accessToken"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def db_api(monkeypatch):
    """Клиент без токена. На нём проверяем 401. Остальные фикстуры строятся поверх него."""
    monkeypatch.setenv("JWT_SECRET", TEST_SECRET)
    app.state.auth_rate_limiter = AuthRateLimiter()
    monkeypatch.setenv("BCRYPT_ROUNDS", "4")
    url = make_url(os.environ["TEST_DATABASE_URL"]).set(drivername="postgresql+psycopg")
    admin = create_engine(url)
    schema = "test_" + uuid4().hex
    with admin.begin() as connection:
        connection.execute(CreateSchema(schema))
    try:
        scoped = url.update_query_dict({"options": "-csearch_path=" + schema})
        monkeypatch.setenv("DATABASE_URL", scoped.render_as_string(hide_password=False))
        engine.cache_clear()
        command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
        with TestClient(app) as api:
            yield api
    finally:
        engine().dispose()
        engine.cache_clear()
        with admin.begin() as connection:
            connection.execute(DropSchema(schema, cascade=True))
        admin.dispose()


@pytest.fixture
def anon(db_api):
    return db_api


@pytest.fixture
def client(db_api):
    """Обычный пользователь alice. Все старые тесты работают от её имени."""
    alice = TestClient(app)
    alice.headers.update(register_and_login(alice, "alice"))
    return alice


@pytest.fixture
def make_client(db_api):
    """Фабрика клиентов для других пользователей: у каждого свой токен, база общая."""
    def factory(username):
        other = TestClient(app)
        other.headers.update(register_and_login(other, username))
        return other
    return factory
