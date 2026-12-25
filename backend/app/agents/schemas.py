"""Validated structured output contracts for the LLM reasoning layer."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class AgentDecision(BaseModel):
    """The only output shape accepted from the LLM.

    A decision either proposes one registered tool call or returns a final
    natural-language answer. It carries no authority: the policy engine
    independently validates every proposed tool call.
    """

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    type: Literal["tool_call", "final"]
    tool_name: str | None = Field(default=None, max_length=64)
    arguments: dict[str, Any] | None = None
    reason: str | None = Field(default=None, max_length=500)
    response: str | None = Field(default=None, max_length=20000)

    @model_validator(mode="after")
    def validate_shape(self) -> AgentDecision:
        if self.type == "tool_call":
            if not self.tool_name:
                raise ValueError("tool_name is required when type is tool_call.")
            if self.arguments is None:
                raise ValueError("arguments is required when type is tool_call.")
            if self.response is not None:
                raise ValueError("response must be omitted when type is tool_call.")
        else:
            if not self.response or not self.response.strip():
                raise ValueError("response is required when type is final.")
            if self.tool_name is not None or self.arguments is not None:
                raise ValueError("tool_name and arguments must be omitted when type is final.")
        return self


class ProposedToolCall(BaseModel):
    """Normalized representation stored in graph state."""

    model_config = ConfigDict(extra="forbid")

    tool_name: str
    arguments: dict[str, Any]
    reason: str | None = None
