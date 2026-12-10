"""Input that used to crash the API, and rules that differed between endpoints."""
import pytest
from google.auth.exceptions import TransportError
from sqlalchemy import event

from app import make_admin
from app.database import engine
from tests.test_social import make_due, seal

HUGE = 2**70


def befriend(client, make_client, name):
    other = make_client(name)
    request = client.post("/friends/requests", json={"username": name}).json()
    assert other.post(f"/friends/requests/{request['id']}/accept").status_code == 200
    return other


def test_login_with_a_password_over_72_bytes_is_a_normal_failure(anon, client):
    response = anon.post("/auth/login", json={"login": "alice", "password": "п" * 60})
    assert response.status_code == 401


@pytest.mark.parametrize("path", [
    f"/capsules?offset={HUGE}", f"/capsules/anniversaries?offset={HUGE}", f"/capsules/{HUGE}",
    f"/capsules/{HUGE}/recipients", f"/feed?before={HUGE}", f"/media/{HUGE}", f"/public/capsules/{HUGE}",
])
def test_numbers_outside_the_database_range_are_rejected(client, path):
    assert client.get(path).status_code == 422


def test_text_postgresql_cannot_store_is_rejected(client):
    assert client.get("/users/search?q=a%00b").status_code == 422


def test_open_date_that_overflows_utc_is_rejected(client):
    response = client.post("/capsules", json={"title": "a", "message": "b", "openAt": "9999-12-31T23:59:59-14:00"})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_open_date"


def test_google_outage_is_reported_as_unavailable(anon, monkeypatch):
    from google.oauth2 import id_token

    def outage(*args, **kwargs):
        raise TransportError("no network")

    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client")
    monkeypatch.setattr(id_token, "verify_oauth2_token", outage)
    response = anon.post("/auth/google", json={"credential": "x"})
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "google_unavailable"


def test_song_links_outside_apple_are_dropped(client):
    song = {"title": "T", "artist": "A", "previewUrl": "https://tracker.example/a.mp3",
            "artwork": "https://is1-ssl.mzstatic.com/a.jpg"}
    capsule = seal(client, song=song)
    make_due(capsule)
    opened = client.post(f"/capsules/{capsule}/open").json()
    assert opened["song"]["previewUrl"] is None
    assert opened["song"]["artwork"] == "https://is1-ssl.mzstatic.com/a.jpg"


def test_admin_can_manage_media_on_any_capsule(client, make_client, monkeypatch, tmp_path):
    monkeypatch.setenv("MEDIA_DIR", str(tmp_path))
    boss = make_client("boss")
    make_admin.main("boss")
    capsule = seal(client)
    file = {"file": ("a.png", b"\x89PNG\r\n\x1a\n" + bytes(16), "image/png")}
    media = boss.post(f"/capsules/{capsule}/media", files=file)
    assert media.status_code == 201
    assert boss.delete(f"/media/{media.json()['id']}").status_code == 204


def test_profile_counts_match_the_album_for_a_private_recipient(client, make_client):
    bob = befriend(client, make_client, "bob")
    capsule = seal(client, visibility="private", recipientUsernames=["bob"])
    make_due(capsule)
    assert bob.post(f"/capsules/{capsule}/open").status_code == 200
    profile = bob.get("/users/alice").json()
    assert profile["capsules"] == []
    assert profile["stats"] == {"sealed": 0, "opened": 0}


def test_capsule_detail_does_not_query_once_per_member(client, make_client):
    for name in ("bob", "carol", "dave"):
        befriend(client, make_client, name)
    capsule = seal(client, contributorUsernames=["bob", "carol", "dave"])
    statements = []
    listener = lambda conn, cursor, statement, *rest: statements.append(statement)
    event.listen(engine(), "before_cursor_execute", listener)
    try:
        detail = client.get(f"/capsules/{capsule}").json()
    finally:
        event.remove(engine(), "before_cursor_execute", listener)
    assert [member["user"]["username"] for member in detail["members"]] == ["bob", "carol", "dave"]
    assert sum("FROM users" in statement for statement in statements) <= 3
