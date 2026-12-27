"""Base tool contracts and shared tool data structures."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, ClassVar

from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.permissions import Permission
from app.models.enums import RiskLevel, ToolCategory


class ToolArgumentError(ValueError):
    """Raised when tool arguments fail schema validation."""

    def __init__(self, errors: list[dict[str, Any]]) -> None:
        self.errors = errors
        super().__init__("Tool arguments are invalid.")


class ToolExecutionError(Exception):
    """Raised when an authorized tool fails during execution."""

    def __init__(self, code: str, message: str) -> None:
        self.code = code
        self.message = message
        super().__init__(message)


class ToolArguments(BaseModel):
    """Strict base for tool input schemas: unknown fields and loose types are rejected."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)


@dataclass(frozen=True)
class ToolContext:
    """Trusted execution context built by the backend, never by the LLM."""

    db: Session
    settings: Settings
    user_id: int
    role: str
    execution_id: int
    approval_id: int | None = None


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    args_model: type[ToolArguments]
    permission: Permission
    risk_level: RiskLevel
    category: ToolCategory
    requires_approval: bool
    default_enabled: bool


class BaseTool(ABC):
    """Every registered tool validates its own arguments and enforces ownership."""

    name: ClassVar[str]
    description: ClassVar[str]
    args_model: ClassVar[type[ToolArguments]]
    permission: ClassVar[Permission]
    risk_level: ClassVar[RiskLevel]
    category: ClassVar[ToolCategory]
    requires_approval: ClassVar[bool] = False
    default_enabled: ClassVar[bool] = True

    @classmethod
    def spec(cls) -> ToolSpec:
        return ToolSpec(
            name=cls.name,
            description=cls.description,
            args_model=cls.args_model,
            permission=cls.permission,
            risk_level=cls.risk_level,
            category=cls.category,
            requires_approval=cls.requires_approval,
            default_enabled=cls.default_enabled,
        )

    @classmethod
    def validate_arguments(cls, raw: dict[str, Any]) -> ToolArguments:
        if not isinstance(raw, dict):
            raise ToolArgumentError(
                [{"loc": [], "msg": "Arguments must be an object.", "type": "type_error"}]
            )
        try:
            return cls.args_model.model_validate(raw)
        except ValidationError as exc:
            errors = [
                {
                    "loc": [str(part) for part in err.get("loc", [])],
                    "msg": str(err.get("msg", "Invalid value")),
                    "type": str(err.get("type", "value_error")),
                }
                for err in exc.errors()
            ]
            raise ToolArgumentError(errors) from exc

    @classmethod
    def argument_schema(cls) -> dict[str, Any]:
        return cls.args_model.model_json_schema()

    @abstractmethod
    def run(self, ctx: ToolContext, args: Any) -> dict[str, Any]:
        """Execute the tool within a backend-authorized transaction."""

    def preflight(self, ctx: ToolContext, args: Any) -> None:
        """Run deterministic, side-effect-free checks before approval creation.

        Tools with resource-level constraints (for example record ownership or
        deletion state) override this. Execution-time validation remains mandatory.
        """
        return None
