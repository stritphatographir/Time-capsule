"""Seed a development server with demo users, friendships, and capsules."""

import argparse
import json
import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

BASE_URL = os.getenv("TC_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
PASSWORD = os.getenv("TC_SEED_PASSWORD", "password123")
PEOPLE = {
    "amir": "Amir T.",
    "balausa": "Balausa",
    "dana": "Dana K.",
    "aigerim": "Aigerim S.",
    "timur": "Timur N.",
    "miras": "Miras A.",
}


def request(method, path, body=None, token=None, *, allow_conflict=False, retry_rate_limit=True):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        with urlopen(Request(BASE_URL + path, data=data, headers=headers, method=method), timeout=15) as response:
            raw = response.read()
            return json.loads(raw) if raw else None
    except HTTPError as error:
        retry_after = error.headers.get("Retry-After", "")
        if error.code == 429 and retry_rate_limit and retry_after.isdecimal():
            error.close()
            time.sleep(int(retry_after))
            return request(method, path, body, token, allow_conflict=allow_conflict, retry_rate_limit=False)
        if error.code == 409 and allow_conflict:
            error.close()
            return None
        detail = error.read().decode(errors="replace")
        raise RuntimeError(f"{method} {path}: {error.code} {detail}") from error


def account(username, name):
    request("POST", "/auth/register", {
        "email": f"{username}@example.com", "username": username,
        "password": PASSWORD, "displayName": name,
    }, allow_conflict=True)
    return request("POST", "/auth/login", {"login": username, "password": PASSWORD})["accessToken"]


def befriend(users, sender, receiver):
    source = users[sender]
    target = users[receiver]
    if any(friend["username"] == receiver for friend in request("GET", "/friends", token=source)):
        return
    pending = request("GET", "/friends/requests", token=source)
    for item in pending["incoming"]:
        if item["from"]["username"] == receiver:
            request("POST", f"/friends/requests/{item['id']}/accept", token=source)
            return
    outgoing = next((item for item in pending["outgoing"] if item["to"]["username"] == receiver), None)
    if outgoing is None:
        outgoing = request("POST", "/friends/requests", {"username": receiver}, source)
    request("POST", f"/friends/requests/{outgoing['id']}/accept", token=target)


def seal(token, title, message, delay, visibility="friends", **fields):
    query = urlencode({"search": title, "limit": 100})
    for capsule in request("GET", f"/capsules?{query}", token=token):
        if capsule["title"] == title:
            return capsule
    return request("POST", "/capsules", {
        "title": title, "message": message, "visibility": visibility,
        "openAt": (datetime.now(timezone.utc) + delay).isoformat(), **fields,
    }, token)


def add_notes(capsule, owner, users, notes):
    path = f"/capsules/{capsule['id']}"
    detail = request("GET", path, token=users[owner])
    if detail["status"] == "sealed":
        for username, text in notes[detail["noteCount"]:]:
            request("POST", path + "/notes", {"signature": PEOPLE[username], "text": text}, users[username])


def add_memory(capsule, users, owner, reflection, reactions, comment_author, text):
    path = f"/capsules/{capsule['id']}"
    if capsule["status"] != "opened":
        request("POST", path + "/open", token=users[owner])
    request("PUT", path + "/reflection", {"text": reflection}, users[owner])
    for username, emoji in reactions.items():
        request("PUT", path + "/reaction", {"emoji": emoji}, users[username])
    commenter = users[comment_author]
    comments = request("GET", path + "/comments?limit=100", token=commenter)
    if not any(c["author"]["username"] == comment_author and c["text"] == text for c in comments):
        request("POST", path + "/comments", {"text": text}, commenter)


def main(output):
    lead = timedelta(seconds=request("GET", "/auth/config")["minLeadSeconds"] + 2)
    users = {username: account(username, name) for username, name in PEOPLE.items()}
    amir, balausa, dana = (users[name] for name in ("amir", "balausa", "dana"))
    for sender, receiver in (
        ("amir", "balausa"), ("amir", "dana"), ("balausa", "dana"),
        ("amir", "aigerim"), ("amir", "timur"), ("balausa", "miras"),
    ):
        befriend(users, sender, receiver)
    request("PATCH", "/auth/me", {"bio": "Saving the small moments from our years at SDU."}, amir)

    first_week = seal(
        amir, "First week at SDU",
        "Dear future me, today I found the library without asking for directions. Dana and I walked down "
        "to the lake after class and stayed until the lights came on. I hope we still make time for that.",
        lead, prediction="By finals I will have the nerve to lead the team presentation.",
        song={"title": "Here Comes the Sun", "artist": "The Beatles"},
    )
    defense = seal(
        balausa, "For Amir, after the defense",
        "You kept showing up to rehearse, even on the days the demo refused to load. Whatever the grade, "
        "let's get dumplings and finally talk about something other than slides.",
        lead, "public", recipientUsernames=["amir"],
    )
    ready = seal(
        dana, "For the first quiet evening",
        "The courtyard was almost empty tonight. I saved our usual bench for five more minutes and thought "
        "about how much of this year happened right there.",
        lead, "private", recipientUsernames=["amir"],
    )

    seal(amir, "Me at 30", "Tell me about an ordinary Tuesday. Who do you call on the way home?",
         max(lead, timedelta(days=365 * 9)), prediction="I will live in Almaty and have a dog.")
    seal(amir, "A letter for the new year",
         "I hope I kept the Sunday walks, even after the days got busy again.",
         max(lead, timedelta(days=30)), "private")
    seal(users["miras"], "When the apricots bloom",
         "Remember the first afternoon we moved the chairs outside and worked until the air turned cold.",
         max(lead, timedelta(days=120)), recipientUsernames=["balausa"])
    group = seal(
        balausa, "Graduation surprise",
        "We started this in the cafeteria after the rehearsal. We each tucked in one thing we hope you "
        "take with you when you leave campus.",
        max(lead, timedelta(days=200)), hideOpenDate=True,
        recipientUsernames=["amir"], contributorUsernames=["dana", "miras"],
    )
    add_notes(group, "balausa", users, [
        ("dana", "You always waited for me after the late lab. Thank you for making the walk home feel short."),
        ("miras", "Keep the notebook with the blue cover. The first sketch of our project is still on page four."),
    ])
    seal(users["aigerim"], "The last seat in the library",
         "I still remember you saving the seat by the window during our first exam week. Coffee is on me next time.",
         max(lead, timedelta(days=7)), recipientUsernames=["amir"])

    pending = [datetime.fromisoformat(c["openAt"]) for c in (first_week, defense, ready) if c["status"] == "sealed"]
    if pending:
        time.sleep(max(0, (max(pending) - datetime.now(timezone.utc)).total_seconds()))
    add_memory(first_week, users, "amir",
               "I did lead the presentation. The part I remember best is how everyone helped when I lost my place.",
               {"balausa": "heart", "dana": "tear", "timur": "fire"},
               "dana", "We should do that lake walk again before the semester ends.")
    add_memory(defense, users, "balausa",
               "We got the dumplings. For the first time in weeks, nobody opened a laptop.",
               {"amir": "heart", "miras": "laugh"},
               "amir", "I still owe you for dinner. Thank you for getting me through the last rehearsal.")
    output.write_text(json.dumps(users), encoding="utf-8")
    print(f"Seeded {len(users)} demo users. Tokens saved to {output}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="JSON file for the demo access tokens")
    main(parser.parse_args().output)
