"""Integration tests for the opt-in mock/demo data seeder."""

from __future__ import annotations

import io
import json
import sys

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.audit.events import AuditEvent
from app.core.config import Settings
from app.core.runtime import Runtime
from app.core.security import hash_password, verify_password
from app.core.time import utcnow
from app.db.seed_demo import (
    DEMO_KNOWLEDGE_ARTICLES,
    DEMO_RECORDS,
    DEMO_USERS,
    seed_demo,
)
from app.models.audit import AuditLog
from app.models.enums import Role
from app.models.knowledge import KnowledgeArticle
from app.models.record import Record
from app.models.user import User
from tests.helpers import API, DEFAULT_PASSWORD, login_cookie


def _count(runtime: Runtime, model: type[object]) -> int:
    with runtime.session_factory() as db:
        return int(db.execute(select(func.count()).select_from(model)).scalar_one())


def test_seed_demo_creates_linked_mock_data(
    runtime: Runtime,
    reset_state: None,
    client: TestClient,
) -> None:
    baseline_knowledge = _count(runtime, KnowledgeArticle)

    result = seed_demo(runtime.session_factory, password=DEFAULT_PASSWORD)

    assert result.users_created == len(DEMO_USERS) == 3
    assert result.users_skipped == 0
    assert result.records_created == len(DEMO_RECORDS) == 10
    assert result.records_skipped == 0
    assert result.knowledge_created == len(DEMO_KNOWLEDGE_ARTICLES) == 5
    assert result.knowledge_skipped == 0

    with runtime.session_factory() as db:
        usernames = [item["username"] for item in DEMO_USERS]
        users = {
            user.username: user
            for user in db.execute(select(User).where(User.username.in_(usernames)))
            .scalars()
            .all()
        }
        assert set(users) == set(usernames)
        for item in DEMO_USERS:
            user = users[item["username"]]
            assert user.email == item["email"]
            assert user.role == Role(item["role"])
            assert user.is_active is True
            assert user.password_hash != DEFAULT_PASSWORD
            assert DEFAULT_PASSWORD not in user.password_hash
            assert verify_password(DEFAULT_PASSWORD, user.password_hash)

        expected_titles: dict[str, set[str]] = {}
        for item in DEMO_RECORDS:
            expected_titles.setdefault(item["owner"], set()).add(item["title"])
        for username, titles in expected_titles.items():
            rows = (
                db.execute(select(Record).where(Record.owner_id == users[username].id))
                .scalars()
                .all()
            )
            assert {row.title for row in rows} == titles
            assert all(row.deleted_at is None for row in rows)

        assert _count(runtime, KnowledgeArticle) == (
            baseline_knowledge + len(DEMO_KNOWLEDGE_ARTICLES)
        )
        knowledge_titles = set(db.execute(select(KnowledgeArticle.title)).scalars().all())
        assert {item["title"] for item in DEMO_KNOWLEDGE_ARTICLES} <= knowledge_titles

        audit_rows = db.execute(select(AuditLog)).scalars().all()
        seeded_audit = [
            row
            for row in audit_rows
            if row.event_type == AuditEvent.USER_REGISTERED.value
            and (row.event_details or {}).get("provisioned_by") == "demo_seed"
        ]
        assert len(seeded_audit) == len(DEMO_USERS)
        assert all(row.outcome == "SUCCESS" and row.resource_type == "user" for row in seeded_audit)
        for row in audit_rows:
            assert DEFAULT_PASSWORD not in json.dumps(row.event_details or {})

    for item in DEMO_USERS:
        session = login_cookie(client, item["username"], password=DEFAULT_PASSWORD)
        assert session.user["role"] == item["role"]

    operator_login = login_cookie(client, "demo_operator", password=DEFAULT_PASSWORD)
    summary = client.get(f"{API}/dashboard/summary")
    assert summary.status_code == 200, summary.text
    body = summary.json()
    assert body["role"] == operator_login.user["role"] == "OPERATOR"
    assert body["my_records_count"] == sum(
        1 for item in DEMO_RECORDS if item["owner"] == "demo_operator"
    )
    assert body["knowledge_articles_count"] == (
        baseline_knowledge + len(DEMO_KNOWLEDGE_ARTICLES)
    )


def test_seed_demo_is_idempotent_and_preserves_existing_state(
    runtime: Runtime,
    reset_state: None,
) -> None:
    baseline_knowledge = _count(runtime, KnowledgeArticle)
    baseline_records = _count(runtime, Record)

    first = seed_demo(runtime.session_factory, password=DEFAULT_PASSWORD)
    assert first.users_created == len(DEMO_USERS)
    assert first.records_created == len(DEMO_RECORDS)
    assert first.knowledge_created == len(DEMO_KNOWLEDGE_ARTICLES)

    changed_password = "Changed-Demo-Password-2026!"
    deleted_title = next(
        item["title"] for item in DEMO_RECORDS if item["owner"] == "demo_viewer"
    )
    with runtime.session_factory() as db:
        operator = db.execute(
            select(User).where(User.username == "demo_operator")
        ).scalar_one()
        operator.role = Role.VIEWER
        operator.password_hash = hash_password(changed_password)
        viewer_record = db.execute(
            select(Record)
            .join(User, Record.owner_id == User.id)
            .where(User.username == "demo_viewer", Record.title == deleted_title)
        ).scalar_one()
        viewer_record.deleted_at = utcnow()
        db.commit()

    second = seed_demo(runtime.session_factory, password=DEFAULT_PASSWORD)

    assert second.users_created == 0
    assert second.users_skipped == len(DEMO_USERS)
    assert second.records_created == 0
    assert second.records_skipped == len(DEMO_RECORDS)
    assert second.knowledge_created == 0
    assert second.knowledge_skipped == len(DEMO_KNOWLEDGE_ARTICLES)

    with runtime.session_factory() as db:
        operator = db.execute(
            select(User).where(User.username == "demo_operator")
        ).scalar_one()
        assert operator.role == Role.VIEWER
        assert verify_password(changed_password, operator.password_hash)
        assert not verify_password(DEFAULT_PASSWORD, operator.password_hash)

        assert db.execute(select(func.count()).select_from(Record)).scalar_one() == (
            baseline_records + len(DEMO_RECORDS)
        )
        viewer_record = db.execute(
            select(Record)
            .join(User, Record.owner_id == User.id)
            .where(User.username == "demo_viewer", Record.title == deleted_title)
        ).scalar_one()
        assert viewer_record.deleted_at is not None

        assert db.execute(select(func.count()).select_from(KnowledgeArticle)).scalar_one() == (
            baseline_knowledge + len(DEMO_KNOWLEDGE_ARTICLES)
        )
        seeded_audit = [
            row
            for row in db.execute(select(AuditLog)).scalars().all()
            if (row.event_details or {}).get("provisioned_by") == "demo_seed"
        ]
        assert len(seeded_audit) == len(DEMO_USERS)


def test_seed_demo_rejects_invalid_password_before_writing(
    runtime: Runtime,
    reset_state: None,
) -> None:
    baseline_records = _count(runtime, Record)
    baseline_knowledge = _count(runtime, KnowledgeArticle)
    baseline_audit = _count(runtime, AuditLog)

    bad_passwords = [
        "",
        "short",
        f" {DEFAULT_PASSWORD}",
        f"{DEFAULT_PASSWORD} ",
        "x" * 129,
    ]
    for bad_password in bad_passwords:
        with pytest.raises(ValueError, match="12-128"):
            seed_demo(runtime.session_factory, password=bad_password)

    assert _count(runtime, User) == 0
    assert _count(runtime, Record) == baseline_records
    assert _count(runtime, KnowledgeArticle) == baseline_knowledge
    assert _count(runtime, AuditLog) == baseline_audit


def test_cli_seed_demo_with_password_stdin_never_prints_password(
    runtime: Runtime,
    reset_state: None,
    test_settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    import app.cli as cli

    monkeypatch.setattr(cli, "get_settings", lambda: test_settings)
    monkeypatch.setattr(sys, "stdin", io.StringIO(DEFAULT_PASSWORD + "\n"))

    exit_code = cli.main(["seed-demo", "--password-stdin"])

    assert exit_code == 0
    output = capsys.readouterr()
    assert "3 user(s), 10 record(s), 5 knowledge article(s) created" in output.out
    assert "demo_admin (ADMIN)" in output.out
    assert "demo_operator (OPERATOR)" in output.out
    assert "demo_viewer (VIEWER)" in output.out
    assert DEFAULT_PASSWORD not in output.out
    assert DEFAULT_PASSWORD not in output.err
    with runtime.session_factory() as db:
        seeded_usernames = set(db.execute(select(User.username)).scalars().all())
    assert seeded_usernames == {item["username"] for item in DEMO_USERS}


def test_cli_seed_demo_refuses_production(
    runtime: Runtime,
    reset_state: None,
    test_settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    import app.cli as cli

    production_settings = test_settings.model_copy(update={"environment": "production"})
    monkeypatch.setattr(cli, "get_settings", lambda: production_settings)

    assert cli.main(["seed-demo"]) == 1

    captured = capsys.readouterr()
    assert "Refusing to seed demo accounts" in captured.err
    assert _count(runtime, User) == 0
    assert _count(runtime, Record) == 0
