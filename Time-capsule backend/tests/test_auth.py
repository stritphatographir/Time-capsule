"""Регистрация, вход, токены и права доступа."""
from datetime import datetime, timedelta, timezone

import jwt
from sqlalchemy import text

from app import make_admin, security
from app.database import engine
from app.services import capsule_service
from tests.conftest import TEST_SECRET, register_and_login

USER = {"email": "ana@example.com", "username": "ana", "password": "correct-horse-1"}


def future(days=30):
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def next_year(day):
    """Тот же день и месяц в следующем году (для 29 февраля берём ближайший високосный)."""
    year = day.year + 1
    while True:
        try:
            return day.replace(year=year)
        except ValueError:
            year += 1


def make_capsule(api, **overrides):
    body = {"title": "Mine", "message": "Dear me", "openAt": future()}
    body.update(overrides)
    response = api.post("/capsules", json=body)
    assert response.status_code == 201
    return response.json()["id"]


def error_code(response):
    return response.json()["error"]["code"]


# ---------- регистрация ----------

def test_register_returns_user_without_password(anon):
    response = anon.post("/auth/register", json=USER)
    assert response.status_code == 201
    data = response.json()
    assert data["email"] == "ana@example.com" and data["username"] == "ana" and data["role"] == "user"
    assert "password" not in data and "passwordHash" not in data


def test_password_is_stored_as_hash(anon):
    anon.post("/auth/register", json=USER)
    with engine().connect() as db:
        stored = db.execute(text("SELECT password_hash FROM users WHERE username = 'ana'")).scalar_one()
    assert stored != USER["password"] and USER["password"] not in stored
    assert stored.startswith("$2")  # формат bcrypt
    assert security.verify_password(USER["password"], stored)


def test_same_password_gets_different_hashes(anon):
    anon.post("/auth/register", json=USER)
    anon.post("/auth/register", json={**USER, "email": "b@example.com", "username": "bob"})
    with engine().connect() as db:
        hashes = db.execute(text("SELECT password_hash FROM users")).scalars().all()
    assert len(set(hashes)) == 2  # у каждого хеша своя соль


def test_register_duplicate_email_returns_409_case_insensitive(anon):
    anon.post("/auth/register", json=USER)
    response = anon.post("/auth/register", json={**USER, "email": "ANA@Example.com", "username": "other"})
    assert response.status_code == 409
    assert error_code(response) == "duplicate_user"


def test_register_duplicate_username_returns_409(anon):
    anon.post("/auth/register", json=USER)
    response = anon.post("/auth/register", json={**USER, "email": "other@example.com", "username": "ANA"})
    assert response.status_code == 409
    assert "username" in response.json()["error"]["message"]


def test_register_invalid_data_returns_422(anon):
    response = anon.post("/auth/register", json={"email": "nope", "username": "a b", "password": "short"})
    assert response.status_code == 422
    fields = {f["field"] for f in response.json()["error"]["fields"]}
    assert fields == {"body.email", "body.username", "body.password"}


def test_register_rejects_password_over_72_bytes(anon):
    assert anon.post("/auth/register", json={**USER, "password": "a" * 73}).status_code == 422
    # 40 русских букв это 80 байт, хотя символов меньше 72.
    assert anon.post("/auth/register", json={**USER, "password": "ы" * 40}).status_code == 422


def test_register_cannot_choose_role(anon):
    response = anon.post("/auth/register", json={**USER, "role": "admin"})
    assert response.status_code == 201
    assert response.json()["role"] == "user"


# ---------- вход ----------

def test_login_returns_bearer_token_for_email_and_username(anon):
    anon.post("/auth/register", json=USER)
    for login in ("ana@example.com", "ANA", "ana"):
        response = anon.post("/auth/login", json={"login": login, "password": USER["password"]})
        assert response.status_code == 200
        body = response.json()
        assert body["tokenType"] == "bearer" and body["accessToken"]
    payload = jwt.decode(body["accessToken"], TEST_SECRET, algorithms=["HS256"])
    assert payload["sub"] == "1" and "exp" in payload
    assert "password" not in payload and "email" not in payload  # токен читается всеми, секретов в нём нет


def test_login_wrong_password_and_unknown_user_look_the_same(anon):
    anon.post("/auth/register", json=USER)
    wrong = anon.post("/auth/login", json={"login": "ana", "password": "wrong-password"})
    unknown = anon.post("/auth/login", json={"login": "ghost", "password": "wrong-password"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    assert error_code(wrong) == "invalid_credentials"
    assert wrong.headers["WWW-Authenticate"] == "Bearer"


def test_login_missing_fields_returns_422(anon):
    assert anon.post("/auth/login", json={"login": "ana"}).status_code == 422


# ---------- защищённые эндпоинты ----------

def test_protected_endpoints_require_token(anon):
    calls = [
        ("get", "/capsules"), ("post", "/capsules"), ("get", "/capsules/1"), ("patch", "/capsules/1"),
        ("delete", "/capsules/1"), ("post", "/capsules/1/open"), ("put", "/capsules/1/reflection"),
        ("post", "/capsules/1/notes"), ("get", "/capsules/anniversaries"),
        ("get", "/capsules/1/recipients"), ("post", "/capsules/1/recipients"),
        ("delete", "/capsules/1/recipients/1"), ("get", "/auth/me"),
    ]
    for method, path in calls:
        response = getattr(anon, method)(path)
        assert response.status_code == 401, (method, path)
        assert error_code(response) == "not_authenticated"
        assert response.headers["WWW-Authenticate"] == "Bearer"


def test_public_endpoints_stay_open(anon):
    assert anon.get("/healthz").status_code == 200
    assert anon.get("/", follow_redirects=False).status_code == 307
    assert anon.post("/auth/login", json={"login": "x", "password": "y"}).status_code == 401  # не 403 и не 404


def test_valid_token_gives_access(client):
    me = client.get("/auth/me")
    assert me.status_code == 200 and me.json()["username"] == "alice"
    assert client.get("/capsules").status_code == 200


def test_garbage_and_foreign_tokens_return_401(anon):
    forged = jwt.encode({"sub": "1", "exp": datetime.now(timezone.utc) + timedelta(hours=1)}, "x" * 40, algorithm="HS256")
    for header in ("Bearer not-a-jwt", f"Bearer {forged}", "Basic abc", "Bearer"):
        response = anon.get("/auth/me", headers={"Authorization": header})
        assert response.status_code == 401, header


def test_token_without_signature_is_rejected(anon):
    anon.post("/auth/register", json=USER)
    unsigned = jwt.encode({"sub": "1", "exp": datetime.now(timezone.utc) + timedelta(hours=1)}, None, algorithm="none")
    assert anon.get("/auth/me", headers={"Authorization": f"Bearer {unsigned}"}).status_code == 401


def test_expired_token_returns_401(anon, monkeypatch):
    anon.post("/auth/register", json=USER)
    monkeypatch.setattr(security, "TOKEN_LIFETIME", timedelta(seconds=-5))
    token = anon.post("/auth/login", json={"login": "ana", "password": USER["password"]}).json()["accessToken"]
    response = anon.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


def test_token_of_deleted_user_returns_401(client):
    with engine().begin() as db:
        db.execute(text("DELETE FROM users"))
    assert client.get("/auth/me").status_code == 401


# ---------- права: владелец и администратор ----------

def test_capsule_gets_owner_and_list_shows_only_own(client, make_client):
    bob = make_client("bob")
    make_capsule(client, title="Alice 1")
    make_capsule(client, title="Alice 2")
    make_capsule(bob, title="Bob 1")
    assert [c["title"] for c in client.get("/capsules").json()] == ["Alice 1", "Alice 2"]
    assert [c["title"] for c in bob.get("/capsules").json()] == ["Bob 1"]


def test_user_cannot_read_modify_or_delete_foreign_capsule(client, make_client):
    capsule_id = make_capsule(client)
    bob = make_client("bob")
    base = f"/capsules/{capsule_id}"
    assert bob.get(base).status_code == 404
    responses = [
        bob.patch(base, json={"title": "Hacked"}), bob.delete(base),
        bob.post(f"{base}/open"), bob.put(f"{base}/reflection", json={"text": "x"}),
        bob.get(f"{base}/recipients"), bob.post(f"{base}/recipients", json={"email": "x@example.com"}),
        bob.delete(f"{base}/recipients/1"),
        bob.post(f"{base}/media", files={"file": ("a.gif", b"GIF89a" + bytes(20), "image/gif")}),
    ]
    # Ответ такой же, как для несуществующей капсулы: чужой не узнаёт, что она есть.
    for response in responses:
        assert response.status_code == 404
        assert error_code(response) == "capsule_not_found"
    # Ничего не изменилось, капсула цела.
    assert client.get(base).json()["title"] == "Mine"


def test_forbidden_requests_do_not_change_state(client, make_client):
    capsule_id = make_capsule(client)
    client.post(f"/capsules/{capsule_id}/recipients", json={"email": "friend@example.com"})
    bob = make_client("bob")
    assert bob.delete(f"/capsules/{capsule_id}/recipients/1").status_code == 404
    assert len(client.get(f"/capsules/{capsule_id}/recipients").json()) == 1


def test_missing_capsule_is_404_not_403(client):
    assert client.get("/capsules/999").status_code == 404
    assert client.delete("/capsules/999").status_code == 404


def test_stranger_cannot_add_note_to_foreign_capsule(client, make_client):
    capsule_id = make_capsule(client)
    bob = make_client("bob")
    response = bob.post(f"/capsules/{capsule_id}/notes", json={"signature": "Bob", "text": "Hi!"})
    assert response.status_code == 404
    assert bob.get(f"/capsules/{capsule_id}").status_code == 404


def test_owner_can_manage_own_capsule(client):
    capsule_id = make_capsule(client)
    assert client.patch(f"/capsules/{capsule_id}", json={"title": "New"}).status_code == 200
    assert client.post(f"/capsules/{capsule_id}/recipients", json={"email": "a@example.com"}).status_code == 201
    assert client.delete(f"/capsules/{capsule_id}").status_code == 204
    assert client.get(f"/capsules/{capsule_id}").status_code == 404


def test_anniversaries_are_limited_to_own_capsules(client, make_client, monkeypatch):
    bob = make_client("bob")
    mine, theirs = make_capsule(client), make_capsule(bob)
    monkeypatch.setattr(capsule_service, "utcnow", lambda: datetime.now(timezone.utc) + timedelta(days=31))
    assert client.post(f"/capsules/{mine}/open").status_code == 200
    assert bob.post(f"/capsules/{theirs}/open").status_code == 200
    day = next_year((datetime.now(timezone.utc) + timedelta(days=31)).date())
    assert [c["id"] for c in client.get(f"/capsules/anniversaries?day={day}").json()] == [mine]
    assert [c["id"] for c in bob.get(f"/capsules/anniversaries?day={day}").json()] == [theirs]


def test_admin_sees_and_manages_everything(client, make_client):
    capsule_id = make_capsule(client)
    boss = make_client("boss")
    assert boss.get(f"/capsules/{capsule_id}").status_code == 404  # пока обычный пользователь
    make_admin.main("boss")
    assert boss.get("/auth/me").json()["role"] == "admin"
    assert [c["id"] for c in boss.get("/capsules").json()] == [capsule_id]
    assert boss.get(f"/capsules/{capsule_id}").status_code == 200
    assert boss.patch(f"/capsules/{capsule_id}", json={"title": "Moderated"}).status_code == 200
    assert boss.delete(f"/capsules/{capsule_id}").status_code == 204


def test_deleting_user_deletes_their_capsules(client):
    make_capsule(client)
    with engine().begin() as db:
        db.execute(text("DELETE FROM users WHERE username = 'alice'"))
        assert db.execute(text("SELECT count(*) FROM capsules")).scalar_one() == 0


def test_legacy_capsule_without_owner_is_admin_only(client, make_client):
    with engine().begin() as db:
        db.execute(text(
            "INSERT INTO capsules (title, message, created_at, open_at) "
            "VALUES ('Old', 'm', now() - interval '1 day', now() + interval '1 day')"
        ))
    assert client.get("/capsules").json() == []
    assert client.get("/capsules/1").status_code == 404
    boss = make_client("boss")
    make_admin.main("boss")
    assert boss.get("/capsules/1").status_code == 200


def test_make_admin_unknown_user_exits(client):
    import pytest
    with pytest.raises(SystemExit):
        make_admin.main("ghost")
