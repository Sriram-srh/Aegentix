from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import JSON, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.time import utcnow
from app.models.base import Base, UTCDateTime, enum_type
from app.models.enums import RiskLevel, ToolExecutionStatus

if TYPE_CHECKING:
    from app.models.approval import ApprovalRequest
    from app.models.execution import AgentExecution


class ToolExecution(Base):
    __tablename__ = "tool_executions"
    __table_args__ = (
        Index("ix_tool_executions_execution_started", "execution_id", "started_at"),
        Index("ix_tool_executions_tool_status", "tool_name", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    execution_id: Mapped[int] = mapped_column(ForeignKey("agent_executions.id"), nullable=False, index=True)
    approval_id: Mapped[int | None] = mapped_column(
        ForeignKey("approval_requests.id"), nullable=True, index=True
    )
    tool_name: Mapped[str] = mapped_column(String(64), nullable=False)
    arguments: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    result: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    status: Mapped[ToolExecutionStatus] = mapped_column(
        enum_type(ToolExecutionStatus, "tool_execution_status"),
        nullable=False,
        default=ToolExecutionStatus.EXECUTING,
    )
    risk_level: Mapped[RiskLevel] = mapped_column(enum_type(RiskLevel, "risk_level"), nullable=False)
    requires_approval: Mapped[bool] = mapped_column(nullable=False, default=False)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True, unique=True)
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error_message: Mapped[str | None] = mapped_column(String(512), nullable=True)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)

    execution: Mapped[AgentExecution] = relationship(back_populates="tool_executions")
    approval: Mapped[ApprovalRequest | None] = relationship()
