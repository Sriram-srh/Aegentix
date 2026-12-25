from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin

if TYPE_CHECKING:
    from app.models.execution import AgentExecution
    from app.models.user import User


class AgentSession(TimestampMixin, Base):
    __tablename__ = "agent_sessions"
    __table_args__ = (Index("ix_agent_sessions_user_updated", "user_id", "updated_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    session_name: Mapped[str] = mapped_column(String(120), nullable=False, default="New session")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="ACTIVE")

    user: Mapped[User] = relationship(back_populates="sessions")
    executions: Mapped[list[AgentExecution]] = relationship(back_populates="session")
