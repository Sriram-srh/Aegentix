"""Output validation and secret redaction for agent final responses."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.audit.redaction import redact_text

MAX_FINAL_RESPONSE_CHARS = 8000


@dataclass
class OutputCheckResult:
    allowed: bool
    text: str = ""
    code: str | None = None
    message: str | None = None


def validate_final_response(raw: Any, *, max_chars: int = MAX_FINAL_RESPONSE_CHARS) -> OutputCheckResult:
    """Validate an LLM final answer; fail closed on missing or oversized output."""
    if not isinstance(raw, str):
        return OutputCheckResult(
            allowed=False,
            code="INVALID_AGENT_OUTPUT",
            message="The agent returned an invalid response.",
        )
    text = raw.strip()
    if not text:
        return OutputCheckResult(
            allowed=False,
            code="INVALID_AGENT_OUTPUT",
            message="The agent returned an empty response.",
        )
    if len(text) > max_chars:
        return OutputCheckResult(
            allowed=False,
            code="AGENT_OUTPUT_TOO_LONG",
            message="The agent response exceeded the allowed size and was discarded.",
        )
    if "\x00" in text:
        return OutputCheckResult(
            allowed=False,
            code="INVALID_AGENT_OUTPUT",
            message="The agent returned an invalid response.",
        )
    # Never echo credential-shaped data back to the user, even if the model emits it.
    return OutputCheckResult(allowed=True, text=redact_text(text))


def validate_tool_result_for_display(tool_name: str, result: dict[str, Any]) -> dict[str, Any]:
    """Validate structured results before they are accepted as a successful tool result."""
    if not isinstance(result, dict):
        raise ValueError("Tool result must be a structured object.")
    return result
