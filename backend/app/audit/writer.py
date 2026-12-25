"""Append-only audit log writer. The writer never updates or deletes rows."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.audit.events import AuditEvent
from app.audit.redaction import redact_details
from app.models.audit import AuditLog
from app.models.enums import AuditOutcome


def write_audit(
    db: Session,
    event_type: AuditEvent | str,
    *,
    user_id: int | None = None,
    execution_id: int | None = None,
    outcome: AuditOutcome | str = AuditOutcome.INFO,
    resource_type: str | None = None,
    resource_id: str | None = None,
    details: dict[str, Any] | None = None,
) -> AuditLog:
    """Add an audit row to the current transaction (caller commits)."""
    event_value = event_type.value if isinstance(event_type, AuditEvent) else str(event_type)
    outcome_value = outcome.value if isinstance(outcome, AuditOutcome) else str(outcome)
    entry = AuditLog(
        user_id=user_id,
        execution_id=execution_id,
        event_type=event_value,
        outcome=outcome_value,
        resource_type=resource_type,
        resource_id=str(resource_id) if resource_id is not None else None,
        event_details=redact_details(details),
    )
    db.add(entry)
    db.flush()
    return entry
