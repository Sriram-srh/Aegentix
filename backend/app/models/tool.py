from __future__ import annotations

from sqlalchemy import CheckConstraint, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, enum_type
from app.models.enums import RiskLevel


class ToolRegistry(TimestampMixin, Base):
    __tablename__ = "tool_registry"
    __table_args__ = (
        CheckConstraint("length(trim(tool_name)) > 0", name="tool_name_not_blank"),
        CheckConstraint("length(trim(required_permission)) > 0", name="permission_not_blank"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    tool_name: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    required_permission: Mapped[str] = mapped_column(String(64), nullable=False)
    risk_level: Mapped[RiskLevel] = mapped_column(enum_type(RiskLevel, "risk_level"), nullable=False)
    is_enabled: Mapped[bool] = mapped_column(nullable=False, default=True)
