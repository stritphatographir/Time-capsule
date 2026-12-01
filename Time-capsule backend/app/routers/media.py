from typing import Annotated

from fastapi import APIRouter, File, Path, UploadFile
from fastapi.responses import FileResponse

from app.auth import CurrentUser, OptionalUser
from app.database import DB
from app.routers.capsules import CapsuleId
from app.schemas.capsule import MediaOut
from app.services import media_service

router = APIRouter(tags=["Media"])
MediaId = Annotated[int, Path(ge=1)]


@router.post("/capsules/{capsule_id}/media", response_model=MediaOut, status_code=201)
def upload(db: DB, user: CurrentUser, capsule_id: CapsuleId, file: Annotated[UploadFile, File()]):
    return media_service.add_media(db, capsule_id, user, file)


@router.get("/media/{media_id}", response_class=FileResponse)
def download(db: DB, user: OptionalUser, media_id: MediaId):
    path, mime = media_service.get_media(db, media_id, user)
    return FileResponse(path, media_type=mime, headers={"X-Content-Type-Options": "nosniff"})


@router.delete("/media/{media_id}", status_code=204)
def delete(db: DB, user: CurrentUser, media_id: MediaId):
    media_service.delete_media(db, media_id, user)


@router.get("/avatars/{filename}", response_class=FileResponse)
def avatar(db: DB, filename: Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")]):
    path, mime = media_service.get_avatar(db, filename)
    return FileResponse(path, media_type=mime, headers={"X-Content-Type-Options": "nosniff"})