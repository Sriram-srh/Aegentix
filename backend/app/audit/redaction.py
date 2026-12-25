"""Secret redaction for audit event details.

Audit records must never contain passwords, tokens, cookies, API keys or
authorization headers, even if a caller accidentally includes them.
"""

from __future__ import annotations

import re
from datetime import datetime
from enum import Enum
from typing import Any

REDACTED = "[REDACTED]"

_SENSITIVE_KEY_PARTS = (
    "password",
    "passwd",
    "token",
    "secret",
    "authorization",
    "cookie",
    "api_key",
    "apikey",
    "csrf",
    "credential",
    "jwt",
    "private_key",
)

_TEXT_PATTERNS = [
    re.compile(r"(?i)\bbearer\s+[A-Za-z0-9\-._~+/]+=*"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b"),
]


def is_sensitive_key(key: str) -> bool:
    lowered = key.lower()
    return any(part in lowered for part in _SENSITIVE_KEY_PARTS)


def redact_text(value: str) -> str:
    result = value
    for pattern in _TEXT_PATTERNS:
        result = pattern.sub(REDACTED, result)
    return result


def redact_value(value: Any, *, _depth: int = 0) -> Any:
    """Recursively redact secrets and normalize values to JSON-safe types."""
    if _depth > 8:
        return "[TRUNCATED]"
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, str):
        return redact_text(value)
    if isinstance(value, dict):
        result: dict[str, Any] = {}
        for raw_key, raw_val in value.items():
            key = str(raw_key)
            if is_sensitive_key(key):
                result[key] = REDACTED
            else:
                result[key] = redact_value(raw_val, _depth=_depth + 1)
        return result
    if isinstance(value, (list, tuple, set)):
        return [redact_value(item, _depth=_depth + 1) for item in value]
    return redact_text(str(value))


def escape_like_pattern(value: str) -> str:
    """Escape LIKE wildcards for literal substring filters."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def redact_details(details: dict[str, Any] | None) -> dict[str, Any] | None:
    if details is None:
        return None
    redacted = redact_value(details)
    return redacted if isinstance(redacted, dict) else {"value": redacted}
