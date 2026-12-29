"""Image validation and private Supabase Storage upload service (Phase 2)."""

import time
from io import BytesIO
from uuid import uuid4

from fastapi import UploadFile, status
from PIL import Image, UnidentifiedImageError

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.logging import get_logger
from app.database.supabase import get_supabase_admin_client

logger = get_logger(__name__)

_MIME_TO_EXT = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}

_FORMAT_TO_MIME = {
    "JPEG": "image/jpeg",
    "PNG": "image/png",
    "WEBP": "image/webp",
}


async def validate_image_upload(file: UploadFile) -> tuple[bytes, str, str]:
    """Read and validate uploaded image bytes, MIME type, actual format, and size."""
    settings = get_settings()
    allowed_types = set(settings.allowed_image_type_list)
    max_bytes = settings.max_image_size_mb * 1024 * 1024

    content_type = (file.content_type or "").lower()
    if content_type not in allowed_types:
        raise AppError(
            f"Unsupported image type. Allowed types: {', '.join(sorted(allowed_types))}.",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="invalid_image_type",
        )

    data = await file.read(max_bytes + 1)
    if not data:
        raise AppError(
            "Uploaded image file is empty.",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="empty_image",
        )
    if len(data) > max_bytes:
        raise AppError(
            f"Image exceeds the maximum allowed size of {settings.max_image_size_mb} MB.",
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            code="image_too_large",
        )

    try:
        with Image.open(BytesIO(data)) as img:
            actual_format = (img.format or "").upper()
            img.verify()
    except (UnidentifiedImageError, OSError) as exc:
        raise AppError(
            "Uploaded file is not a valid image.",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="corrupt_image",
        ) from exc

    detected_mime = _FORMAT_TO_MIME.get(actual_format)
    if not detected_mime or detected_mime not in allowed_types:
        raise AppError(
            "Image file content does not match an allowed format (JPEG, PNG, WebP).",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="invalid_image_format",
        )

    return data, detected_mime, _MIME_TO_EXT[detected_mime]


def upload_item_image(
    data: bytes,
    content_type: str,
    extension: str,
    college_id: str,
    user_id: str,
) -> str:
    """Upload validated image bytes to private Supabase Storage under <college_id>/<user_id>/."""
    settings = get_settings()
    admin_client = get_supabase_admin_client()

    object_path = f"{college_id}/{user_id}/{uuid4()}.{extension}"
    try:
        admin_client.storage.from_(settings.supabase_storage_bucket).upload(
            path=object_path,
            file=data,
            file_options={"content-type": content_type, "upsert": "false"},
        )
    except Exception as exc:
        logger.error("Supabase Storage upload failed for %s: %s", object_path, exc)
        raise AppError(
            "Failed to store item image. Verify the private storage bucket exists.",
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="storage_upload_failed",
        ) from exc

    return object_path


_SIGNED_URL_CACHE: dict[str, tuple[float, str]] = {}


def create_signed_image_url(image_path: str | None) -> str | None:
    """Generate a short-lived signed URL for a private storage object (with TTL cache)."""
    if not image_path:
        return None
    return create_signed_image_urls_batch([image_path]).get(image_path)


def create_signed_image_urls_batch(image_paths: list[str | None]) -> dict[str, str]:
    """Batch-generate signed URLs in a single Supabase Storage request with TTL caching."""
    unique_paths = list({p for p in image_paths if p})
    if not unique_paths:
        return {}

    now = time.monotonic()
    result: dict[str, str] = {}
    missing: list[str] = []
    for path in unique_paths:
        cached = _SIGNED_URL_CACHE.get(path)
        if cached and cached[0] > now:
            result[path] = cached[1]
        else:
            missing.append(path)

    if not missing:
        return result

    settings = get_settings()
    ttl = max(60, min(2400, settings.signed_url_expiry_seconds - 120))
    try:
        admin_client = get_supabase_admin_client()
        bucket = admin_client.storage.from_(settings.supabase_storage_bucket)
        if len(missing) == 1:
            resp = bucket.create_signed_url(missing[0], settings.signed_url_expiry_seconds)
            if isinstance(resp, dict):
                url = resp.get("signedURL") or resp.get("signedUrl")
                if url:
                    _SIGNED_URL_CACHE[missing[0]] = (now + ttl, url)
                    result[missing[0]] = url
        else:
            resp = bucket.create_signed_urls(missing, settings.signed_url_expiry_seconds)
            if isinstance(resp, list):
                for entry in resp:
                    if not isinstance(entry, dict):
                        continue
                    path = entry.get("path")
                    url = entry.get("signedURL") or entry.get("signedUrl")
                    if path and url:
                        _SIGNED_URL_CACHE[path] = (now + ttl, url)
                        result[path] = url
    except Exception as exc:
        logger.warning("Could not batch-create signed URLs (%d paths): %s", len(missing), exc)

    return result
