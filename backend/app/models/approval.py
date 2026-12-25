from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import JSON, CheckConstraint, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.time import utcnow
from app.models.base import Base, TimestampMixin, UTCDateTime, enum_type
from app.models.enums import ApprovalStatus, RiskLevel

if TYPE_CHECKING:
    from app.models.execution import AgentExecution
    from app.models.user import User


class ApprovalRequest(TimestampMixin, Base):
    __tablename__ = "approval_requests"
    __table_args__ = (
        CheckConstraint("reviewed_by IS NULL OR reviewed_by <> requested_by", name="no_self_review"),
        CheckConstraint("length(payload_hash) = 64", name="payload_hash_sha256"),
        Index("ix_approval_requests_status_expires", "status", "expires_at"),
        Index("ix_approval_requests_requested_by", "requested_by"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    execution_id: Mapped[int] = mapped_column(ForeignKey("agent_executions.id"), nullable=False, index=True)
    requested_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    action_type: Mapped[str] = mapped_column(String(64), nullable=False)
    action_payload: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    risk_level: Mapped[RiskLevel] = mapped_column(enum_type(RiskLevel, "risk_level"), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    target_resource: Mapped[str | None] = mapped_column(String(160), nullable=True)
    status: Mapped[ApprovalStatus] = mapped_column(
        enum_type(ApprovalStatus, "approval_status"),
        nullable=False,
        default=ApprovalStatus.PENDING,
        index=True,
    )
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True, unique=True)
    executed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)

    execution: Mapped[AgentExecution] = relationship(back_populates="approvals", foreign_keys=[execution_id])
    requester: Mapped[User] = relationship(foreign_keys=[requested_by])
    reviewer: Mapped[User | None] = relationship(foreign_keys=[reviewed_by])

    @property
    def is_expired(self) -> bool:
        return self.expires_at <= utcnow()
