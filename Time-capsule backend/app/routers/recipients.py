"""Получатели доступны по адресу своей капсулы."""
from typing import Annotated

from fastapi import APIRouter, Path, Response, status

from app.auth import CurrentUser
from app.database import DB
from app.schemas.errors import ErrorResponse
from app.schemas.recipient import RecipientCreate, RecipientOut
from app.services import recipient_service

router = APIRouter(
    prefix="/capsules/{capsule_id}/recipients",
    tags=["Recipients"],
    responses={422: {"model": ErrorResponse, "description": "Request validation failed"}},
)

CapsuleId = Annotated[int, Path(ge=1, description="Capsule id")]
RecipientId = Annotated[int, Path(ge=1, description="Recipient id")]

NOT_FOUND = {
    401: {"model": ErrorResponse, "description": "Missing or invalid token"},
    403: {"model": ErrorResponse, "description": "Not your capsule"},
    404: {"model": ErrorResponse, "description": "Capsule or recipient not found"},
}


@router.get("", response_model=list[RecipientOut], summary="List recipients", responses=NOT_FOUND)
def list_recipients(db: DB, user: CurrentUser, capsule_id: CapsuleId):
    return recipient_service.list_recipients(db, capsule_id, user)


@router.post(
    "",
    response_model=RecipientOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a recipient",
    responses={
        **NOT_FOUND,
        409: {"model": ErrorResponse, "description": "Duplicate, limit reached or capsule not sealed"},
    },
)
def add_recipient(db: DB, user: CurrentUser, capsule_id: CapsuleId, payload: RecipientCreate):
    return recipient_service.add_recipient(db, capsule_id, payload, user)


@router.delete(
    "/{recipient_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a recipient",
    responses={**NOT_FOUND, 409: {"model": ErrorResponse, "description": "Capsule is no longer sealed"}},
)
def remove_recipient(db: DB, user: CurrentUser, capsule_id: CapsuleId, recipient_id: RecipientId):
    recipient_service.remove_recipient(db, capsule_id, recipient_id, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
