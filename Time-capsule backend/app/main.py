import logging
import os
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel
from sqlalchemy.exc import DataError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.exceptions import AppError
from app.frontend import install_frontend
from app.routers import auth, capsules, media, recipients, social, songs
from app.services.rate_limit import AuthRateLimiter, client_ip
from app.upload_limits import UploadBodyLimit

logger = logging.getLogger(__name__)
app = FastAPI(
    title="Time Capsule API",
    version="1.0.0",
    description=(
        "Backend for the Time Capsule site: write a letter, choose an opening date, "
        "share the capsule with recipients and break the seal when the day comes."
    ),
)
app.state.auth_rate_limiter = AuthRateLimiter()
app.include_router(auth.router)
app.include_router(media.router)
app.include_router(social.router)
app.include_router(capsules.router)
app.include_router(recipients.router)
app.include_router(songs.router)
install_frontend(app)


@app.middleware("http")
async def apply_request_policies(request: Request, call_next):
    path = request.url.path.rstrip("/")
    if request.method == "POST" and path in ("/auth/login", "/auth/register", "/auth/google"):
        try:
            ip = client_ip(request)
            request.app.state.auth_rate_limiter.check(path, ip)
        except AppError as exc:
            response = await handle_app_error(request, exc)
        else:
            response = await call_next(request)
    else:
        response = await call_next(request)
    if (
        "Authorization" in request.headers
        or path.lstrip("/").partition("/")[0] in {"auth", "friends", "notifications", "me", "feed", "users", "capsules"}
        or path.startswith(("/public/capsules/", "/media/"))
    ):
        response.headers["Cache-Control"] = "no-store"
    return response


app.add_middleware(UploadBodyLimit)


# Keep the separate local frontend available for Live Server development.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip() for origin in os.getenv(
            "CORS_ORIGINS", "http://127.0.0.1:5500,http://localhost:5500",
        ).split(",") if origin.strip()
    ],
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Location"],
)


def error_body(code: str, message: str, fields: list[dict] | None = None) -> dict:
    body = {"code": code, "message": message}
    if fields:
        body["fields"] = fields
    return {"error": body}


@app.exception_handler(AppError)
async def handle_app_error(request: Request, exc: AppError):
    # У ошибок 401 есть заголовок WWW-Authenticate, у остальных headers нет.
    headers = getattr(exc, "headers", None)
    return JSONResponse(status_code=exc.status_code, content=error_body(exc.code, exc.message, getattr(exc, "fields", None)), headers=headers)


@app.exception_handler(DataError)
async def handle_data_error(request: Request, exc: DataError):
    # PostgreSQL rejected a value Python accepts: an id past 2**31, a NUL byte in text.
    logger.warning("Rejected %s %s: %s", request.method, request.url.path, exc.orig)
    return JSONResponse(status_code=422, content=error_body("validation_error", "The request is not valid."))


@app.exception_handler(RequestValidationError)
async def handle_validation_error(request: Request, exc: RequestValidationError):
    fields = [
        {"field": ".".join(str(part) for part in e["loc"]), "message": e["msg"]}
        for e in exc.errors()
    ]
    return JSONResponse(
        status_code=422,
        content=error_body("validation_error", "The request is not valid.", fields),
    )


@app.exception_handler(StarletteHTTPException)
async def handle_http_error(request: Request, exc: StarletteHTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content=error_body("http_error", str(exc.detail)),
        headers=exc.headers,
    )


@app.get("/", tags=["Meta"], response_class=RedirectResponse, status_code=307)
def root():
    return RedirectResponse("/app/")


class HealthResponse(BaseModel):
    status: Literal["ok"]


@app.get("/healthz", tags=["Meta"], summary="Health check")
def health_check() -> HealthResponse:
    return HealthResponse(status="ok")
