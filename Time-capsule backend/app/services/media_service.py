from sqlalchemy import func, select

from app.exceptions import NotAuthenticatedError, NotFoundError, PermissionDeniedError, ConflictError
from app.models import Capsule, Media, User
from app.services import capsule_service, storage
from app.services.social_common import utcnow


def save_avatar(db, user, file):
    user = db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
    previous = user.avatar_file
    filename, mime, _ = storage.save_upload(file, images_only=True)
    user.avatar_file = filename
    user.avatar_mime = mime
    storage.commit_upload(db, filename)
    storage.remove_file(previous)
    return user


def get_avatar(db, filename):
    mime = db.scalar(select(User.avatar_mime).where(User.avatar_file == filename))
    path = storage.file_path(filename)
    if mime is None or not path.is_file():
        raise NotFoundError("Avatar not found.")
    return path, mime


def add_media(db, capsule_id, user, file):
    row = capsule_service.get_record(db, capsule_id, lock=True)
    if row.owner_id != user.id and "contributor" not in capsule_service.member_roles(row, user):
        raise PermissionDeniedError("Only the owner or a contributor can upload media.")
    capsule_service.require_sealed(row)
    count = db.scalar(select(func.count()).select_from(Media).where(Media.capsule_id == capsule_id))
    if count >= 10:
        raise ConflictError("A capsule can hold at most 10 files.")
    filename, mime, size = storage.save_upload(file)
    media = Media(capsule_id=capsule_id, uploader_id=user.id, filename=filename, mime=mime,
                  size=size, created_at=utcnow())
    db.add(media)
    storage.commit_upload(db, filename)
    return media


def get_media(db, media_id, user):
    media = db.get(Media, media_id)
    if user is None and media is None:
        raise NotAuthenticatedError("Authentication required.")
    if media is None:
        raise NotFoundError("Media not found.")
    if user is None:
        # Public media can be embedded without credentials.
        row = db.scalar(select(Capsule).where(
            Capsule.id == media.capsule_id, capsule_service.visible_capsules(None),
        ))
        if row is None:
            raise NotAuthenticatedError("Authentication required.")
    else:
        row = capsule_service.get_visible(db, media.capsule_id, user)
    path = storage.file_path(media.filename)
    if row.opened_at is None or not path.is_file():
        raise NotFoundError("Media not found.")
    return path, media.mime


def delete_media(db, media_id, user):
    media = db.get(Media, media_id)
    if media is None:
        raise NotFoundError("Media not found.")
    row = capsule_service.get_record(db, media.capsule_id, lock=True)
    # Reload under the capsule lock, which also serializes open and upload.
    media = db.get(Media, media_id, populate_existing=True)
    if media is None:
        raise NotFoundError("Media not found.")
    if user.id not in (row.owner_id, media.uploader_id):
        raise PermissionDeniedError("Only the owner or uploader can delete media.")
    capsule_service.require_sealed(row)
    filename = media.filename
    db.delete(media)
    db.commit()
    storage.remove_file(filename)