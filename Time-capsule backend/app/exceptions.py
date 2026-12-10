"""Сервисы сообщают об ошибках через эти исключения. Ответ клиенту собирает main.py."""

class AppError(Exception):
    status_code = 400
    code = "bad_request"

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class CapsuleNotFoundError(AppError):
    status_code = 404
    code = "capsule_not_found"


class RecipientNotFoundError(AppError):
    status_code = 404
    code = "recipient_not_found"


class InvalidOpenDateError(AppError):
    status_code = 400
    code = "invalid_open_date"


class CapsuleLockedError(AppError):
    status_code = 403
    code = "capsule_locked"


class AlreadyOpenedError(AppError):
    status_code = 409
    code = "already_opened"


class CapsuleNotEditableError(AppError):
    status_code = 409
    code = "capsule_not_editable"


class DuplicateRecipientError(AppError):
    status_code = 409
    code = "duplicate_recipient"


class RecipientLimitError(AppError):
    status_code = 409
    code = "recipient_limit_reached"


class MusicSearchUnavailableError(AppError):
    status_code = 502
    code = "music_search_unavailable"


class NoteLimitError(AppError):
    status_code = 409
    code = "note_limit_reached"


class NotAuthenticatedError(AppError):
    status_code = 401
    code = "not_authenticated"
    # Для 401 по стандарту нужен заголовок WWW-Authenticate.
    headers = {"WWW-Authenticate": "Bearer"}


class InvalidCredentialsError(NotAuthenticatedError):
    code = "invalid_credentials"


class PermissionDeniedError(AppError):
    status_code = 403
    code = "forbidden"


class GoogleUnavailableError(AppError):
    status_code = 503
    code = "google_unavailable"


class DuplicateUserError(AppError):
    status_code = 409
    code = "duplicate_user"


class NotFoundError(AppError):
    status_code = 404
    code = "not_found"


class ConflictError(AppError):
    status_code = 409
    code = "conflict"


class FieldError(AppError):
    status_code = 422
    code = "validation_error"

    def __init__(self, fields):
        super().__init__("The request is not valid.")
        self.fields = fields


class UploadTooLargeError(AppError):
    status_code = 413
    code = "upload_too_large"


class InvalidMediaTypeError(AppError):
    status_code = 415
    code = "invalid_media_type"


class RateLimitError(AppError):
    status_code = 429
    code = "rate_limit_exceeded"

    def __init__(self, retry_after):
        super().__init__("Too many requests. Try again later.")
        self.headers = {"Retry-After": str(retry_after)}
