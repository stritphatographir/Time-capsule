import re

import anyio
from starlette.datastructures import Headers
from starlette.responses import JSONResponse

from app.exceptions import UploadTooLargeError
from app.services.storage import AVATAR_LIMIT, CHUNK_SIZE, MEDIA_LIMIT, MIB

MULTIPART_OVERHEAD = 64 * 1024
MEDIA_ROUTE = re.compile(r"/capsules/[^/]+/media")


class UploadBodyLimit:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "POST":
            await self.app(scope, receive, send)
            return

        path = scope["path"]
        root_path = scope.get("root_path", "")
        if path.startswith(root_path + "/"):
            path = path[len(root_path):]
        path = path.rstrip("/")
        if path == "/auth/me/avatar":
            file_limit = AVATAR_LIMIT
        elif MEDIA_ROUTE.fullmatch(path):
            file_limit = MEDIA_LIMIT
        else:
            await self.app(scope, receive, send)
            return

        body_limit = file_limit + MULTIPART_OVERHEAD
        error = UploadTooLargeError(f"Uploads may be at most {file_limit // MIB} MB.")
        rejected = JSONResponse(
            {"error": {"code": error.code, "message": error.message}},
            status_code=error.status_code,
            headers={"Cache-Control": "no-store"},
        )
        length = Headers(scope=scope).get("content-length", "")
        if length.isascii() and length.isdecimal():
            digits = length.lstrip("0")
            if len(digits) > len(str(body_limit)) or int(digits or "0") > body_limit:
                await rejected(scope, receive, send)
                return

        # Validate the complete body before giving it to the multipart parser.
        # A temporary file keeps the total body out of application memory.
        async with anyio.TemporaryFile(mode="w+b") as body:
            size = 0
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                chunk = message.get("body", b"")
                size += len(chunk)
                if size > body_limit:
                    await rejected(scope, receive, send)
                    return
                await body.write(chunk)
                if not message.get("more_body", False):
                    break

            await body.seek(0)
            remaining = size

            async def replay():
                nonlocal remaining
                if remaining < 0:
                    return await receive()
                chunk = await body.read(CHUNK_SIZE)
                remaining -= len(chunk)
                more = remaining > 0
                if not more:
                    remaining = -1
                return {"type": "http.request", "body": chunk, "more_body": more}

            await self.app(scope, replay, send)
