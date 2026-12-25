"""Authentication service: registration, password login and audit logging."""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit.events import AuditEvent
from app.audit.writer import write_audit
from app.core.exceptions import AuthError, ConflictError, ForbiddenError
from app.core.security import hash_password, verify_password
from app.models.enums import AuditOutcome, Role
from app.models.user import User
from app.schemas.auth import RegisterRequest

# A valid Argon2 hash of a random value, used to equalize timing for unknown users.
_DUMMY_PASSWORD_HASH = hash_password("aegentix-dummy-password-not-used-for-login")


def get_user_by_identifier(db: Session, identifier: str) -> User | None:
    normalized = identifier.strip().lower()
    return (
        db.execute(select(User).where(or_(User.username == normalized, User.email == normalized)))
        .scalars()
        .one_or_none()
    )


def register_user(db: Session, payload: RegisterRequest) -> User:
    """Register a new active VIEWER account. Public registration never grants elevated roles."""
    existing = db.execute(
        select(User.id).where(
            or_(User.username == payload.username, User.email == str(payload.email).lower())
        )
    ).first()
    if existing is not None:
        raise ConflictError(
            "An account with that username or email already exists.",
            code="ACCOUNT_EXISTS",
        )
    user = User(
        username=payload.username,
        email=str(payload.email).lower(),
        password_hash=hash_password(payload.password),
        role=Role.VIEWER,
        is_active=True,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError(
            "An account with that username or email already exists.", code="ACCOUNT_EXISTS"
        ) from exc
    write_audit(
        db,
        AuditEvent.USER_REGISTERED,
        user_id=user.id,
        outcome=AuditOutcome.SUCCESS,
        resource_type="user",
        resource_id=str(user.id),
        details={"username": user.username, "role": user.role.value},
    )
    db.commit()
    db.refresh(user)
    return user


def login_user(db: Session, identifier: str, password: str) -> User:
    """Authenticate by username or email with a generic failure for every bad case."""
    user = get_user_by_identifier(db, identifier)
    stored_hash = user.password_hash if user is not None else _DUMMY_PASSWORD_HASH
    password_ok = verify_password(password, stored_hash)
    if user is None or not password_ok or not user.is_active:
        reason = "invalid_credentials"
        if user is not None and password_ok and not user.is_active:
            reason = "inactive_account"
        write_audit(
            db,
            AuditEvent.USER_LOGIN_FAILED,
            user_id=user.id if user is not None else None,
            outcome=AuditOutcome.FAILURE,
            resource_type="user",
            resource_id=str(user.id) if user is not None else None,
            details={"identifier": identifier[:80], "reason": reason},
        )
        db.commit()
        raise AuthError("Invalid username or password.", code="INVALID_CREDENTIALS")

    write_audit(
        db,
        AuditEvent.USER_LOGIN_SUCCEEDED,
        user_id=user.id,
        outcome=AuditOutcome.SUCCESS,
        resource_type="user",
        resource_id=str(user.id),
        details={"username": user.username},
    )
    db.commit()
    db.refresh(user)
    return user


def record_logout(db: Session, user: User) -> None:
    write_audit(
        db,
        AuditEvent.USER_LOGOUT,
        user_id=user.id,
        outcome=AuditOutcome.INFO,
        resource_type="user",
        resource_id=str(user.id),
    )
    db.commit()


def ensure_active(user: User | None) -> User:
    if user is None:
        raise AuthError("Authentication is required.")
    if not user.is_active:
        raise ForbiddenError("This account is disabled.", code="ACCOUNT_DISABLED")
    return user
