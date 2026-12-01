import logging
import os
from pathlib import Path
from uuid import uuid4

from fastapi import UploadFile

from app.exceptions import InvalidMediaTypeError, UploadTooLargeError

logger = logging.getLogger(__name__)
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
AUDIO_TYPES = {"audio/webm", "audio/mpeg", "audio/mp4", "audio/ogg"}
MIB = 1024 * 1024
AVATAR_LIMIT = 5 * MIB
MEDIA_LIMIT = 10 * MIB
CHUNK_SIZE = 64 * 1024
MP4_BRANDS = {b"M4A ", b"M4B ", b"mp42", b"isom", b"iso2", b"dash"}


def file_path(filename):
    return Path(os.environ.get("MEDIA_DIR", "./media")) / filename


def remove_file(filename):
    if filename:
        try:
            file_path(filename).unlink(missing_ok=True)
        except OSError:
            logger.exception("Could not remove stored media %s", filename)


def matches_type(mime, data):
    match mime:
        case "image/jpeg":
            return data.startswith(b"\xff\xd8\xff")
        case "image/png":
            return data.startswith(b"\x89PNG\r\n\x1a\n")
        case "image/gif":
            return data.startswith((b"GIF87a", b"GIF89a"))
        case "image/webp":
            return data.startswith(b"RIFF") and data[8:12] == b"WEBP"
        case "audio/webm":
            return data.startswith(b"\x1a\x45\xdf\xa3") and b"\x42\x82\x84webm" in data[:256]
        case "audio/mpeg":
            id3 = (
                len(data) >= 10 and data.startswith(b"ID3") and 2 <= data[3] <= 4
                and data[4] != 0xff and all(byte < 0x80 for byte in data[6:10])
            )
            return id3 or (len(data) >= 2 and int.from_bytes(data[:2], "big") & 0xffe0 == 0xffe0)
        case "audio/mp4":
            if len(data) < 16 or data[4:8] != b"ftyp":
                return False
            end = int.from_bytes(data[:4], "big")
            if end < 16 or end % 4:
                return False
            return data[8:12] in MP4_BRANDS or any(
                data[offset:offset + 4] in MP4_BRANDS
                for offset in range(16, min(end, len(data)) - 3, 4)
            )
        case "audio/ogg":
            return data.startswith(b"OggS") and any(
                signature in data[:1024] for signature in (b"OpusHead", b"\x01vorbis", b"Speex   ", b"\x7fFLAC")
            )
        case _:
            return False


def save_upload(file: UploadFile, *, images_only=False):
    limit = AVATAR_LIMIT if images_only else MEDIA_LIMIT
    if file.size is not None and file.size > limit:
        raise UploadTooLargeError(f"Uploads may be at most {limit // MIB} MB.")
    mime = (file.content_type or "").split(";", 1)[0].strip().lower()
    allowed = IMAGE_TYPES if images_only else IMAGE_TYPES | AUDIO_TYPES
    chunk = file.file.read(CHUNK_SIZE)
    if mime not in allowed or not matches_type(mime, chunk):
        raise InvalidMediaTypeError("The file does not match an allowed media type.")
    filename = uuid4().hex
    path = file_path(filename)
    path.parent.mkdir(parents=True, exist_ok=True)
    output = path.open("xb")
    size = 0
    try:
        with output:
            while chunk:
                size += len(chunk)
                if size > limit:
                    raise UploadTooLargeError(f"Uploads may be at most {limit // MIB} MB.")
                output.write(chunk)
                chunk = file.file.read(CHUNK_SIZE)
    except (OSError, UploadTooLargeError):
        remove_file(filename)
        raise
    return filename, mime, size


def commit_upload(db, filename):
    try:
        db.commit()
    except Exception:
        remove_file(filename)
        raise