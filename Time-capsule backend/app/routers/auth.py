import os
from typing import Annotated

from fastapi import APIRouter, File, UploadFile, status

from app.auth import CurrentUser
from app.database import DB
from app.schemas.errors import ErrorResponse
from app.schemas.user import AuthConfig, GoogleLogin, ProfileUpdate, TokenOut, UserLogin, UserOut, UserRegister
from app.services import auth_service, capsule_service, media_service

router = APIRouter(
    prefix="/auth",
    tags=["Auth"],
    responses={422: {"model": ErrorResponse, "description": "Request validation failed"}},
)


@router.post(
    "/register",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new user",
    responses={409: {"model": ErrorResponse, "description": "Email or username already registered"}},
)
def register(db: DB, payload: UserRegister):
    return auth_service.register_user(db, payload)


@router.post(
    "/login",
    response_model=TokenOut,
    summary="Log in and get a JWT access token",
    responses={401: {"model": ErrorResponse, "description": "Incorrect login or password"}},
)
def login(db: DB, payload: UserLogin):
    token, user = auth_service.login_user(db, payload)
    return {"access_token": token, "user": user}


@router.get(
    "/me",
    response_model=UserOut,
    summary="Current user",
    responses={401: {"model": ErrorResponse, "description": "Missing or invalid token"}},
)
def me(user: CurrentUser):
    return user


@router.patch("/me", response_model=UserOut)
def update_me(db: DB, user: CurrentUser, payload: ProfileUpdate):
    return auth_service.update_profile(db, user, payload)


@router.post("/me/avatar", response_model=UserOut)
def upload_avatar(db: DB, user: CurrentUser, file: Annotated[UploadFile, File()]):
    return media_service.save_avatar(db, user, file)


@router.get("/config", response_model=AuthConfig)
def config():
    return {
        "google_client_id": os.getenv("GOOGLE_CLIENT_ID") or None,
        "min_lead_seconds": int(capsule_service.MIN_LEAD.total_seconds()),
    }


@router.post("/google", response_model=TokenOut, responses={401: {"model": ErrorResponse}, 503: {"model": ErrorResponse}})
def google_login(db: DB, payload: GoogleLogin):
    token, user = auth_service.login_google(db, payload.credential)
    return {"access_token": token, "user": user}
