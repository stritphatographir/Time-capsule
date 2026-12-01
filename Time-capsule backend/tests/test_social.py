from datetime import timedelta

import pytest
from sqlalchemy import update

from app import make_admin
from app.database import engine
from app.models import Capsule
from app.services.capsule_service import utcnow


def make_due(capsule_id):
    now = utcnow()
    with engine().begin() as connection:
        connection.execute(update(Capsule).where(Capsule.id == capsule_id).values(
            created_at=now - timedelta(days=2), open_at=now - timedelta(days=1),
        ))


def seal(client, **changes):
    body = {
        "title": "Time letter", "message": "secret-message", "prediction": "secret-prediction",
        "song": {"title": "secret-song", "artist": "Artist"},
        "openAt": (utcnow() + timedelta(days=2)).isoformat(), **changes,
    }
    response = client.post("/capsules", json=body)
    assert response.status_code == 201, response.text
    return response.json()["id"]


@pytest.fixture
def friends(client, make_client):
    bob = make_client("bob")
    request = client.post("/friends/requests", json={"username": "bob"})
    assert request.status_code == 201, request.text
    assert bob.post(f"/friends/requests/{request.json()['id']}/accept").status_code == 200
    return client, bob


def test_profile(client, tmp_path, monkeypatch):
    monkeypatch.setenv("MEDIA_DIR", str(tmp_path))
    me = client.patch("/auth/me", json={"displayName": "Alice Example", "bio": "Hello"})
    assert me.json()["bio"] == "Hello"
    assert client.patch("/auth/me", json={"bio": "x" * 281}).status_code == 422
    assert client.get("/users/search", params={"q": "ALICE EX"}).json()[0]["username"] == "alice"
    assert client.get("/users/alice").json()["friendship"] == "self"
    assert client.get("/users/absent").status_code == 404
    assert client.post("/auth/me/avatar", files={"file": ("a.gif", b"bad", "image/gif")}).status_code == 415
    avatar = client.post("/auth/me/avatar", files={"file": ("a.gif", b"GIF89a" + bytes(20), "image/gif")})
    assert avatar.status_code == 200
    assert client.get(avatar.json()["avatarUrl"]).content.startswith(b"GIF89a")


def test_sealed_content_across_reads(friends, anon, make_client, tmp_path, monkeypatch):
    monkeypatch.setenv("MEDIA_DIR", str(tmp_path))
    alice, bob = friends
    eve = make_client("eve")
    admin = make_client("boss")
    make_admin.main("boss")
    cid = seal(alice, visibility="public", hideOpenDate=True, recipientUsernames=["bob"],
               contributorUsernames=["bob"])
    path = f"/capsules/{cid}"
    assert bob.post(path + "/notes", json={"signature": "Bob", "text": "secret-note"}).status_code == 201
    upload = bob.post(path + "/media", files={"file": ("a.gif", b"GIF89a" + bytes(20), "image/gif")})
    assert upload.status_code == 201, upload.text
    media_url = upload.json()["url"]
    for reader in (alice, bob, eve, admin, anon):
        assert reader.get(media_url).status_code in (401, 403, 404)
    assert anon.get("/public" + path).status_code == 404
    assert eve.get(path).status_code == 404
    too_early = bob.post(path + "/open")
    assert too_early.status_code == 403
    assert alice.get(path).json()["openAt"] not in too_early.text
    assert bob.get(path).json()["openAt"] is None
    assert bob.get(path).json()["mystery"] is True
    for reader, route in ((alice, path), (bob, path), (admin, path), (bob, "/capsules?scope=inbox"),
                          (bob, "/feed"), (bob, "/users/alice")):
        response = reader.get(route)
        assert response.status_code == 200
        assert "secret-" not in response.text and media_url not in response.text
    make_due(cid)
    assert bob.get(path).json()["openAt"] is not None
    assert bob.get(path).json()["message"] is None
    assert bob.get(media_url).status_code == 404
    assert anon.get("/public" + path).status_code == 404
    assert bob.get("/notifications/unread-count").json()["count"] >= 1
    for _ in range(2):
        ready = [n for n in bob.get("/notifications").json() if n["type"] == "ready"]
        assert len(ready) == 1
    assert bob.post(path + "/open").json()["notes"][0]["text"] == "secret-note"
    assert alice.post(path + "/open").status_code == 409
    assert anon.get("/public" + path).json()["message"] == "secret-message"
    assert eve.get(media_url).content.startswith(b"GIF89a")
    activity = {item["type"]: item for item in alice.get("/feed").json()["items"]}
    assert activity["opened"]["capsule"]["message"] == "secret-message"
    assert activity["opened"]["capsule"]["status"] == "opened"
    assert "sealed" not in activity
    assert bob.get("/users/alice").json()["capsules"][0]["message"] == "secret-message"
    assert bob.delete(media_url).status_code == 409
    assert bob.post("/notifications/read-all").status_code == 204
    assert bob.get("/notifications/unread-count").json()["count"] == 0


def test_social_mutations(friends, anon, make_client):
    alice, bob = friends
    eve = make_client("eve")
    assert alice.get("/friends").json()[0]["username"] == "bob"
    assert alice.get("/friends/requests").json() == {"incoming": [], "outgoing": []}
    assert alice.post("/friends/requests", json={"username": "bob"}).status_code == 409
    invite = alice.post("/friends/requests", json={"username": "eve"}).json()
    assert bob.delete(f"/friends/requests/{invite['id']}").status_code == 404
    assert alice.delete(f"/friends/requests/{invite['id']}").status_code == 204
    cid = seal(alice, visibility="friends")
    path = f"/capsules/{cid}"
    assert bob.post(path + "/comments", json={"text": "Hello"}).status_code in (403, 404)
    make_due(cid)
    assert alice.post(path + "/open").status_code == 200
    assert anon.get(path + "/comments").status_code == 401
    assert eve.get(path + "/comments").status_code == 404
    assert bob.put(path + "/reaction", json={"emoji": "bogus"}).status_code == 422
    assert bob.put(path + "/reaction", json={"emoji": "heart"}).json()["reactionCounts"]["heart"] == 1
    assert bob.delete(path + "/reaction").json()["myReaction"] is None
    assert bob.post(path + "/comments", json={"text": "x" * 501}).status_code == 422
    comment = bob.post(path + "/comments", json={"text": "Hello"}).json()
    assert alice.get(path + "/comments").json() == [comment]
    assert alice.delete(f"/comments/{comment['id']}").status_code == 204
    page = bob.get("/feed?limit=1").json()
    older = bob.get("/feed", params={"before": page["nextBefore"], "limit": 1}).json()
    assert older["items"][0]["id"] != page["items"][0]["id"]
    assert alice.get("/me/stats").json()["opened"] == 1
    assert alice.patch(path, json={"visibility": "public"}).status_code == 200
    assert alice.delete("/friends/bob").status_code == 204
    assert alice.get("/friends").json() == []