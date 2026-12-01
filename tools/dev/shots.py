"""Screenshot app pages at desktop and phone widths. Usage: shots.py tokens.json outdir [page ...]"""
import json, sys, os
from playwright.sync_api import sync_playwright

tokens = json.load(open(sys.argv[1]))
out = sys.argv[2]
os.makedirs(out, exist_ok=True)
B = "http://127.0.0.1:8000/app/"
PAGES = {
    "landing": ("index.html", None),
    "login": ("login.html", None),
    "home": ("home.html", "amir"),
    "create": ("create.html", "amir"),
    "capsule-open": ("capsule.html?id=api:1", "amir"),
    "capsule-sealed": ("capsule.html?id=api:3", "amir"),
    "feed": ("feed.html", "amir"),
    "friends": ("friends.html", "amir"),
    "profile": ("profile.html?u=amir", "amir"),
}
only = sys.argv[3:] or list(PAGES)
theme = os.environ.get("THEME", "light")
errors = []
with sync_playwright() as p:
    br = p.chromium.launch(channel="msedge")
    for name in only:
        path, user = PAGES[name]
        for label, vp in (("d", {"width": 1280, "height": 800}), ("m", {"width": 375, "height": 812})):
            ctx = br.new_context(viewport=vp, color_scheme=theme)
            if user:
                ctx.add_init_script(f"localStorage.setItem('time-capsule-token', {json.dumps(tokens[user])});")
            pg = ctx.new_page()
            pg.on("console", lambda m, n=name: m.type == "error" and errors.append(f"{n}: {m.text[:160]}"))
            pg.on("pageerror", lambda e, n=name: errors.append(f"{n} PAGEERROR: {str(e)[:160]}"))
            pg.goto(B + path, wait_until="networkidle")
            pg.wait_for_timeout(900)
            pg.screenshot(path=f"{out}/{name}-{label}.png", full_page=(label == "d"))
            ctx.close()
    br.close()
print("\n".join(sorted(set(errors))) or "no console errors")
