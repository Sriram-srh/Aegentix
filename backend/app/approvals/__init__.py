"""Approval state machine and workflow helpers."""

from app.approvals.state_machine import (
    ALLOWED_TRANSITIONS,
    TERMINAL_APPROVAL_STATUSES,
    can_transition,
    transition,
)

__all__ = [
    "ALLOWED_TRANSITIONS",
    "TERMINAL_APPROVAL_STATUSES",
    "can_transition",
    "transition",
]
