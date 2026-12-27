"""In-app notification service."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.core.time import utcnow
from app.models.enums import Role
from app.models.notification import Notification
from app.models.user import User
from app.schemas.notification import NotificationListResponse, NotificationOut


def create_notification(
    db: Session,
    *,
    user_id: int,
    type: str,
    title: str,
    message: str,
    link: str | None = None,
) -> Notification:
    item = Notification(
        user_id=user_id,
        type=type,
        title=title,
        message=message,
        link=link,
        is_read=False,
    )
    db.add(item)
    db.flush()
    return item


def notify_active_admins(
    db: Session,
    *,
    type: str,
    title: str,
    message: str,
    link: str | None = None,
) -> int:
    admins = (
        db.execute(
            select(User).where(User.role == Role.ADMIN, User.is_active.is_(True))
        )
        .scalars()
        .all()
    )
    for admin in admins:
        create_notification(
            db,
            user_id=admin.id,
            type=type,
            title=title,
            message=message,
            link=link,
        )
    return len(admins)


def list_user_notifications(
    db: Session, *, user_id: int, limit: int = 30
) -> NotificationListResponse:
    rows = (
        db.execute(
            select(Notification)
            .where(Notification.user_id == user_id)
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .limit(limit)
        )
        .scalars()
        .all()
    )
    unread_count = int(
        db.execute(
            select(func.count())
            .select_from(Notification)
            .where(Notification.user_id == user_id, Notification.is_read.is_(False))
        ).scalar_one()
    )
    return NotificationListResponse(
        items=[NotificationOut.model_validate(row) for row in rows],
        unread_count=unread_count,
    )


def mark_notification_read(
    db: Session, *, user_id: int, notification_id: int
) -> NotificationOut:
    item = (
        db.execute(
            select(Notification).where(
                Notification.id == notification_id,
                Notification.user_id == user_id,
            )
        )
        .scalars()
        .first()
    )
    if item is None:
        raise NotFoundError("Notification was not found.")
    if not item.is_read:
        item.is_read = True
        item.read_at = utcnow()
        db.commit()
    return NotificationOut.model_validate(item)


def mark_all_notifications_read(db: Session, *, user_id: int) -> int:
    now = utcnow()
    rows = (
        db.execute(
            select(Notification).where(
                Notification.user_id == user_id,
                Notification.is_read.is_(False),
            )
        )
        .scalars()
        .all()
    )
    for row in rows:
        row.is_read = True
        row.read_at = now
    db.commit()
    return len(rows)
