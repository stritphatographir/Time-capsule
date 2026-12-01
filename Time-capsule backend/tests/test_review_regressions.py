from datetime import timedelta

import anyio
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, insert, select

from app.database import engine
from app.main import app
from app.models import Activity, Capsule, Comment, Friendship, Media, Reaction, User
from app.services.capsule_service import utcnow
from app.services.storage import MIB, matches_type
from tests.test_social import friends, make_due, seal


@pytest.mark.parametrize(("path", "limit"), [("/auth/me/avatar", 5), ("/capsules/1/media", 10)])
@pytest.mark.parametrize("streamed", [False, True])
def test_upload_rejected_before_multipart_parsing(anon, path, limit, streamed, monkeypatch):
    from starlette.formparsers import MultiPartParser

    async def unexpected_parse(self):
        pytest.fail("Oversized request reached the multipart parser")

    monkeypatch.setattr(MultiPartParser, "parse", unexpected_parse)
    headers = {"Content-Type": "multipart/form-data; boundary=upload"}
    if streamed:
        async def chunks():
            for _ in range(limit + 1):
                yield bytes(MIB)

        async def post():
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as api:
                return await api.post(path, headers=headers, content=chunks())

        response = anyio.run(post)
    else:
        headers["Content-Length"] = str((limit + 1) * MIB)
        response = anon.post(path, headers=headers, content=b"")
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "upload_too_large"


@pytest.mark.parametrize(("mime", "data", "valid"), [
    ("audio/mp4", b"\x00\x00\x00\x10ftypM4A \x00\x00\x00\x00", True),
    ("audio/mp4", b"\x00\x00\x00\x14ftypavc1\x00\x00\x00\x00dash", True),
    ("audio/mp4", b"\x00\x00\x00\x10ftypavc1\x00\x00\x00\x00dash", False),
    ("audio/mp4", b"\x00\x00\x00\x10ftypavc1isom", False),
    ("audio/mpeg", b"ID3\x02\x00\x00\x00\x00\x00\x00", True),
    ("audio/mpeg", b"ID3\x05\x00\x00\x00\x00\x00\x00", False),
    ("audio/mpeg", b"ID3\x04\x00\x00\x80\x00\x00\x00", False),
    ("audio/mpeg", b"ID3", False),
    ("audio/mpeg", b"\xff\xfa\x90\x00", True),
])
def test_audio_signatures(mime, data, valid):
    assert matches_type(mime, data) is valid


def test_proxy_rate_limit(anon, monkeypatch):
    monkeypatch.setenv("TRUSTED_PROXIES", "192.0.2.0/24")
    path = "/auth/login"
    with TestClient(app, client=("192.0.2.1", 12345)) as proxy:
        for _ in range(10):
            assert proxy.post(path, headers={
                "CF-Connecting-IP": "203.0.113.1", "X-Forwarded-For": "203.0.113.2",
            }).status_code == 422
        assert proxy.post(path, headers={"X-Forwarded-For": "203.0.113.1, 203.0.113.2"}).status_code == 429
        assert proxy.post(path, headers={"X-Forwarded-For": "203.0.113.2, 203.0.113.1"}).status_code == 422
    with TestClient(app, client=("198.51.100.1", 12345)) as direct:
        for ip in range(1, 11):
            assert direct.post(path, headers={"CF-Connecting-IP": f"203.0.113.{ip}"}).status_code == 422
        assert direct.post(path, headers={"X-Forwarded-For": "203.0.113.11"}).status_code == 429


def test_hidden_child_records(friends, anon, monkeypatch, tmp_path):
    monkeypatch.setenv("MEDIA_DIR", str(tmp_path))
    alice, bob = friends
    cid = seal(alice, visibility="public")
    media = alice.post(f"/capsules/{cid}/media", files={"file": ("a.gif", b"GIF89a", "image/gif")}).json()["url"]
    for response in (bob.get(media), bob.delete(media), anon.get(media)):
        assert response.status_code == 404
        assert response.json()["error"] == {"code": "not_found", "message": "Media not found."}
    make_due(cid)
    assert alice.post(f"/capsules/{cid}/open").status_code == 200
    comment = bob.post(f"/capsules/{cid}/comments", json={"text": "Hi"}).json()
    assert alice.patch(f"/capsules/{cid}", json={"visibility": "private"}).status_code == 200
    response = bob.delete(f"/comments/{comment['id']}")
    assert response.status_code == 404
    assert response.json()["error"] == {"code": "not_found", "message": "Comment not found."}


def test_note_roles(friends, make_client):
    alice, bob = friends
    admin = make_client("boss")
    from app import make_admin
    make_admin.main("boss")
    cid = seal(alice, recipientUsernames=["bob"])
    path = f"/capsules/{cid}/notes"
    body = {"signature": "Guest", "text": "Hi"}
    assert bob.post(path, json=body).status_code == 403
    assert admin.post(path, json=body).status_code == 201
    assert alice.post(path, json=body).json() == {"noteCount": 2}


def test_feed_friends_and_hidden_cursor(friends, make_client):
    alice, bob = friends
    eve = make_client("eve")
    request = bob.post("/friends/requests", json={"username": "eve"}).json()
    assert eve.post(f"/friends/requests/{request['id']}/accept").status_code == 200
    assert alice.get("/feed").json()["items"][0]["friend"]["username"] == "bob"
    seal(eve, visibility="private")
    hidden = eve.get("/feed").json()["items"][0]["id"]
    assert alice.get("/feed", params={"before": hidden}).json() == {"items": [], "nextBefore": None}


def test_capsule_pages_batch_queries_and_profile_limit(client):
    opened = utcnow() - timedelta(days=366)
    anniversary = opened.date().replace(year=opened.year + 1)
    paths = ["/feed?limit=100", "/users/alice", "/capsules?limit=100",
             f"/capsules/anniversaries?limit=100&day={anniversary}"]

    def add_capsules(amount):
        with engine().begin() as conn:
            owner = conn.scalar(select(User.id).where(User.username == "alice"))
            ids = conn.execute(insert(Capsule).returning(Capsule.id), [
                dict(owner_id=owner, title="Capsule", message="Hi", created_at=opened - timedelta(days=2),
                     open_at=opened - timedelta(days=1), opened_at=opened)
                for _ in range(amount)
            ]).scalars().all()
            for model, values in [
                (Activity, dict(type="opened", actor_id=owner, created_at=opened)),
                (Media, dict(uploader_id=owner, mime="image/gif", size=6, created_at=opened)),
                (Comment, dict(author_id=owner, text="Hi", created_at=opened)),
                (Reaction, dict(user_id=owner, emoji="heart")),
            ]:
                conn.execute(insert(model), [
                    dict(capsule_id=cid, **values, **({"filename": f"{cid:032x}"} if model is Media else {}))
                    for cid in ids
                ])
            return ids

    def fetch(path, expected):
        statements = []

        def count(conn, cursor, statement, params, context, executemany):
            statements.append(statement)

        event.listen(engine(), "before_cursor_execute", count)
        try:
            response = client.get(path)
        finally:
            event.remove(engine(), "before_cursor_execute", count)
        assert response.status_code == 200, response.text
        data = response.json()
        if path.startswith("/feed"):
            data = [item["capsule"] for item in data["items"]]
        elif path.startswith("/users"):
            assert data["stats"]["opened"] == expected
            data = data["capsules"]
            expected = min(50, expected)
            assert [row["id"] for row in data] == sorted(all_ids, reverse=True)[:50]
        assert len(data) == expected
        assert all(row["mediaCount"] == row["commentCount"] == row["reactionCounts"]["heart"] == 1
                   and row["myReaction"] == "heart" for row in data)
        return len(statements)

    all_ids = add_capsules(1)
    baseline = [fetch(path, 1) for path in paths]
    all_ids += add_capsules(51)
    assert [fetch(path, 52) for path in paths] == baseline


def test_comment_and_friend_request_limits(client):
    cid = seal(client)
    make_due(cid)
    assert client.post(f"/capsules/{cid}/open").status_code == 200
    now = utcnow()
    with engine().begin() as conn:
        owner = conn.scalar(select(User.id).where(User.username == "alice"))
        ids = conn.execute(insert(Comment).returning(Comment.id), [
            dict(capsule_id=cid, author_id=owner, text="Hi", created_at=now) for _ in range(102)
        ]).scalars().all()
        guests = conn.execute(insert(User).returning(User.id), [
            dict(email=f"guest{n}@example.com", username=f"guest{n}", display_name=f"Guest {n}",
                 password_hash="unused", role="user", created_at=now) for n in range(101)
        ]).scalars().all()
        conn.execute(insert(Friendship), [
            dict(low_id=owner, high_id=guest, sender_id=guest, created_at=now) for guest in guests
        ])
    path = f"/capsules/{cid}/comments"
    page = client.get(path).json()
    assert [row["id"] for row in page] == ids[::-1][:50]
    older = client.get(path, params={"before": page[-1]["id"], "limit": 100}).json()
    assert [row["id"] for row in older] == ids[::-1][50:]
    assert client.get(path, params={"limit": 101}).status_code == 422
    assert len(client.get("/friends/requests").json()["incoming"]) == 100


def test_activity_schema(client):
    from sqlalchemy import inspect
    from sqlalchemy.exc import IntegrityError

    with engine().begin() as conn:
        indexes = {index["name"]: index for index in inspect(conn).get_indexes("activities")}
        assert indexes["ix_activities_actor_feed"]["column_names"] == ["actor_id", "created_at", "id"]
        sorting = indexes["ix_activities_actor_feed"]["column_sorting"]
        assert all("desc" in sorting[column] for column in ("created_at", "id"))
        assert indexes["ix_activities_friend_id"]["column_names"] == ["friend_id"]
        owner = conn.scalar(select(User.id).where(User.username == "alice"))
        with pytest.raises(IntegrityError, match="valid_activity_type"), conn.begin_nested():
            conn.execute(insert(Activity).values(type="invalid", actor_id=owner, created_at=utcnow()))


def test_save_upload_reads_in_chunks(monkeypatch, tmp_path):
    from io import BytesIO

    from fastapi import UploadFile
    from starlette.datastructures import Headers

    from app.services.storage import CHUNK_SIZE, save_upload

    class BoundedFile(BytesIO):
        def read(self, size=-1):
            assert size == CHUNK_SIZE
            return super().read(size)

    monkeypatch.setenv("MEDIA_DIR", str(tmp_path))
    data = b"GIF89a" + bytes(2 * CHUNK_SIZE)
    upload = UploadFile(BoundedFile(data), headers=Headers({"content-type": "image/gif"}))
    filename, mime, size = save_upload(upload)
    assert mime == "image/gif" and size == len(data)
    assert (tmp_path / filename).read_bytes() == data


def test_activity_migration_round_trip(db_api):
    from pathlib import Path

    from alembic import command
    from alembic.config import Config
    from sqlalchemy import inspect

    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.downgrade(config, "6a8b9c0d1e22")
    assert {"ix_activities_actor_feed", "ix_activities_friend_id"}.isdisjoint(
        index["name"] for index in inspect(engine()).get_indexes("activities")
    )
    assert "valid_activity_type" not in {
        check["name"] for check in inspect(engine()).get_check_constraints("activities")
    }
    command.upgrade(config, "head")
    assert {"ix_activities_actor_feed", "ix_activities_friend_id"} <= {
        index["name"] for index in inspect(engine()).get_indexes("activities")
    }
    assert "valid_activity_type" in {
        check["name"] for check in inspect(engine()).get_check_constraints("activities")
    }
