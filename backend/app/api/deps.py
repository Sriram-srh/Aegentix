"""FastAPI dependencies: DB sessions, authentication, permissions and runtime."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from typing import Any

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.exceptions import AuthError, ForbiddenError
from app.core.permissions import Permission, has_permission
from app.core.runtime import Runtime
from app.core.security import decode_access_token_claims
from app.models.user import User

bearer_scheme = HTTPBearer(auto_error=False, description="Optional Bearer JWT for API clients")


def get_runtime(request: Request) -> Runtime:
    return request.app.state.runtime


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.runtime.settings


def get_db(request: Request) -> Iterator[Session]:
    runtime: Runtime = request.app.state.runtime
    db = runtime.session_factory()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def _extract_token(
    request: Request, credentials: HTTPAuthorizationCredentials | None
) -> tuple[str | None, str | None]:
    settings: Settings = request.app.state.runtime.settings
    authorization = request.headers.get("authorization")
    if authorization:
        if credentials is None or credentials.scheme.lower() != "bearer":
            raise AuthError("Invalid authorization header.", code="INVALID_TOKEN")
        return credentials.credentials, "bearer"
    cookie_token = request.cookies.get(settings.cookie_name)
    if cookie_token:
        return cookie_token, "cookie"
    return None, None


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    settings: Settings = request.app.state.runtime.settings
    token, method = _extract_token(request, credentials)
    if not token:
        raise AuthError("Authentication is required.")
    user_id, token_version = decode_access_token_claims(token, settings)
    user = db.get(User, user_id)
    if user is None:
        raise AuthError("Invalid or expired access token.", code="INVALID_TOKEN")
    if not user.is_active:
        raise AuthError("This account is disabled.", code="ACCOUNT_DISABLED")
    if token_version != user.token_version:
        raise AuthError("Your session has expired. Please sign in again.", code="TOKEN_EXPIRED")
    request.state.auth_method = method
    request.state.user_id = user.id
    return user


def get_optional_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    try:
        return get_current_user(request, credentials, db)
    except AuthError:
        return None


def require_permission(permission: Permission) -> Callable[..., User]:
    """Dependency factory enforcing a backend permission, not a frontend hint."""

    def _dependency(current_user: User = Depends(get_current_user)) -> User:
        if not current_user.is_active or not has_permission(current_user.role, permission):
            raise ForbiddenError("You do not have permission to perform this action.")
        return current_user

    return _dependency


def auth_state(request: Request) -> dict[str, Any]:
    return {
        "auth_method": getattr(request.state, "auth_method", None),
        "user_id": getattr(request.state, "user_id", None),
    }
