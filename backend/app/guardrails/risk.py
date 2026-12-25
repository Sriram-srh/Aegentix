"""Deterministic risk classification for registered tools."""

from __future__ import annotations

from app.models.enums import RiskLevel
from app.tools.base import ToolSpec

_RISK_ORDER: dict[RiskLevel, int] = {
    RiskLevel.LOW: 1,
    RiskLevel.MEDIUM: 2,
    RiskLevel.HIGH: 3,
    RiskLevel.CRITICAL: 4,
}


def risk_rank(level: RiskLevel | str) -> int:
    if isinstance(level, RiskLevel):
        return _RISK_ORDER[level]
    try:
        return _RISK_ORDER[RiskLevel(str(level).upper())]
    except ValueError:
        return _RISK_ORDER[RiskLevel.CRITICAL]


def max_risk(*levels: RiskLevel | str) -> RiskLevel:
    """Return the highest risk level; unknown values fail closed to CRITICAL."""
    highest = RiskLevel.LOW
    for level in levels:
        if risk_rank(level) > risk_rank(highest):
            try:
                highest = RiskLevel(str(level).upper())
            except ValueError:
                highest = RiskLevel.CRITICAL
    return highest


def classify_tool_risk(spec: ToolSpec) -> RiskLevel:
    """Deterministic risk class derived only from the code-defined tool spec."""
    return max_risk(spec.risk_level)
