from datetime import datetime
from typing import Literal

from pydantic import ConfigDict, Field, field_validator

from app.schemas.base import CamelModel
from app.schemas.recipient import EMAIL_PATTERN


class UserRegister(CamelModel):
    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9_]+$")
    password: str = Field(min_length=8, max_length=72)

    model_config = ConfigDict(
        json_schema_extra={"example": {"email": "ana@example.com", "username": "ana", "password": "correct-horse-1"}}
    )

    @field_validator("email")
    @classmethod
    def lowercase_email(cls, value: str) -> str:
        return value.lower()

    @field_validator("username")
    @classmethod
    def lowercase_username(cls, value: str) -> str:
        return value.lower()

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        # bcrypt читает только первые 72 байта, а русские буквы занимают по 2 байта.
        if len(value.encode()) > 72:
            raise ValueError("Password must be at most 72 bytes long.")
        if value.strip() != value or not value.strip():
            raise ValueError("Password must not start or end with spaces.")
        return value


class UserLogin(CamelModel):
    # Входить можно по email или по username.
    login: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=72)

    model_config = ConfigDict(json_schema_extra={"example": {"login": "ana@example.com", "password": "correct-horse-1"}})

    @field_validator("login")
    @classmethod
    def lowercase_login(cls, value: str) -> str:
        return value.lower()


class UserOut(CamelModel):
    id: int
    email: str
    username: str
    role: Literal["user", "admin"]
    created_at: datetime


class TokenOut(CamelModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
