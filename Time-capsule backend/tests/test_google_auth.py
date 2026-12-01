import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.database import engine
from app.models import User


@pytest.fixture
def google(monkeypatch):
    from google.oauth2 import id_token
    monkeypatch.setenv('GOOGLE_CLIENT_ID', 'test-client')
    claims = dict(sub='google-123', email='new.person@example.com', email_verified=True,
                  iss='https://accounts.google.com', name='New Person')
    def verify(credential, request, audience):
        assert credential == 'test-credential'
        assert audience == 'test-client'
        return claims.copy()
    monkeypatch.setattr(id_token, 'verify_oauth2_token', verify)
    return claims


def signin(api):
    return api.post('/auth/google', json={'credential': 'test-credential'})


@pytest.mark.parametrize('configured', [False, True])
def test_config(anon, monkeypatch, configured):
    monkeypatch.delenv('GOOGLE_CLIENT_ID', raising=False)
    if configured:
        monkeypatch.setenv('GOOGLE_CLIENT_ID', 'test-client')
    from datetime import timedelta
    from app.services import capsule_service

    monkeypatch.setattr(capsule_service, 'MIN_LEAD', timedelta(seconds=13))
    assert anon.get('/auth/config').json() == {
        'googleClientId': 'test-client' if configured else None, 'minLeadSeconds': 13,
    }


def test_disabled(anon, monkeypatch):
    monkeypatch.delenv('GOOGLE_CLIENT_ID', raising=False)
    response = signin(anon)
    assert response.status_code == 503
    assert 'error' in response.json()


def test_new_user(anon, google):
    response = signin(anon)
    assert response.status_code == 200
    body = response.json()
    assert body['accessToken'] and body['tokenType'] == 'bearer'
    assert body['user']['username'] == 'newperson'
    assert body['user']['displayName'] == 'New Person'
    assert body['user']['avatarUrl'] is None
    with Session(engine()) as db:
        user = db.scalar(select(User).where(User.id == body['user']['id']))
        assert user.google_sub == google['sub'] and user.password_hash is None


def test_link_email(anon, google):
    registered = anon.post('/auth/register', json=dict(email=google['email'], username='existing', password='password123')).json()
    with Session(engine()) as db:
        db.get(User, registered['id']).email = google['email'].upper()
        db.commit()
    assert signin(anon).json()['user']['id'] == registered['id']
    with Session(engine()) as db:
        assert db.get(User, registered['id']).google_sub == google['sub']


def test_existing_subject(anon, google):
    first = signin(anon).json()['user']
    google['email'] = 'changed@example.com'
    assert signin(anon).json()['user']['id'] == first['id']


@pytest.mark.parametrize('claim,value', [('email_verified', False), ('email_verified', 'true'), ('iss', 'https://evil.example'), ('sub', '')])
def test_invalid_claims(anon, google, claim, value):
    google[claim] = value
    assert signin(anon).status_code == 401


def test_wrong_audience(anon, google, monkeypatch):
    from google.oauth2 import id_token
    def reject(*args, **kwargs):
        raise ValueError('Wrong audience')
    monkeypatch.setattr(id_token, 'verify_oauth2_token', reject)
    assert signin(anon).status_code == 401


def test_google_only_password_login(anon, google):
    user = signin(anon).json()['user']
    response = anon.post('/auth/login', json=dict(login=user['username'], password='password123'))
    assert response.status_code == 401
    assert response.json()['error']['message'] == 'Incorrect login or password.'


def test_collision(anon, google):
    anon.post('/auth/register', json=dict(email='other@example.com', username='newperson', password='password123'))
    assert signin(anon).json()['user']['username'] == 'newperson1'


def test_cannot_replace_link(anon, google):
    signin(anon)
    google['sub'] = 'different-google-account'
    assert signin(anon).status_code == 401

@pytest.mark.parametrize('email,expected', [('a@example.com', 'auser'), ('a' * 40 + '@example.com', 'a' * 30)])
def test_username_rules(anon, google, email, expected):
    google['email'] = email
    assert signin(anon).json()['user']['username'] == expected


def test_migration_round_trip(anon, google):
    from pathlib import Path
    from alembic import command
    from alembic.config import Config
    from app.security import verify_password
    user_id = signin(anon).json()['user']['id']
    config = Config(str(Path(__file__).resolve().parents[1] / 'alembic.ini'))
    command.downgrade(config, '5d275d99ea11')
    command.upgrade(config, 'head')
    with Session(engine()) as db:
        user = db.get(User, user_id)
        assert user.password_hash is not None
        assert not verify_password('password123', user.password_hash)
        assert user.google_sub is None
    assert signin(anon).json()['user']['id'] == user_id
