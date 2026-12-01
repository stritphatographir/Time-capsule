from sqlalchemy import insert, select

from app.database import engine
from app.models import Notification, User
from app.services.social_common import utcnow
from test_social import friends, make_due, seal


def test_ready_stats_include_recipients(friends):
    alice, bob = friends
    own = seal(bob)
    received = seal(alice, recipientUsernames=["bob"], contributorUsernames=["bob"])
    contribution = seal(alice, contributorUsernames=["bob"])
    upcoming = seal(alice, recipientUsernames=["bob"])
    for cid in (own, received, contribution):
        make_due(cid)
    assert bob.get("/me/stats").json() == {
        "sealed": 0, "ready": 2, "opened": 0, "inbox": 3, "friends": 1,
        "nextOpenAt": None, "predictions": 1,
    }
    assert alice.post(f"/capsules/{received}/open").status_code == 200
    assert bob.get("/me/stats").json()["ready"] == 1
    assert bob.get(f"/capsules/{upcoming}").json()["status"] == "sealed"


def test_notification_payloads_and_scoped_read(friends):
    alice, bob = friends
    assert alice.patch("/auth/me", json={"displayName": "Alice Example"}).status_code == 200
    cid = seal(alice, recipientUsernames=["bob"])
    path = f"/capsules/{cid}"
    make_due(cid)
    notes = {n["type"]: n for n in bob.get("/notifications").json()}
    capsule = {"capsuleId": cid, "capsuleTitle": "Time letter"}
    assert notes["ready"]["payload"] == capsule
    member = notes["capsule_member"]
    assert member["payload"] == {
        **capsule, "role": "recipient", "userId": member["payload"]["userId"],
        "actor": {"username": "alice", "displayName": "Alice Example"},
    }
    assert notes["friend_request"]["payload"]["actor"]["username"] == "alice"
    read = f"/notifications/{member['id']}/read"
    assert alice.post(read).status_code == 404
    assert bob.post(read).status_code == bob.post(read).status_code == 204
    assert bob.post("/notifications/999999/read").status_code == 404
    notes = {n["type"]: n for n in bob.get("/notifications").json()}
    assert notes["capsule_member"]["read"] and not notes["ready"]["read"]
    assert bob.post(path + "/open").status_code == 200
    assert bob.put(path + "/reaction", json={"emoji": "heart"}).status_code == 200
    assert bob.post(path + "/comments", json={"text": "I remember this."}).status_code == 201
    notes = {n["type"]: n["payload"] for n in alice.get("/notifications").json()}
    for kind in ("reaction", "comment"):
        assert notes[kind]["actor"]["username"] == "bob"
        assert notes[kind]["capsuleTitle"] == "Time letter"
    assert notes["reaction"]["emoji"] == "heart"
    assert notes["friend_accepted"]["actor"]["username"] == "bob"


def test_legacy_notification_payload(friends):
    alice, bob = friends
    cid = seal(alice, recipientUsernames=["bob"])
    with engine().begin() as db:
        alice_id = db.scalar(select(User.id).where(User.username == "alice"))
        bob_id = db.scalar(select(User.id).where(User.username == "bob"))
        nid = db.scalar(insert(Notification).values(
            user_id=bob_id, type="capsule_member", created_at=utcnow(),
            payload={"capsuleId": cid, "userId": alice_id},
        ).returning(Notification.id))
    payload = next(n["payload"] for n in bob.get("/notifications").json() if n["id"] == nid)
    assert payload == {
        "capsuleId": cid, "userId": alice_id, "role": "recipient",
        "capsuleTitle": "Time letter", "actor": {"username": "alice", "displayName": None},
    }


def test_private_capsule_hidden_from_recipient_album(friends):
    alice, bob = friends
    cid = seal(alice, visibility="private", recipientUsernames=["bob"])
    make_due(cid)
    assert bob.post(f"/capsules/{cid}/open").status_code == 200
    assert alice.get("/users/alice").json()["capsules"][0]["visibility"] == "private"
    assert bob.get("/users/alice").json()["capsules"] == []


def test_sensitive_responses_are_not_stored(anon, client):
    for path in ("/auth/config", "/friends", "/notifications", "/me/stats", "/feed", "/users/alice", "/capsules"):
        assert anon.get(path).headers.get("cache-control") == "no-store", path
    assert client.get("/healthz").headers.get("cache-control") == "no-store"
    assert "cache-control" not in anon.get("/healthz").headers


def test_google_sign_in_is_rate_limited(anon, monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    for _ in range(10):
        assert anon.post("/auth/google", json={"credential": "unused"}).status_code == 503
    response = anon.post("/auth/google", json={"credential": "unused"})
    assert response.status_code == 429
    assert response.headers.get("cache-control") == "no-store"
    assert int(response.headers["retry-after"]) > 0
