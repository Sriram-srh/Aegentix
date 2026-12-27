"""Password change and admin-approved password reset workflows."""

from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.audit.events import AuditEvent
from app.audit.writer import write_audit
from app.core.config import Settings
from app.core.exceptions import AuthError, ConflictError, NotFoundError, ValidationAppError
from app.core.security import hash_password, verify_password
from app.core.time import ensure_utc, utcnow
from app.models.enums import AuditOutcome, PasswordResetStatus
from app.models.password_reset import PasswordResetRequest
from app.models.user import User
from app.schemas.password_reset import (
    ApprovePasswordResetResponse,
    PasswordResetRequestOut,
)
from app.services.notification_service import create_notification, notify_active_admins


def _hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _to_out(row: PasswordResetRequest) -> PasswordResetRequestOut:
    return PasswordResetRequestOut(
        id=row.id,
        user_id=row.user_id,
        username=row.user.username,
        user_role=row.user.role.value,
        status=row.status.value,
        reason=row.reason,
        created_at=row.created_at,
        reviewed_by=row.reviewed_by,
        reviewed_by_username=row.reviewer.username if row.reviewer else None,
        reviewed_at=row.reviewed_at,
        review_note=row.review_note,
        token_expires_at=row.token_expires_at,
        token_used_at=row.token_used_at,
    )


def change_own_password(
    db: Session,
    *,
    user: User,
    current_password: str,
    new_password: str,
) -> None:
    """Allow an authenticated user (any role) to change only their own password."""
    if not verify_password(current_password, user.password_hash):
        write_audit(
            db,
            AuditEvent.PASSWORD_CHANGE_FAILED,
            user_id=user.id,
            outcome=AuditOutcome.FAILURE,
            resource_type="user",
            resource_id=str(user.id),
            details={"reason": "invalid_current_password"},
        )
        db.commit()
        raise AuthError("Current password is incorrect.", code="INVALID_CREDENTIALS")

    if verify_password(new_password, user.password_hash):
        raise ValidationAppError(
            "New password must be different from your current password."
        )

    user.password_hash = hash_password(new_password)
    user.token_version = (user.token_version or 1) + 1
    db.flush()

    write_audit(
        db,
        AuditEvent.PASSWORD_CHANGED,
        user_id=user.id,
        outcome=AuditOutcome.SUCCESS,
        resource_type="user",
        resource_id=str(user.id),
        details={"role": user.role.value, "sessions_invalidated": True},
    )
    db.commit()


def request_password_reset(
    db: Session,
    *,
    identifier: str,
    reason: str | None = None,
) -> PasswordResetRequest | None:
    """Create a pending password reset request and notify all active ADMIN users.

    Returns the created request if an active account matched and had no open request;
    callers must return a generic response so user existence is never leaked.
    """
    normalized = identifier.strip().lower()
    user = (
        db.execute(
            select(User).where(
                or_(User.username == normalized, User.email == normalized)
            )
        )
        .scalars()
        .first()
    )
    if user is None or not user.is_active:
        write_audit(
            db,
            AuditEvent.PASSWORD_RESET_FAILED,
            outcome=AuditOutcome.INFO,
            resource_type="password_reset_request",
            details={"reason": "unknown_or_inactive_account"},
        )
        db.commit()
        return None

    now = utcnow()
    existing = (
        db.execute(
            select(PasswordResetRequest).where(
                PasswordResetRequest.user_id == user.id,
                PasswordResetRequest.status.in_(
                    [PasswordResetStatus.PENDING, PasswordResetStatus.APPROVED]
                ),
            )
        )
        .scalars()
        .all()
    )
    for row in existing:
        if row.status == PasswordResetStatus.APPROVED and row.token_expires_at is not None:
            if ensure_utc(row.token_expires_at) <= now:
                row.status = PasswordResetStatus.EXPIRED
                continue
        # An active PENDING or unexpired APPROVED request already exists.
        write_audit(
            db,
            AuditEvent.PASSWORD_RESET_FAILED,
            user_id=user.id,
            outcome=AuditOutcome.DENIED,
            resource_type="password_reset_request",
            resource_id=str(row.id),
            details={"reason": "duplicate_reset_request"},
        )
        db.commit()
        return None

    reset_req = PasswordResetRequest(
        user_id=user.id,
        status=PasswordResetStatus.PENDING,
        reason=reason,
    )
    db.add(reset_req)
    db.flush()

    notify_active_admins(
        db,
        type="password_reset_requested",
        title="Password reset requested",
        message=f"{user.username} ({user.role.value}) requested a password reset.",
        link="/",
    )

    write_audit(
        db,
        AuditEvent.PASSWORD_RESET_REQUESTED,
        user_id=user.id,
        outcome=AuditOutcome.SUCCESS,
        resource_type="password_reset_request",
        resource_id=str(reset_req.id),
        details={"role": user.role.value},
    )
    db.commit()
    return reset_req


def list_password_reset_requests(
    db: Session,
    *,
    status_filter: PasswordResetStatus | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[PasswordResetRequestOut], int]:
    stmt = (
        select(PasswordResetRequest)
        .options(
            selectinload(PasswordResetRequest.user),
            selectinload(PasswordResetRequest.reviewer),
        )
    )
    count_stmt = select(func.count()).select_from(PasswordResetRequest)
    if status_filter is not None:
        stmt = stmt.where(PasswordResetRequest.status == status_filter)
        count_stmt = count_stmt.where(PasswordResetRequest.status == status_filter)

    total = int(db.execute(count_stmt).scalar_one())
    rows = (
        db.execute(
            stmt.order_by(
                PasswordResetRequest.created_at.desc(),
                PasswordResetRequest.id.desc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    return [_to_out(row) for row in rows], total


def approve_password_reset_request(
    db: Session,
    *,
    admin: User,
    request_id: int,
    settings: Settings,
) -> ApprovePasswordResetResponse:
    row = (
        db.execute(
            select(PasswordResetRequest)
            .options(
                selectinload(PasswordResetRequest.user),
                selectinload(PasswordResetRequest.reviewer),
            )
            .where(PasswordResetRequest.id == request_id)
        )
        .scalars()
        .first()
    )
    if row is None:
        raise NotFoundError("Password reset request was not found.")
    if row.status != PasswordResetStatus.PENDING:
        raise ConflictError(
            f"Password reset request #{row.id} is already {row.status.value.lower()}."
        )
    if not row.user.is_active:
        raise ConflictError("Cannot approve a password reset for an inactive user.")

    now = utcnow()
    raw_token = secrets.token_urlsafe(32)
    expires_at = now + timedelta(minutes=settings.approval_ttl_minutes)

    row.status = PasswordResetStatus.APPROVED
    row.token_hash = _hash_reset_token(raw_token)
    row.token_expires_at = expires_at
    row.reviewed_by = admin.id
    row.reviewed_at = now
    row.reviewer = admin
    db.flush()

    create_notification(
        db,
        user_id=row.user_id,
        type="password_reset_approved",
        title="Password reset approved",
        message=(
            "An administrator approved your password reset request. "
            "Use the single-use reset link to set a new password."
        ),
        link="/reset-password",
    )

    write_audit(
        db,
        AuditEvent.PASSWORD_RESET_APPROVED,
        user_id=admin.id,
        outcome=AuditOutcome.SUCCESS,
        resource_type="password_reset_request",
        resource_id=str(row.id),
        details={
            "target_user_id": row.user_id,
            "target_username": row.user.username,
            "expires_at": expires_at.isoformat(),
        },
    )
    db.commit()
    return ApprovePasswordResetResponse(
        request=_to_out(row),
        reset_token=raw_token,
        reset_path=f"/reset-password?token={raw_token}",
        expires_at=expires_at,
    )


def reject_password_reset_request(
    db: Session,
    *,
    admin: User,
    request_id: int,
    note: str | None = None,
) -> PasswordResetRequestOut:
    row = (
        db.execute(
            select(PasswordResetRequest)
            .options(
                selectinload(PasswordResetRequest.user),
                selectinload(PasswordResetRequest.reviewer),
            )
            .where(PasswordResetRequest.id == request_id)
        )
        .scalars()
        .first()
    )
    if row is None:
        raise NotFoundError("Password reset request was not found.")
    if row.status != PasswordResetStatus.PENDING:
        raise ConflictError(
            f"Password reset request #{row.id} is already {row.status.value.lower()}."
        )

    now = utcnow()
    row.status = PasswordResetStatus.REJECTED
    row.reviewed_by = admin.id
    row.reviewed_at = now
    row.review_note = note
    row.reviewer = admin
    db.flush()

    create_notification(
        db,
        user_id=row.user_id,
        type="password_reset_rejected",
        title="Password reset rejected",
        message=(
            "Your password reset request was rejected by an administrator. "
            "Your password has not been changed."
        ),
        link="/login",
    )

    write_audit(
        db,
        AuditEvent.PASSWORD_RESET_REJECTED,
        user_id=admin.id,
        outcome=AuditOutcome.INFO,
        resource_type="password_reset_request",
        resource_id=str(row.id),
        details={
            "target_user_id": row.user_id,
            "target_username": row.user.username,
        },
    )
    db.commit()
    return _to_out(row)


def complete_password_reset(
    db: Session,
    *,
    raw_token: str,
    new_password: str,
) -> User:
    token_digest = _hash_reset_token(raw_token)
    row = (
        db.execute(
            select(PasswordResetRequest)
            .options(selectinload(PasswordResetRequest.user))
            .where(PasswordResetRequest.token_hash == token_digest)
        )
        .scalars()
        .first()
    )
    if row is None:
        write_audit(
            db,
            AuditEvent.PASSWORD_RESET_FAILED,
            outcome=AuditOutcome.FAILURE,
            resource_type="password_reset_request",
            details={"reason": "invalid_reset_token"},
        )
        db.commit()
        raise AuthError("Invalid or expired password reset link.", code="INVALID_RESET_TOKEN")

    now = utcnow()
    if row.token_used_at is not None or row.status != PasswordResetStatus.APPROVED:
        write_audit(
            db,
            AuditEvent.PASSWORD_RESET_FAILED,
            user_id=row.user_id,
            outcome=AuditOutcome.DENIED,
            resource_type="password_reset_request",
            resource_id=str(row.id),
            details={"reason": f"status_{row.status.value.lower()}"},
        )
        db.commit()
        raise AuthError(
            "This password reset link has already been used or is no longer active.",
            code="INVALID_RESET_TOKEN",
        )

    if row.token_expires_at is None or ensure_utc(row.token_expires_at) <= now:
        row.status = PasswordResetStatus.EXPIRED
        db.flush()
        write_audit(
            db,
            AuditEvent.PASSWORD_RESET_FAILED,
            user_id=row.user_id,
            outcome=AuditOutcome.FAILURE,
            resource_type="password_reset_request",
            resource_id=str(row.id),
            details={"reason": "reset_token_expired"},
        )
        db.commit()
        raise AuthError(
            "This password reset link has expired. Submit a new request.",
            code="RESET_TOKEN_EXPIRED",
        )

    user = row.user
    if not user.is_active:
        raise AuthError("This account is disabled.", code="ACCOUNT_DISABLED")

    user.password_hash = hash_password(new_password)
    user.token_version = (user.token_version or 1) + 1
    row.status = PasswordResetStatus.COMPLETED
    row.token_used_at = now
    db.flush()

    write_audit(
        db,
        AuditEvent.PASSWORD_RESET_COMPLETED,
        user_id=user.id,
        outcome=AuditOutcome.SUCCESS,
        resource_type="password_reset_request",
        resource_id=str(row.id),
        details={"role": user.role.value, "sessions_invalidated": True},
    )
    db.commit()
    return user
