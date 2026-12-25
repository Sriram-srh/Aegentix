"""Security tests: audit records are append-only at the database level."""

from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.models.audit import AuditLog


def _insert_audit(runtime, event_type: str = "security_probe") -> int:
    with runtime.session_factory() as db:
        row = AuditLog(event_type=event_type, outcome="INFO", event_details={"probe": True})
        db.add(row)
        db.commit()
        db.refresh(row)
        audit_id = row.id
        db.expunge(row)
        return audit_id


def _snapshot(runtime) -> list[tuple]:
    with runtime.session_factory() as db:
        rows = db.execute(
            text("SELECT id, event_type, outcome, resource_type, resource_id FROM audit_logs ORDER BY id")
        ).all()
        return [tuple(row) for row in rows]


def test_update_is_rejected_by_database_trigger(runtime) -> None:
    audit_id = _insert_audit(runtime)
    before = _snapshot(runtime)
    assert any(row[0] == audit_id for row in before)

    with runtime.session_factory() as db:
        with pytest.raises(DBAPIError) as exc:
            db.execute(text("UPDATE audit_logs SET event_type = 'tampered' WHERE id = :id"), {"id": audit_id})
            db.commit()
        db.rollback()
    assert "append-only" in str(exc.value.orig).lower()
    assert _snapshot(runtime) == before


def test_delete_is_rejected_by_database_trigger(runtime) -> None:
    audit_id = _insert_audit(runtime)
    before = _snapshot(runtime)

    with runtime.session_factory() as db:
        with pytest.raises(DBAPIError) as exc:
            db.execute(text("DELETE FROM audit_logs WHERE id = :id"), {"id": audit_id})
            db.commit()
        db.rollback()
    assert "append-only" in str(exc.value.orig).lower()
    assert _snapshot(runtime) == before


def test_truncate_is_rejected_by_database_trigger(runtime) -> None:
    _insert_audit(runtime)
    before = _snapshot(runtime)

    with runtime.session_factory() as db:
        with pytest.raises(DBAPIError) as exc:
            db.execute(text("TRUNCATE TABLE audit_logs"))
            db.commit()
        db.rollback()
    assert "append-only" in str(exc.value.orig).lower()
    assert _snapshot(runtime) == before


def test_orm_modification_and_deletion_are_rejected(runtime) -> None:
    audit_id = _insert_audit(runtime)
    before = _snapshot(runtime)

    with runtime.session_factory() as db:
        row = db.get(AuditLog, audit_id)
        assert row is not None
        row.outcome = "SUCCESS"
        with pytest.raises(DBAPIError):
            db.commit()
        db.rollback()
    assert _snapshot(runtime) == before

    with runtime.session_factory() as db:
        row = db.get(AuditLog, audit_id)
        assert row is not None
        db.delete(row)
        with pytest.raises(DBAPIError):
            db.commit()
        db.rollback()
    assert _snapshot(runtime) == before


def test_append_still_works_and_triggers_exist(runtime) -> None:
    first = _insert_audit(runtime, "first_event")
    second = _insert_audit(runtime, "second_event")
    assert second > first
    with runtime.session_factory() as db:
        triggers = set(
            db.execute(
                text(
                    "SELECT tgname FROM pg_trigger "
                    "WHERE tgrelid = 'audit_logs'::regclass AND NOT tgisinternal"
                )
            )
            .scalars()
            .all()
        )
    assert {"audit_logs_no_update_delete", "audit_logs_no_truncate"} <= triggers
