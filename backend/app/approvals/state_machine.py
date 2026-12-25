"""Approval state machine (pure transition rules)."""

from __future__ import annotations

from app.models.enums import ApprovalStatus

ALLOWED_TRANSITIONS: dict[ApprovalStatus, frozenset[ApprovalStatus]] = {
    ApprovalStatus.PENDING: frozenset(
        {ApprovalStatus.APPROVED, ApprovalStatus.REJECTED, ApprovalStatus.EXPIRED}
    ),
    ApprovalStatus.APPROVED: frozenset(
        {ApprovalStatus.EXECUTED, ApprovalStatus.FAILED, ApprovalStatus.EXPIRED}
    ),
    ApprovalStatus.REJECTED: frozenset(),
    ApprovalStatus.EXPIRED: frozenset(),
    ApprovalStatus.EXECUTED: frozenset(),
    ApprovalStatus.FAILED: frozenset(),
}

TERMINAL_APPROVAL_STATUSES: frozenset[ApprovalStatus] = frozenset(
    {
        ApprovalStatus.REJECTED,
        ApprovalStatus.EXPIRED,
        ApprovalStatus.EXECUTED,
        ApprovalStatus.FAILED,
    }
)


def can_transition(current: ApprovalStatus, target: ApprovalStatus) -> bool:
    return target in ALLOWED_TRANSITIONS.get(current, frozenset())


def transition(approval: object, target: ApprovalStatus) -> None:
    """Apply a state transition or raise ValueError for forbidden transitions."""
    from app.models.approval import ApprovalRequest

    if not isinstance(approval, ApprovalRequest):  # pragma: no cover - defensive
        raise TypeError("Expected ApprovalRequest")
    if not can_transition(approval.status, target):
        raise ValueError(f"Illegal approval transition: {approval.status.value} -> {target.value}")
    approval.status = target
