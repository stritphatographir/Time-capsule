"""Seed the local dev server with demo users, friendships and capsules."""
import json, time, sys, urllib.request
from datetime import datetime, timedelta, timezone

B = "http://127.0.0.1:8000"


def req(method, path, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(B + path, data=data, method=method)
    r.add_header("Content-Type", "application/json")
    if token:
        r.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(r) as resp:
            raw = resp.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        print("ERR", method, path, e.code, e.read()[:300].decode(), file=sys.stderr)
        return None


def iso(delta):
    return (datetime.now(timezone.utc) + delta).isoformat()


users = {}
for u, name in [("amir", "Amir T."), ("balausa", "Balausa"), ("dana", "Dana K.")]:
    req("POST", "/auth/register", {"email": f"{u}@example.com", "username": u, "password": "password123", "displayName": name})
    users[u] = req("POST", "/auth/login", {"login": u, "password": "password123"})["accessToken"]

A, Bl, D = users["amir"], users["balausa"], users["dana"]
for frm, to in [(A, "balausa"), (A, "dana")]:
    fr = req("POST", "/friends/requests", {"username": to}, frm)
for tok in (Bl, D):
    reqs = req("GET", "/friends/requests", token=tok) or {}
    for r in reqs.get("incoming", []):
        req("POST", f"/friends/requests/{r['id']}/accept", token=tok)

req("PATCH", "/auth/me", {"bio": "Writing letters to 2030."}, A)

# Capsules that will open in a few seconds so we can break the seal.
soon = []
soon.append(req("POST", "/capsules", {
    "title": "First week at SDU", "message": "Dear me,\nYou just survived the first week. The campus still feels huge.\nRemember the lake walk with Dana.",
    "prediction": "I will be leading the team by finals.", "openAt": iso(timedelta(seconds=4)),
    "visibility": "friends", "song": {"title": "Here Comes the Sun", "artist": "The Beatles"}}, A))
soon.append(req("POST", "/capsules", {
    "title": "For Amir, after the defense", "message": "You did it. Go sleep.", "openAt": iso(timedelta(seconds=4)),
    "visibility": "public", "recipientUsernames": ["amir"]}, Bl))
req("POST", "/capsules", {
    "title": "Me at 30", "message": "Hi future me.", "prediction": "Living in Almaty with a dog.",
    "openAt": iso(timedelta(days=365 * 9)), "visibility": "friends"}, A)
req("POST", "/capsules", {
    "title": "Graduation surprise", "message": "Secret!", "openAt": iso(timedelta(days=200)),
    "visibility": "friends", "hideOpenDate": True, "recipientUsernames": ["amir"], "contributorUsernames": ["dana"]}, Bl)
req("POST", "/capsules", {
    "title": "New Year 2027", "message": "Resolutions check.", "openAt": iso(timedelta(days=30)), "visibility": "private"}, A)
time.sleep(6)
for c, tok in zip(soon, (A, Bl)):
    if c:
        req("POST", f"/capsules/{c['id']}/open", token=tok)
if soon[0]:
    cid = soon[0]["id"]
    req("PUT", f"/capsules/{cid}/reflection", {"text": "I did lead the team. Mostly."}, A)
    req("PUT", f"/capsules/{cid}/reaction", {"emoji": "heart"}, Bl)
    req("PUT", f"/capsules/{cid}/reaction", {"emoji": "tear"}, D)
    req("POST", f"/capsules/{cid}/comments", {"text": "The lake walk!! I remember."}, D)
print("seeded", {k: v[:12] for k, v in users.items()})
json.dump(users, open(sys.argv[1], "w"))
