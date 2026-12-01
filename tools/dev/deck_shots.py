"""Capture the defense deck screenshots from a running Time Capsule site.

Usage: python tools/dev/deck_shots.py <base_url> <username> <password> [out_dir]
Creates one fresh capsule for the break-the-seal frames, waits until it is ready,
then opens it. Writes presentation/img/*.png by default.
"""
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener

from playwright.sync_api import sync_playwright

base, user, password = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3]
out = Path(sys.argv[4] if len(sys.argv) > 4 else "presentation/img")
out.mkdir(parents=True, exist_ok=True)
http = build_opener(ProxyHandler({}))  # ignore system proxies


def api(method, path, body=None, token=None):
    req = Request(base + path, data=json.dumps(body).encode() if body is not None else None, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with http.open(req) as resp:
        raw = resp.read()
        return json.loads(raw) if raw else None


token = api("POST", "/auth/login", {"login": user, "password": password})["accessToken"]
lead = (api("GET", "/auth/config") or {}).get("minLeadSeconds", 60)
open_at = (datetime.now(timezone.utc) + timedelta(seconds=lead + 5)).isoformat()
capsule = api("POST", "/capsules", {
    "title": "Keys to our first apartment",
    "message": "Dear us,\nBoxes everywhere, one chair, and a kettle we bought before the bed.\nI hope it still feels like home.",
    "prediction": "We will have painted the kitchen yellow.",
    "openAt": open_at, "visibility": "friends",
    "song": {"title": "Home", "artist": "Edward Sharpe & The Magnetic Zeros"},
}, token)
cid = f"api:{capsule['id']}"
ready_at = time.time() + lead + 8

DESKTOP = {"width": 1280, "height": 800}
PHONE = {"width": 375, "height": 812}
ARGS = ["--no-proxy-server"]


def shoot(browser, name, path, viewport=DESKTOP, signed_in=True, before=None):
    ctx = browser.new_context(viewport=viewport, device_scale_factor=2, color_scheme="light")
    if signed_in:
        ctx.add_init_script(f"localStorage.setItem('time-capsule-token', {json.dumps(token)});")
    page = ctx.new_page()
    page.goto(f"{base}/app/{path}", wait_until="networkidle")
    page.wait_for_timeout(1200)
    if before:
        before(page)
    page.screenshot(path=str(out / f"{name}.png"))
    ctx.close()


with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge", args=ARGS)
    shoot(browser, "landing", "index.html", signed_in=False)
    shoot(browser, "home", "home.html")
    shoot(browser, "create", "create.html")
    shoot(browser, "feed", "feed.html")
    shoot(browser, "friends", "friends.html")
    shoot(browser, "profile", f"profile.html?u={user}")
    shoot(browser, "mobile", "home.html", viewport=PHONE)

    time.sleep(max(0, ready_at - time.time()))
    ctx = browser.new_context(viewport=DESKTOP, device_scale_factor=2, color_scheme="light")
    ctx.add_init_script(f"localStorage.setItem('time-capsule-token', {json.dumps(token)});")
    page = ctx.new_page()
    page.goto(f"{base}/app/capsule.html?id={cid}", wait_until="networkidle")
    page.wait_for_timeout(1500)
    page.screenshot(path=str(out / "break-seal-1.png"))
    button = page.locator(".break-button").first
    box = button.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.wait_for_timeout(950)
    page.mouse.up()
    page.wait_for_timeout(420)
    page.screenshot(path=str(out / "break-seal-2.png"))
    page.wait_for_timeout(5000)
    page.screenshot(path=str(out / "capsule-open.png"))
    ctx.close()
    browser.close()
print("saved", sorted(f.name for f in out.glob("*.png")))
