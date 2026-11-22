from fastapi import APIRouter, status

from app.auth import CurrentUser
from app.database import DB
from app.schemas.errors import ErrorResponse
from app.schemas.user import TokenOut, UserLogin, UserOut, UserRegister
from app.services import auth_service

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
    return TokenOut(access_token=auth_service.login_user(db, payload))


@router.get(
    "/me",
    response_model=UserOut,
    summary="Current user",
    responses={401: {"model": ErrorResponse, "description": "Missing or invalid token"}},
)
def me(user: CurrentUser):
    return user
