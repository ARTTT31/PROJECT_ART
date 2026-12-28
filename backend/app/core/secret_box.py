# -*- coding: utf-8 -*-
"""Encrypt at-rest secrets (per-account RTSP camera credentials and VAPID keys).

The key is derived from ``SECRET_KEY`` instead of being stored beside the
ciphertext, so a leaked database dump alone does not expose stored secrets.
Changing ``SECRET_KEY`` invalidates existing ciphertext; callers treat an
unreadable value as unconfigured instead of raising a 500.
"""

import base64
import logging

from cryptography.fernet import Fernet, InvalidToken

from app.core.utils import secret_key_digest

logger = logging.getLogger(__name__)


def secret_cipher() -> Fernet:
    """The Fernet key every at-rest secret in the app is encrypted with."""
    return Fernet(base64.urlsafe_b64encode(secret_key_digest()))


def encrypt_secret(value: str) -> str:
    """Return an opaque token for ``value``; never empty for a non-empty input."""
    return secret_cipher().encrypt(value.encode("utf-8")).decode("ascii")


def decrypt_secret(token: str | None) -> str:
    """Decrypt a stored token, returning ``""`` when it is missing or unreadable."""
    if not token:
        return ""
    try:
        return secret_cipher().decrypt(token.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError):
        # SECRET_KEY rotated (or the column holds a plaintext value from a
        # manual edit): behave like an unconfigured account instead of a 500.
        logger.warning("Stored secret could not be decrypted; ignoring it")
        return ""
