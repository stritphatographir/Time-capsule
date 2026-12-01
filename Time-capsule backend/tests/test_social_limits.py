from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert

from app.database import engine
from app.main import app
from app.models import User
from app.services import rate_limit
from app.services.capsule_service import utcnow
from tests.test_social import make_due, seal


@pytest.mark.parametrize(("method", "path", "kwargs"), [
    ("PATCH", "/auth/me", {"json": {"bio": "Hello"}}),
    ("POST", "/auth/me/avatar", {"files": {"file": ("a.gif", b"GIF89a", "image/gif")}}),
    ("GET", "/users/search?q=al", {}),
    ("GET", "/users/alice", {}),
    ("GET", "/friends", {}),
    ("GET", "/friends/requests", {}),
    ("POST", "/friends/requests", {"json": {"username": "bob"}}),
    ("POST", "/friends/requests/1/accept", {}),
    ("DELETE", "/friends/requests/1", {}),
    ("DELETE", "/friends/bob", {}),
    ("POST", "/capsules/1/media", {"files": {"file": ("a.gif", b"GIF89a", "image/gif")}}),
    ("GET", "/media/1", {}),
    ("DELETE", "/media/1", {}),
    ("GET", "/feed", {}),
    ("PUT", "/capsules/1/reaction", {"json": {"emoji": "heart"}}),
    ("DELETE", "/capsules/1/reaction", {}),
    ("GET", "/capsules/1/comments", {}),
    ("POST", "/capsules/1/comments", {"json": {"text": "Hello"}}),
    ("DELETE", "/comments/1", {}),
    ("GET", "/notifications", {}),
    ("GET", "/notifications/unread-count", {}),
    ("POST", "/notifications/read-all", {}),
    ("GET", "/me/stats", {}),
])
def test_social_endpoints_require_authentication(anon, method, path, kwargs):
    assert anon.request(method, path, **kwargs).status_code == 401


@pytest.mark.parametrize("route", ["/auth/login", "/auth/register"])
def test_auth_rate_limit_per_route_and_ip(anon, monkeypatch, route):
    now = 100.0
    monkeypatch.setattr(rate_limit, "monotonic", lambda: now)
    body = {"login": "unknown", "password": "password1"}
    expected = 401 if route == "/auth/login" else 422
    for _ in range(10):
        assert anon.post(route, json=body).status_code == expected
    blocked = anon.post(route, json=body)
    assert blocked.status_code == 429 and blocked.headers["Retry-After"] == "60"
    with TestClient(app, client=("192.0.2.20", 12345)) as other:
        assert other.post(route, json=body).status_code == expected
    now += 60
    assert anon.post(route, json=body).status_code == expected


def test_request_states_and_notifications(client, make_client):
    bob = make_client("bob")
    eve = make_client("eve")
    assert client.post("/friends/requests", json={"username": "alice"}).status_code == 422
    assert client.post("/friends/requests", json={"username": "missing"}).status_code == 404
    request = client.post("/friends/requests", json={"username": "BOB"}).json()
    route = f"/friends/requests/{request['id']}"
    assert request["from"]["username"] == "alice" and request["to"]["username"] == "bob"
    assert client.get("/friends/requests").json()["outgoing"] == [request]
    assert bob.get("/friends/requests").json()["incoming"] == [request]
    assert client.get("/users/bob").json()["friendship"] == "outgoing"
    assert bob.get("/users/alice").json()["friendship"] == "incoming"
    assert client.post(route + "/accept").status_code == 403
    assert eve.post(route + "/accept").status_code == 404
    assert client.post("/friends/requests", json={"username": "bob"}).status_code == 409
    assert bob.post("/friends/requests", json={"username": "alice"}).status_code == 201
    assert bob.get("/users/alice").json()["friendship"] == "friends"
    assert bob.get("/notifications").json()[0]["type"] == "friend_request"
    assert client.get("/notifications").json()[0]["type"] == "friend_accepted"
    assert client.delete(route).status_code == 404
    assert eve.delete("/friends/alice").status_code == 404


def test_register_profile_and_search_username(anon):
    password = "password1"
    registered = anon.post("/auth/register", json={
        "email": "search@example.com", "username": "search", "password": password,
        "displayName": "Search Example",
    })
    assert registered.status_code == 201 and registered.json()["displayName"] == "Search Example"
    login = anon.post("/auth/login", json={"login": "search", "password": password}).json()
    assert login["user"] == registered.json()
    auth = {"Authorization": f"Bearer {login['accessToken']}"}
    assert anon.get("/users/search", headers=auth).json()["user"]["username"] == "search"
    assert anon.get("/users/search?q=sea", headers=auth).json()[0]["username"] == "search"


def test_search_limit_and_literal_prefix(client):
    with engine().begin() as connection:
        connection.execute(insert(User), [
            dict(email=f"test{n}@example.com", username=f"tester{n}", display_name="Match_me",
                 password_hash="unused", role="user", created_at=utcnow())
            for n in range(25)
        ])
    assert len(client.get("/users/search?q=match_").json()) == 20
    assert client.get("/users/search?q=match%25").json() == []
    assert client.get("/users/search?q=").status_code == 422
    assert client.get("/feed?limit=101").status_code == 422
    assert client.get("/notifications?limit=0").status_code == 422
    assert client.get("/capsules?scope=other").status_code == 422


def test_membership_validation_and_scopes(client, make_client):
    bob = make_client("bob")
    body = {"title": "A letter", "message": "Hidden", "openAt": (utcnow() + timedelta(days=1)).isoformat()}
    result = client.post("/capsules", json={**body, "recipientUsernames": ["bob"], "contributorUsernames": ["eve"]})
    assert result.status_code == 422
    assert {field["field"] for field in result.json()["error"]["fields"]} == {
        "body.recipientUsernames.0", "body.contributorUsernames.0",
    }
    for field in ("recipientUsernames", "contributorUsernames"):
        assert client.post("/capsules", json={**body, field: ["bob"] * 21}).status_code == 422
    request = client.post("/friends/requests", json={"username": "bob"}).json()
    bob.post(f"/friends/requests/{request['id']}/accept")
    cid = seal(client, recipientUsernames=["bob", "BOB"])
    assert bob.get("/capsules").json() == []
    for scope in ("inbox", "all"):
        assert [row["id"] for row in bob.get(f"/capsules?scope={scope}").json()] == [cid]
    assert len(client.get(f"/capsules/{cid}").json()["members"]) == 1
    assert bob.get(f"/capsules/{cid}").json()["myRole"] == "recipient"
    assert bob.get("/me/stats").json()["inbox"] == 1
    assert client.delete(f"/capsules/{cid}").status_code == 204
    assert bob.get("/capsules?scope=inbox").json() == []


def test_media_limits_and_access(client, make_client, anon, tmp_path, monkeypatch):
    monkeypatch.setenv("MEDIA_DIR", str(tmp_path))
    bob = make_client("bob")
    cid = seal(client, visibility="public")
    route = f"/capsules/{cid}/media"
    gif = b"GIF89a" + bytes(20)
    valid = {"file": ("any-name.gif", gif, "image/gif")}
    assert bob.post(route, files=valid).status_code == 403
    assert client.post("/capsules/999/media", files=valid).status_code == 404
    assert client.post(route, files={"file": ("a.png", gif, "image/png")}).status_code == 415
    for path, limit in ((route, 10), ("/auth/me/avatar", 5)):
        oversized = {"file": ("large.gif", gif + bytes(limit * 1024 * 1024), "image/gif")}
        assert client.post(path, files=oversized).status_code == 413
    first = client.post(route, files=valid).json()["url"]
    assert bob.delete(first).status_code == 403
    assert client.delete(first).status_code == 204
    assert client.delete(first).status_code == 404
    assert list(tmp_path.iterdir()) == []
    for _ in range(10):
        result = client.post(route, files=valid)
        assert result.status_code == 201
    url = result.json()["url"]
    assert client.post(route, files=valid).status_code == 409
    make_due(cid)
    assert client.get(url).status_code == 404
    assert client.post(f"/capsules/{cid}/open").status_code == 200
    assert anon.get(url).content == gif
    assert anon.get(f"/public/capsules/{cid}").json()["media"][-1]["url"] == url
    assert client.patch(f"/capsules/{cid}", json={"visibility": "private"}).status_code == 200
    assert anon.get(f"/public/capsules/{cid}").status_code == 404
    assert bob.get(url).status_code == 404
    assert client.delete(f"/capsules/{cid}").status_code == 204
    assert list(tmp_path.iterdir()) == []