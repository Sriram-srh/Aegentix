from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, enum_type
from app.models.enums import Role

if TYPE_CHECKING:
    from app.models.session import AgentSession


class User(TimestampMixin, Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("length(trim(username)) >= 3", name="username_min_length"),
        CheckConstraint("length(trim(email)) >= 3", name="email_min_length"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(50), nullable=False, unique=True, index=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[Role] = mapped_column(enum_type(Role, "role"), nullable=False, default=Role.VIEWER)
    is_active: Mapped[bool] = mapped_column(nullable=False, default=True)
    token_version: Mapped[int] = mapped_column(nullable=False, default=1, server_default="1")

    sessions: Mapped[list[AgentSession]] = relationship(back_populates="user")
