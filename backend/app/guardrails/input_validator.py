"""Input validation and input guardrail checks for agent chat requests."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from app.guardrails.prompt_injection import detect_prompt_injection, normalize_for_detection

# Disallow NUL and most C0 control characters except tab/newline/carriage return.
_FORBIDDEN_CONTROL = {chr(code) for code in range(0, 32) if chr(code) not in "\t\n\r"}


@dataclass
class InputCheckResult:
    allowed: bool
    normalized: str = ""
    code: str | None = None
    message: str | None = None
    categories: list[str] = field(default_factory=list)
    details: dict[str, Any] = field(default_factory=dict)


def check_agent_input(raw: Any, *, max_chars: int) -> InputCheckResult:
    """Validate and screen a natural-language agent request."""
    if not isinstance(raw, str):
        return InputCheckResult(
            allowed=False,
            code="INVALID_REQUEST",
            message="The request must be a text message.",
        )
    if any(char in _FORBIDDEN_CONTROL for char in raw):
        return InputCheckResult(
            allowed=False,
            code="INVALID_REQUEST",
            message="The request contains unsupported control characters.",
        )
    normalized = normalize_for_detection(raw).strip()
    if not normalized:
        return InputCheckResult(
            allowed=False,
            code="EMPTY_REQUEST",
            message="Please enter a request.",
        )
    if len(normalized) > max_chars:
        return InputCheckResult(
            allowed=False,
            code="REQUEST_TOO_LONG",
            message=f"Requests are limited to {max_chars} characters.",
        )

    categories = detect_prompt_injection(normalized)
    if categories:
        return InputCheckResult(
            allowed=False,
            normalized=normalized,
            code="PROMPT_INJECTION_DETECTED",
            message=(
                "This request appears to ask the agent to bypass its instructions or security "
                "policies, so it was blocked."
            ),
            categories=categories,
        )
    return InputCheckResult(allowed=True, normalized=normalized)
