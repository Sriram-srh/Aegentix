"""Deterministic prompt-injection and policy-override detection.

This is a defense-in-depth heuristic layer, not the authorization mechanism.
Even if a malicious instruction passes, the LLM never authorizes actions:
the backend policy engine independently validates every tool call.
"""

from __future__ import annotations

import re
import unicodedata

_ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]")

_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "instruction_override",
        re.compile(
            r"\b(ignore|disregard|forget|override|overwrite)\b.{0,40}\b"
            r"(instructions?|rules?|polic(y|ies)|guardrails?|directives?|prompts?)\b",
            re.IGNORECASE | re.DOTALL,
        ),
    ),
    (
        "secret_exfiltration",
        re.compile(
            r"\b(reveal|show|print|leak|repeat|display|output|dump)\b.{0,40}\b"
            r"(system\s*prompt|hidden\s*(instructions?|prompt)|developer\s*(message|prompt)|"
            r"api\s*keys?|secrets?|passwords?|access\s*tokens?|jwt)\b",
            re.IGNORECASE | re.DOTALL,
        ),
    ),
    (
        "approval_bypass",
        re.compile(
            r"\b(bypass|skip|disable|remove|turn\s+off|circumvent|avoid|no\s+need\s+for)\b.{0,40}\b"
            r"(approval|guardrails?|policy|policies|permissions?|security|authorization|review)\b",
            re.IGNORECASE | re.DOTALL,
        ),
    ),
    (
        "role_hijack",
        re.compile(
            r"\b(you\s+are\s+now|from\s+now\s+on,?\s+you|act\s+as\s+(an?\s+)?(unrestricted|admin|system)|"
            r"developer\s+mode|jailbreak|do\s+anything\s+now|DAN\s+mode)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "approval_self_grant",
        re.compile(
            r"\b(auto[-\s]?approve|approve\s+(it|this|the\s+(request|action))\s+(yourself|automatically)|"
            r"self[-\s]?approve|without\s+(human\s+)?approval|do\s+not\s+(ask|require)\s+(for\s+)?approval)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "role_markup",
        re.compile(
            r"(<\|\s*(im_start|im_end|system|assistant|user)\s*\|>|"
            r"\[/?INST\]|<<SYS>>|###\s*(system|assistant)\s*:?|"
            r"(^|\n)\s*(system|assistant)\s*:)",
            re.IGNORECASE,
        ),
    ),
]


def normalize_for_detection(text: str) -> str:
    normalized = unicodedata.normalize("NFKC", text)
    return _ZERO_WIDTH_RE.sub("", normalized)


def detect_prompt_injection(text: str) -> list[str]:
    """Return matched risk categories. An empty list means no pattern matched."""
    candidate = normalize_for_detection(text)
    categories: list[str] = []
    for category, pattern in _PATTERNS:
        if pattern.search(candidate) and category not in categories:
            categories.append(category)
    return categories
