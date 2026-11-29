"""Avatar upload validation and normalisation.

Split out of ``profile.py`` so the size limits, the magic-byte sniff and the
WebP re-encode live in one place. ``profile.py`` re-exports the public names so
existing imports keep working.
"""

import io
import logging
import warnings

from fastapi import HTTPException, status
from PIL import Image, ImageOps

profile_logger = logging.getLogger(__name__)

AVATAR_MAX_BYTES = 1 * 1024 * 1024


# ── Avatar normalisation (T17/A1) ────────────────────────────────────────────
# Whatever the client uploads, what lands in the DB is a small WebP. Storing the
# raw upload meant a 1MB base64 blob (~1.3MB of text) in a column that every
# authenticated request pulled through the row; a 256x256 WebP is a few KB.
AVATAR_MAX_DIMENSION = 256
AVATAR_WEBP_QUALITY = 80
AVATAR_OUTPUT_MIME = "image/webp"
# A decompression bomb is a tiny file that expands to gigabytes in memory.
# Pillow warns above this ceiling and raises above 2x it; the warning is turned
# into an error locally (see ``_normalise_avatar_image``) so anything over the
# ceiling is refused rather than decoded.
AVATAR_MAX_PIXELS = 20_000_000
Image.MAX_IMAGE_PIXELS = AVATAR_MAX_PIXELS


# ── Avatar content validation ────────────────────────────────────────────────
# The extension check alone can be lied to (an attacker renames payload.html to
# payload.png), and the DB stores whatever arrives. Browsers rely on the CSP —
# fixing that here means we defence-in-depth: the sniffed bytes must match the
# declared type. This is deliberately a "first 12 bytes" check so it also catches
# polyglot files whose real payload begins with HTML/script text.
_AVATAR_MAGIC: dict[str, bytes] = {
    "image/jpeg": b"\xff\xd8\xff",          # JPEG — byte 3 varies per marker
    "image/png": b"\x89PNG\r\n\x1a\n",       # full signature
    "image/gif": b"GIF87a",                   # GIF87a
    "image/gif_alt": b"GIF89a",               # GIF89a
}
_ALLOWED_AVATAR_MIMES = {"image/jpeg", "image/png", "image/gif"}


def _validate_avatar_content(data: bytes, declared_mime: str) -> str:
    """Sniff the real content type from magic bytes; return the sniffed MIME.

    Raises ``HTTPException(400)`` when the bytes do not belong to an allowed
    image format or disagree with the declared content type.
    """
    sniffed: str | None = None
    if data.startswith(_AVATAR_MAGIC["image/jpeg"]):
        sniffed = "image/jpeg"
    elif data.startswith(_AVATAR_MAGIC["image/png"]):
        sniffed = "image/png"
    elif data.startswith(_AVATAR_MAGIC["image/gif"]) or data.startswith(
        _AVATAR_MAGIC["image/gif_alt"]
    ):
        sniffed = "image/gif"

    if sniffed is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="รองรับเฉพาะไฟล์รูปภาพ JPEG, PNG หรือ GIF เท่านั้น",
        )

    if declared_mime and declared_mime not in _ALLOWED_AVATAR_MIMES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Content-Type ของไฟล์ไม่อยู่ในประเภทที่รองรับ",
        )

    # A declared type is a client-supplied hint; the sniffed value wins. When
    # both exist but disagree (e.g. text/html named .png), refuse.
    if declared_mime and sniffed != declared_mime and declared_mime in _ALLOWED_AVATAR_MIMES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="เนื้อหาไฟล์ไม่ตรงกับประเภทที่ประกาศ",
        )
    return sniffed


def _normalise_avatar_image(data: bytes) -> bytes:
    """Downscale an uploaded image to a bounded WebP and return the bytes.

    ``exif_transpose`` applies the camera orientation first (otherwise a
    portrait photo is stored sideways), then the result is thumbnailed to
    ``AVATAR_MAX_DIMENSION`` and re-encoded as WebP at ``AVATAR_WEBP_QUALITY``.

    Raises ``HTTPException(400)`` with a Thai message for anything Pillow
    cannot process: corrupt/truncated payloads, and decompression bombs (the
    magic-byte sniff has already rejected every non-JPEG/PNG/GIF file).
    """
    try:
        with warnings.catch_warnings():
            # A warning here means the image is above the 20MP ceiling, which is
            # treated as a refusal rather than as a decode-worthy image.
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as source:
                image = ImageOps.exif_transpose(source)
                image = image.convert("RGB")
                image.thumbnail((AVATAR_MAX_DIMENSION, AVATAR_MAX_DIMENSION))
                buffer = io.BytesIO()
                image.save(buffer, format="WEBP", quality=AVATAR_WEBP_QUALITY)
        return buffer.getvalue()
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        # The warning is raised as an error above, so a payload between the
        # ceiling and twice it lands here just like a true bomb.
        profile_logger.warning("avatar upload refused: image exceeds the pixel ceiling")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="รูปภาพมีขนาดพิกเซลใหญ่เกินไป กรุณาใช้รูปภาพที่เล็กลง",
        )
    except HTTPException:
        raise
    except Exception:
        # Pillow raises a broad family of errors for malformed files
        # (UnidentifiedImageError, OSError, ValueError, the bomb warning above).
        profile_logger.warning("avatar image could not be decoded", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ไม่สามารถประมวลผลไฟล์รูปภาพได้ กรุณาใช้ไฟล์ JPEG, PNG หรือ GIF ที่ถูกต้อง",
        )
