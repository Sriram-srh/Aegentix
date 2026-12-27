"""Password hashing, JWT creation/validation and browser cookie/CSRF helpers."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta

import jwt
from fastapi import Response
from pwdlib import PasswordHash
from pwdlib.exceptions import UnknownHashError

from app.core.config import Settings
from app.core.exceptions import AuthError
from app.core.time import ensure_utc, utcnow

_password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    """Hash a password with the recommended configured hasher (Argon2id)."""
    return _password_hash.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a password against a stored hash; never raise on malformed hashes."""
    try:
        return bool(_password_hash.verify(password, password_hash))
    except (UnknownHashError, ValueError, TypeError):
        return False


def needs_rehash(password_hash: str) -> bool:
    try:
        return bool(_password_hash.verify_and_update("", password_hash)[1])
    except Exception:  # pragma: no cover - defensive only
        return False


def create_access_token(
    user_id: int,
    settings: Settings,
    *,
    token_version: int = 1,
    now: datetime | None = None,
) -> tuple[str, int]:
    """Create a short-lived signed JWT access token and return (token, expires_in)."""
    issued_at = ensure_utc(now) if now else utcnow()
    expires_in = settings.access_token_expire_seconds
    expires_at = issued_at + timedelta(seconds=expires_in)
    payload = {
        "sub": str(user_id),
        "tv": token_version,
        "iat": int(issued_at.timestamp()),
        "exp": int(expires_at.timestamp()),
        "jti": uuid.uuid4().hex,
        "type": "access",
    }
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return token, expires_in


def decode_access_token_claims(token: str, settings: Settings) -> tuple[int, int]:
    """Validate a JWT and return (user_id, token_version). Raises AuthError on any problem."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["exp", "iat", "sub"]},
        )
        if payload.get("type") != "access":
            raise AuthError("Invalid or expired access token.", code="INVALID_TOKEN")
        subject = payload.get("sub")
        if not isinstance(subject, str) or not subject.isdigit():
            raise AuthError("Invalid or expired access token.", code="INVALID_TOKEN")
        raw_tv = payload.get("tv", 1)
        if not isinstance(raw_tv, int) or isinstance(raw_tv, bool) or raw_tv < 1:
            raise AuthError("Invalid or expired access token.", code="INVALID_TOKEN")
        return int(subject), raw_tv
    except AuthError:
        raise
    except jwt.ExpiredSignatureError as exc:
        raise AuthError("Your session has expired. Please sign in again.", code="TOKEN_EXPIRED") from exc
    except jwt.PyJWTError as exc:
        raise AuthError("Invalid or expired access token.", code="INVALID_TOKEN") from exc


def decode_access_token(token: str, settings: Settings) -> int:
    """Validate a JWT and return the user id. Raises AuthError on any problem."""
    user_id, _ = decode_access_token_claims(token, settings)
    return user_id


def generate_csrf_token() -> str:
    return secrets.token_urlsafe(32)


def constant_time_equals(left: str | None, right: str | None) -> bool:
    if not left or not right:
        return False
    try:
        return secrets.compare_digest(left.encode("utf-8"), right.encode("utf-8"))
    except Exception:
        return False


def set_auth_cookies(response: Response, access_token: str, csrf_token: str, settings: Settings) -> None:
    """Set HttpOnly access cookie and readable double-submit CSRF cookie."""
    secure = settings.cookie_secure_effective
    samesite = settings.cookie_samesite
    max_age = settings.access_token_expire_seconds
    response.set_cookie(
        key=settings.cookie_name,
        value=access_token,
        max_age=max_age,
        httponly=True,
        secure=secure,
        samesite=samesite,
        path="/",
    )
    response.set_cookie(
        key=settings.csrf_cookie_name,
        value=csrf_token,
        max_age=max_age,
        httponly=False,
        secure=secure,
        samesite=samesite,
        path="/",
    )


def clear_auth_cookies(response: Response, settings: Settings) -> None:
    secure = settings.cookie_secure_effective
    samesite = settings.cookie_samesite
    response.delete_cookie(
        key=settings.cookie_name,
        path="/",
        secure=secure,
        httponly=True,
        samesite=samesite,
    )
    response.delete_cookie(
        key=settings.csrf_cookie_name,
        path="/",
        secure=secure,
        httponly=False,
        samesite=samesite,
    )
