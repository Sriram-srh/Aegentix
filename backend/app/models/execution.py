from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.time import utcnow
from app.models.base import Base, UTCDateTime, enum_type
from app.models.enums import ExecutionStatus

if TYPE_CHECKING:
    from app.models.approval import ApprovalRequest
    from app.models.session import AgentSession
    from app.models.tool_execution import ToolExecution
    from app.models.user import User


class AgentExecution(Base):
    __tablename__ = "agent_executions"
    __table_args__ = (
        Index("ix_agent_executions_user_started", "user_id", "started_at"),
        Index("ix_agent_executions_session_started", "session_id", "started_at"),
        Index("ix_agent_executions_status_started", "execution_status", "started_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("agent_sessions.id"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    request: Mapped[str] = mapped_column(Text, nullable=False)
    execution_status: Mapped[ExecutionStatus] = mapped_column(
        enum_type(ExecutionStatus, "execution_status"),
        nullable=False,
        default=ExecutionStatus.RUNNING,
        index=True,
    )
    response: Mapped[str | None] = mapped_column(Text, nullable=True)
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)

    session: Mapped[AgentSession] = relationship(back_populates="executions")
    user: Mapped[User] = relationship()
    tool_executions: Mapped[list[ToolExecution]] = relationship(back_populates="execution")
    approvals: Mapped[list[ApprovalRequest]] = relationship(
        back_populates="execution", foreign_keys="ApprovalRequest.execution_id"
    )
