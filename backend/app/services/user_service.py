"""User administration services (ADMIN only)."""

from __future__ import annotations

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.audit.events import AuditEvent
from app.audit.redaction import escape_like_pattern
from app.audit.writer import write_audit
from app.core.exceptions import ConflictError, ForbiddenError, NotFoundError
from app.core.permissions import Permission, has_permission
from app.models.enums import AuditOutcome, Role
from app.models.user import User
from app.schemas.user import UserUpdateRequest


def _require_user_manager(actor: User) -> None:
    if not actor.is_active or not has_permission(actor.role, Permission.USERS_MANAGE):
        raise ForbiddenError("Administrator access is required.")


def list_users(
    db: Session,
    actor: User,
    *,
    page: int,
    page_size: int,
    query: str | None = None,
    role: Role | None = None,
    is_active: bool | None = None,
) -> tuple[list[User], int]:
    _require_user_manager(actor)
    stmt = select(User)
    if query:
        pattern = f"%{escape_like_pattern(query.strip().lower())}%"
        stmt = stmt.where(
            or_(User.username.ilike(pattern, escape="\\"), User.email.ilike(pattern, escape="\\"))
        )
    if role is not None:
        stmt = stmt.where(User.role == role)
    if is_active is not None:
        stmt = stmt.where(User.is_active == is_active)
    total = int(db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one())
    rows = (
        db.execute(stmt.order_by(User.id.asc()).offset((page - 1) * page_size).limit(page_size))
        .scalars()
        .all()
    )
    return list(rows), total


def update_user(db: Session, actor: User, user_id: int, payload: UserUpdateRequest) -> User:
    _require_user_manager(actor)
    target = db.get(User, user_id)
    if target is None:
        raise NotFoundError("The user was not found.")

    if target.id == actor.id and (
        (payload.role is not None and payload.role != target.role) or (payload.is_active is False)
    ):
        raise ConflictError(
            "You cannot change your own role or deactivate your own account.",
            code="SELF_MODIFICATION_FORBIDDEN",
        )

    removing_active_admin = (
        target.role == Role.ADMIN
        and target.is_active
        and ((payload.role is not None and payload.role != Role.ADMIN) or payload.is_active is False)
    )
    if removing_active_admin:
        active_admins = int(
            db.execute(
                select(func.count())
                .select_from(User)
                .where(User.role == Role.ADMIN, User.is_active.is_(True))
            ).scalar_one()
        )
        if active_admins <= 1:
            raise ConflictError(
                "The platform must keep at least one active administrator.",
                code="LAST_ADMIN_PROTECTED",
            )

    changed = False
    if payload.role is not None and payload.role != target.role:
        previous_role = target.role
        target.role = payload.role
        changed = True
        write_audit(
            db,
            AuditEvent.USER_ROLE_CHANGED,
            user_id=actor.id,
            outcome=AuditOutcome.SUCCESS,
            resource_type="user",
            resource_id=str(target.id),
            details={"before": previous_role.value, "after": target.role.value, "target_user_id": target.id},
        )
    if payload.is_active is not None and payload.is_active != target.is_active:
        previous_active = target.is_active
        target.is_active = payload.is_active
        changed = True
        write_audit(
            db,
            AuditEvent.USER_STATUS_CHANGED,
            user_id=actor.id,
            outcome=AuditOutcome.SUCCESS,
            resource_type="user",
            resource_id=str(target.id),
            details={
                "before": previous_active,
                "after": target.is_active,
                "target_user_id": target.id,
            },
        )
    if changed:
        db.commit()
        db.refresh(target)
    return target
