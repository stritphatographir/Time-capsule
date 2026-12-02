"""Serve the browser app without exposing the repository as a static directory."""

from pathlib import Path

from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

PROJECT_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_FILES = {
    "index.html", "login.html", "signup.html", "home.html", "dashboard.html",
    "create.html", "capsule.html", "feed.html", "friends.html", "profile.html",
    "capsules.json",
}

router = APIRouter(prefix="/app", include_in_schema=False)


@router.api_route("/", methods=["GET", "HEAD"])
def index():
    return FileResponse(PROJECT_ROOT / "index.html")


@router.api_route("/{filename}", methods=["GET", "HEAD"])
def frontend_file(filename: str):
    if filename not in FRONTEND_FILES:
        raise HTTPException(status_code=404, detail="Frontend file not found")
    return FileResponse(PROJECT_ROOT / filename)


def install_frontend(app: FastAPI) -> None:
    # Cloudflare caches .js/.css at its edge by default, so a deploy could keep
    # serving old modules for hours. "no-cache" makes browsers and the CDN
    # revalidate every time (StaticFiles answers with 304 when nothing changed).
    @app.middleware("http")
    async def revalidate_frontend(request: Request, call_next):
        response = await call_next(request)
        if request.url.path.startswith(("/app", "/presentation")):
            response.headers["Cache-Control"] = "no-cache"
        return response

    app.mount("/app/css", StaticFiles(directory=PROJECT_ROOT / "css"), name="frontend_css")
    app.mount("/app/js", StaticFiles(directory=PROJECT_ROOT / "js"), name="frontend_js")
    app.mount("/app/img", StaticFiles(directory=PROJECT_ROOT / "img"), name="frontend_img")
    # The presentation deck: /presentation/ opens defense.html; only its images are exposed besides it.
    deck = PROJECT_ROOT / "presentation"
    if (deck / "defense.html").is_file():
        app.add_api_route("/presentation", lambda: RedirectResponse("/presentation/"), methods=["GET", "HEAD"], include_in_schema=False)
        app.add_api_route("/presentation/", lambda: FileResponse(deck / "defense.html"), methods=["GET", "HEAD"], include_in_schema=False)
        app.mount("/presentation/img", StaticFiles(directory=deck / "img"), name="presentation_img")
    app.include_router(router)
