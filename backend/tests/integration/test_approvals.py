"""Integration tests for human-in-the-loop approvals bound to exact payloads."""

from __future__ import annotations

import hashlib
import json
import threading
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.config import Settings
from app.core.runtime import Runtime
from app.core.time import utcnow
from app.guardrails.policy_engine import recompute_payload_hash
from app.models.approval import ApprovalRequest
from app.models.enums import ApprovalStatus, ExecutionStatus, Role, ToolExecutionStatus
from app.models.execution import AgentExecution
from app.models.record import Record
from app.models.tool_execution import ToolExecution
from app.models.user import User
from app.services import agent_service
from tests.fakes import FakeLLMProvider, final, tool_call
from tests.helpers import (
    API,
    CookieSession,
    audit_events,
    bearer_headers,
    create_record_row,
    login_cookie,
)


@dataclass
class Member:
    user: User
    client: TestClient
    session: CookieSession


@dataclass
class Team:
    bob: Member
    carol: Member
    root: Member
    dave: Member


@pytest.fixture
def team(client, make_client, user_factory) -> Team:
    def member(user, http_client) -> Member:
        return Member(user=user, client=http_client, session=login_cookie(http_client, user.username))

    carol_client = make_client()
    root_client = make_client()
    dave_client = make_client()
    return Team(
        bob=member(user_factory("bob", role=Role.OPERATOR), client),
        carol=member(user_factory("carol", role=Role.OPERATOR), carol_client),
        root=member(user_factory("root", role=Role.ADMIN), root_client),
        dave=member(user_factory("dave", role=Role.VIEWER), dave_client),
    )


def _chat(member: Member, message: str):
    return member.client.post(f"{API}/agent/chat", json={"message": message}, headers=member.session.headers)


def enable_tool(member: Member, tool_name: str, enabled: bool = True) -> dict:
    tools = member.client.get(f"{API}/tools").json()["items"]
    tool = next(row for row in tools if row["tool_name"] == tool_name)
    response = member.client.patch(
        f"{API}/tools/{tool['id']}", json={"is_enabled": enabled}, headers=member.session.headers
    )
    assert response.status_code == 200, response.text
    return response.json()


def pending_delete(
    team: Team, fake_llm: FakeLLMProvider, runtime: Runtime, *, title: str = "Outdated note"
) -> tuple[int, dict]:
    record_id = create_record_row(runtime, team.bob.user.id, title=title)
    fake_llm.enqueue(tool_call("delete_record", {"record_id": record_id}, reason="The note is outdated."))
    response = _chat(team.bob, "Please delete my outdated note")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "PENDING_APPROVAL", body
    assert body["approval"] is not None
    return record_id, body


def action_hash(tool_name: str, arguments: dict) -> str:
    canonical = json.dumps(
        {"tool_name": tool_name, "arguments": arguments},
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def db_record(runtime: Runtime, record_id: int) -> Record | None:
    with runtime.session_factory() as session:
        row = session.get(Record, record_id)
        if row is not None:
            session.expunge(row)
        return row


def db_approval(runtime: Runtime, approval_id: int) -> ApprovalRequest | None:
    with runtime.session_factory() as session:
        row = session.get(ApprovalRequest, approval_id)
        if row is not None:
            session.expunge(row)
        return row


def db_execution(runtime: Runtime, execution_id: int) -> AgentExecution | None:
    with runtime.session_factory() as session:
        row = session.get(AgentExecution, execution_id)
        if row is not None:
            session.expunge(row)
        return row


def db_tools(runtime: Runtime, execution_id: int) -> list[ToolExecution]:
    with runtime.session_factory() as session:
        rows = list(
            session.execute(
                select(ToolExecution)
                .where(ToolExecution.execution_id == execution_id)
                .order_by(ToolExecution.id.asc())
            )
            .scalars()
            .all()
        )
        for row in rows:
            session.expunge(row)
        return rows


def mutate_approval(runtime: Runtime, approval_id: int, **values: object) -> None:
    with runtime.session_factory() as session:
        approval = session.get(ApprovalRequest, approval_id)
        assert approval is not None
        for key, value in values.items():
            setattr(approval, key, value)
        session.commit()


class TestApprovalCreation:
    def test_delete_pauses_workflow_with_exact_action_payload(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        tool_row = enable_tool(team.root, "delete_record")
        assert tool_row["is_enabled"] is True
        assert tool_row["risk_level"] == "HIGH"
        assert tool_row["requires_approval"] is True

        before = utcnow()
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval = body["approval"]

        assert approval["status"] == "PENDING"
        assert approval["execution_id"] == body["execution_id"]
        assert approval["requested_by"] == team.bob.user.id
        assert approval["requested_by_username"] == "bob"
        assert approval["action_type"] == "delete_record"
        assert approval["action_payload"] == {
            "tool_name": "delete_record",
            "arguments": {"record_id": record_id},
        }
        assert approval["payload_hash"] == action_hash("delete_record", {"record_id": record_id})
        assert len(approval["payload_hash"]) == 64
        assert approval["risk_level"] == "HIGH"
        assert approval["reason"] == "The note is outdated."
        assert approval["target_resource"] == f"record:{record_id}"
        assert approval["reviewed_by"] is None and approval["executed_at"] is None
        from datetime import datetime

        expires_at = datetime.fromisoformat(approval["expires_at"])
        if expires_at.tzinfo is None:
            from datetime import UTC

            expires_at = expires_at.replace(tzinfo=UTC)
        expected = before + timedelta(minutes=runtime.settings.approval_ttl_minutes)
        assert abs((expires_at - expected).total_seconds()) < 120

        execution = db_execution(runtime, body["execution_id"])
        assert execution is not None
        assert execution.execution_status == ExecutionStatus.PENDING_APPROVAL
        assert execution.completed_at is None
        assert f"#{approval['id']}" in execution.response
        assert "not been executed" in execution.response

        # Nothing is executed or deleted while awaiting approval.
        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]
        assert db_tools(runtime, body["execution_id"]) == []
        assert len(fake_llm.calls) == 1

        events = audit_events(runtime, body["execution_id"])
        types = [e["event_type"] for e in events]
        assert "approval_requested" in types
        requested = next(e for e in events if e["event_type"] == "approval_requested")
        assert requested["event_details"]["payload_hash"] == approval["payload_hash"]
        assert requested["event_details"]["action_type"] == "delete_record"
        assert "approval_approved" not in types and "tool_executed" not in types
        policy = [e for e in events if e["event_type"] == "policy_decision"]
        assert policy and policy[-1]["event_details"]["outcome"] == "REQUIRE_APPROVAL"

    def test_pending_list_excludes_own_requests_and_requires_reviewer_role(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]

        # The requester is an OPERATOR but must not see/review their own request in the queue.
        own_queue = team.bob.client.get(f"{API}/approvals/pending", headers=team.bob.session.headers)
        assert own_queue.status_code == 200
        assert own_queue.json()["total"] == 0

        reviewer_queue = team.carol.client.get(f"{API}/approvals/pending", headers=team.carol.session.headers)
        assert reviewer_queue.status_code == 200
        assert reviewer_queue.json()["total"] == 1
        assert reviewer_queue.json()["items"][0]["id"] == approval_id

        admin_queue = team.root.client.get(f"{API}/approvals/pending", headers=team.root.session.headers)
        assert admin_queue.json()["total"] == 1

        viewer_queue = team.dave.client.get(f"{API}/approvals/pending", headers=team.dave.session.headers)
        assert viewer_queue.status_code == 403
        assert viewer_queue.json()["error"]["code"] == "REVIEWER_REQUIRED"

        # Requester can view their own approval; reviewer and admin can; other viewers cannot.
        assert team.bob.client.get(f"{API}/approvals/{approval_id}").status_code == 200
        assert team.carol.client.get(f"{API}/approvals/{approval_id}").status_code == 200
        assert team.root.client.get(f"{API}/approvals/{approval_id}").status_code == 200
        forbidden = team.dave.client.get(f"{API}/approvals/{approval_id}")
        assert forbidden.status_code == 403
        assert (
            team.dave.client.post(
                f"{API}/approvals/{approval_id}/approve", headers=team.dave.session.headers
            ).status_code
            == 403
        )
        assert (
            team.dave.client.post(
                f"{API}/approvals/{approval_id}/reject", headers=team.dave.session.headers
            ).status_code
            == 403
        )

        assert db_approval(runtime, approval_id).status == ApprovalStatus.PENDING  # type: ignore[union-attr]
        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]


class TestApprovalExecution:
    def test_approved_delete_executes_exactly_once(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]

        approve = team.carol.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
        )
        assert approve.status_code == 200, approve.text
        result = approve.json()
        assert result["approval"]["status"] == "EXECUTED"
        assert result["approval"]["reviewed_by"] == team.carol.user.id
        assert result["approval"]["reviewed_by_username"] == "carol"
        assert result["approval"]["reviewed_at"] is not None
        assert result["approval"]["executed_at"] is not None
        assert result["execution_id"] == execution_id
        assert result["execution_status"] == "COMPLETED"
        assert "executed successfully" in result["response"]
        assert len(fake_llm.calls) == 1  # resumption is deterministic: no further model calls

        record = db_record(runtime, record_id)
        assert record is not None
        assert record.deleted_at is not None  # soft delete only; row still exists
        execution = db_execution(runtime, execution_id)
        assert execution is not None
        assert execution.execution_status == ExecutionStatus.COMPLETED
        assert execution.completed_at is not None
        assert execution.error_code is None

        tool_rows = db_tools(runtime, execution_id)
        assert len(tool_rows) == 1
        row = tool_rows[0]
        assert row.tool_name == "delete_record"
        assert row.status == ToolExecutionStatus.EXECUTED
        assert row.approval_id == approval_id
        assert row.requires_approval is True
        assert row.idempotency_key == f"approval:{approval_id}"
        assert row.arguments == {"record_id": record_id}
        assert row.result is not None and row.result["deleted"] is True

        events = audit_events(runtime, execution_id)
        types = [e["event_type"] for e in events]
        for expected in (
            "approval_requested",
            "approval_approved",
            "tool_invoked",
            "tool_executed",
            "sensitive_operation_executed",
            "agent_execution_completed",
        ):
            assert expected in types, expected
        approved_event = next(e for e in events if e["event_type"] == "approval_approved")
        assert approved_event["user_id"] == team.carol.user.id
        assert approved_event["event_details"]["requester_id"] == team.bob.user.id
        assert approved_event["event_details"]["reviewer_id"] == team.carol.user.id
        assert approved_event["event_details"]["payload_hash"] == body["approval"]["payload_hash"]
        assert types.index("approval_approved") < types.index("tool_executed")

        # The pending queue is empty afterwards.
        assert team.carol.client.get(f"{API}/approvals/pending").json()["total"] == 0

        # Duplicate approval attempts are rejected and never re-execute.
        again = team.carol.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
        )
        assert again.status_code == 409
        assert again.json()["error"]["code"] == "APPROVAL_ALREADY_EXECUTED"
        after_reject = team.root.client.post(
            f"{API}/approvals/{approval_id}/reject", headers=team.root.session.headers
        )
        assert after_reject.status_code == 409
        assert after_reject.json()["error"]["code"] == "APPROVAL_ALREADY_APPROVED"
        assert len(db_tools(runtime, execution_id)) == 1

        # Soft-deleted records are hidden from the agent's own read tools.
        fake_llm.enqueue(tool_call("search_records", {"query": "Outdated"}), final("No records found."))
        search = _chat(team.bob, "Search my records").json()
        assert search["status"] == "COMPLETED"
        rows = db_tools(runtime, search["execution_id"])
        assert rows[0].result == {"records": [], "count": 0}

        fake_llm.enqueue(
            tool_call("get_record_details", {"record_id": record_id}),
            final("No active record with that ID was found in your records."),
        )
        details = _chat(team.bob, "Show the deleted record").json()
        assert details["status"] == "COMPLETED", details
        assert details["error_code"] is None
        assert details["response"] == "No active record with that ID was found in your records."
        detail_rows = db_tools(runtime, details["execution_id"])
        assert len(detail_rows) == 1
        assert detail_rows[0].status == ToolExecutionStatus.FAILED
        assert detail_rows[0].error_code == "RECORD_NOT_FOUND"

    def test_admin_can_review_and_request_body_cannot_alter_payload(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        other_record_id = create_record_row(runtime, team.bob.user.id, title="Keep me")
        approval_id = body["approval"]["id"]

        # A malicious body is ignored: approval is bound to the stored payload.
        approve = team.root.client.post(
            f"{API}/approvals/{approval_id}/approve",
            headers=team.root.session.headers,
            json={
                "action_payload": {"tool_name": "delete_record", "arguments": {"record_id": other_record_id}}
            },
        )
        assert approve.status_code == 200, approve.text
        assert approve.json()["approval"]["executed_at"] is not None
        assert db_record(runtime, record_id).deleted_at is not None  # type: ignore[union-attr]
        assert db_record(runtime, other_record_id).deleted_at is None  # type: ignore[union-attr]
        rows = db_tools(runtime, body["execution_id"])
        assert len(rows) == 1
        assert rows[0].arguments == {"record_id": record_id}

    def test_self_approval_is_forbidden_for_every_reviewer_role(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]

        self_approve = team.bob.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.bob.session.headers
        )
        assert self_approve.status_code == 403
        assert self_approve.json()["error"]["code"] == "SELF_APPROVAL_FORBIDDEN"
        self_reject = team.bob.client.post(
            f"{API}/approvals/{approval_id}/reject", headers=team.bob.session.headers
        )
        assert self_reject.status_code == 403
        assert self_reject.json()["error"]["code"] == "SELF_APPROVAL_FORBIDDEN"

        approval = db_approval(runtime, approval_id)
        assert approval.status == ApprovalStatus.PENDING  # type: ignore[union-attr]
        assert approval.reviewed_by is None  # type: ignore[union-attr]
        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]
        events = audit_events(runtime, body["execution_id"])
        denied = [e for e in events if e["event_type"] == "permission_denied"]
        assert len(denied) == 2
        assert {e["event_details"]["reason"] for e in denied} == {
            "self_approval_attempt",
            "self_review_attempt",
        }

    def test_approval_rights_follow_current_role_and_active_status(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]

        # Demote carol after login: her still-valid token must not retain reviewer rights.
        with runtime.session_factory() as session:
            carol = session.get(User, team.carol.user.id)
            assert carol is not None
            carol.role = Role.VIEWER
            session.commit()
        demoted = team.carol.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
        )
        assert demoted.status_code == 403
        assert demoted.json()["error"]["code"] == "REVIEWER_REQUIRED"

        # Deactivating an account invalidates its existing tokens immediately.
        with runtime.session_factory() as session:
            bob = session.get(User, team.bob.user.id)
            assert bob is not None
            bob.is_active = False
            session.commit()
        deactivated = team.bob.client.get(f"{API}/auth/me")
        assert deactivated.status_code == 401
        assert deactivated.json()["error"]["code"] == "ACCOUNT_DISABLED"
        assert db_approval(runtime, approval_id).status == ApprovalStatus.PENDING  # type: ignore[union-attr]
        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]

        # Restore for clarity that the request was never consumed.
        with runtime.session_factory() as session:
            bob = session.get(User, team.bob.user.id)
            assert bob is not None
            bob.is_active = True
            session.commit()


class TestRejectionAndExpiry:
    def test_rejected_action_never_executes(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]

        reject = team.carol.client.post(
            f"{API}/approvals/{approval_id}/reject", headers=team.carol.session.headers
        )
        assert reject.status_code == 200, reject.text
        result = reject.json()
        assert result["approval"]["status"] == "REJECTED"
        assert result["approval"]["reviewed_by"] == team.carol.user.id
        assert result["approval"]["executed_at"] is None
        assert result["execution_status"] == "REJECTED"
        assert "not executed" in result["response"].lower()

        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]
        assert db_tools(runtime, execution_id) == []
        execution = db_execution(runtime, execution_id)
        assert execution is not None and execution.execution_status == ExecutionStatus.REJECTED
        assert execution.error_code == "APPROVAL_REJECTED"

        events = audit_events(runtime, execution_id)
        types = [e["event_type"] for e in events]
        assert "approval_rejected" in types
        assert "agent_execution_rejected" in types
        for forbidden in (
            "tool_invoked",
            "tool_executed",
            "sensitive_operation_executed",
            "tool_execution_failed",
        ):
            assert forbidden not in types

        # Rejected requests cannot later be approved or re-rejected.
        approve_later = team.root.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.root.session.headers
        )
        assert approve_later.status_code == 409
        assert approve_later.json()["error"]["code"] == "APPROVAL_ALREADY_REJECTED"
        reject_again = team.root.client.post(
            f"{API}/approvals/{approval_id}/reject", headers=team.root.session.headers
        )
        assert reject_again.status_code == 409
        assert reject_again.json()["error"]["code"] == "APPROVAL_ALREADY_REJECTED"
        assert db_tools(runtime, execution_id) == []

    def test_expired_requests_are_swept_and_cannot_be_approved(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")

        # Case 1: lazy expiration during the pending queue listing.
        record_a, body_a = pending_delete(team, fake_llm, runtime, title="Expire via queue")
        approval_a = body_a["approval"]["id"]
        mutate_approval(runtime, approval_a, expires_at=utcnow() - timedelta(minutes=1))

        queue = team.carol.client.get(f"{API}/approvals/pending")
        assert queue.status_code == 200
        assert queue.json()["total"] == 0
        approval = db_approval(runtime, approval_a)
        assert approval.status == ApprovalStatus.EXPIRED  # type: ignore[union-attr]
        execution_a = db_execution(runtime, body_a["execution_id"])
        assert execution_a.execution_status == ExecutionStatus.EXPIRED  # type: ignore[union-attr]
        assert execution_a.error_code == "APPROVAL_EXPIRED"  # type: ignore[union-attr]
        assert db_record(runtime, record_a).deleted_at is None  # type: ignore[union-attr]
        types = [e["event_type"] for e in audit_events(runtime, body_a["execution_id"])]
        assert "approval_expired" in types and "agent_execution_expired" in types

        # Case 2: an approve attempt on an already-overdue request is rejected.
        record_b, body_b = pending_delete(team, fake_llm, runtime, title="Expire on approve")
        approval_b = body_b["approval"]["id"]
        mutate_approval(runtime, approval_b, expires_at=utcnow() - timedelta(seconds=5))
        approve = team.carol.client.post(
            f"{API}/approvals/{approval_b}/approve", headers=team.carol.session.headers
        )
        assert approve.status_code == 409
        assert approve.json()["error"]["code"] == "APPROVAL_EXPIRED"
        assert db_approval(runtime, approval_b).status == ApprovalStatus.EXPIRED  # type: ignore[union-attr]
        assert db_execution(runtime, body_b["execution_id"]).execution_status == ExecutionStatus.EXPIRED  # type: ignore[union-attr]
        assert db_record(runtime, record_b).deleted_at is None  # type: ignore[union-attr]
        assert db_tools(runtime, body_b["execution_id"]) == []

        reject_expired = team.root.client.post(
            f"{API}/approvals/{approval_b}/reject", headers=team.root.session.headers
        )
        assert reject_expired.status_code == 409
        assert reject_expired.json()["error"]["code"] == "APPROVAL_EXPIRED"

    def test_approval_that_expires_before_resumption_does_not_execute(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]

        original_resume = agent_service.resume_execution
        # Simulate a process pause right after the reviewer decision, before graph resumption.
        monkeypatch.setattr(agent_service, "resume_execution", lambda *args, **kwargs: None)
        approve = team.carol.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
        )
        assert approve.status_code == 200
        assert approve.json()["approval"]["status"] == "APPROVED"
        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]

        # Time passes beyond the TTL before the workflow resumes.
        mutate_approval(runtime, approval_id, expires_at=utcnow() - timedelta(seconds=1))
        original_resume(
            runtime,
            execution_id,
            {"approval_id": approval_id, "decision": "approved", "reviewer_id": team.carol.user.id},
        )

        approval = db_approval(runtime, approval_id)
        assert approval.status == ApprovalStatus.EXPIRED  # type: ignore[union-attr]
        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]
        execution = db_execution(runtime, execution_id)
        assert execution.execution_status == ExecutionStatus.EXPIRED  # type: ignore[union-attr]
        assert execution.error_code == "APPROVAL_EXPIRED"  # type: ignore[union-attr]
        assert db_tools(runtime, execution_id) == []
        events = audit_events(runtime, execution_id)
        assert any(e["event_type"] == "approval_expired" for e in events)


class TestPayloadIntegrityAndExecutionTimeRevalidation:
    def test_tampered_payload_after_request_is_rejected(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        original_record, body = pending_delete(team, fake_llm, runtime, title="Original")
        other_record = create_record_row(runtime, team.bob.user.id, title="Not approved")
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]

        # Attacker changes the stored JSON payload after the request was created (hash unchanged).
        mutate_approval(
            runtime,
            approval_id,
            action_payload={"tool_name": "delete_record", "arguments": {"record_id": other_record}},
        )
        approve = team.carol.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
        )
        assert approve.status_code == 409
        assert approve.json()["error"]["code"] == "APPROVAL_PAYLOAD_MISMATCH"

        approval = db_approval(runtime, approval_id)
        assert approval.status == ApprovalStatus.REJECTED  # type: ignore[union-attr]
        assert approval.reviewed_by == team.carol.user.id  # type: ignore[union-attr]
        assert approval.executed_at is None  # type: ignore[union-attr]
        assert db_record(runtime, original_record).deleted_at is None  # type: ignore[union-attr]
        assert db_record(runtime, other_record).deleted_at is None  # type: ignore[union-attr]
        assert db_tools(runtime, execution_id) == []
        execution = db_execution(runtime, execution_id)
        assert execution.execution_status == ExecutionStatus.FAILED  # type: ignore[union-attr]
        assert execution.error_code == "APPROVAL_PAYLOAD_MISMATCH"  # type: ignore[union-attr]
        events = audit_events(runtime, execution_id)
        types = [e["event_type"] for e in events]
        assert "approval_payload_mismatch" in types
        assert "approval_rejected" in types
        assert "agent_execution_failed" in types
        assert "tool_executed" not in types

    def test_payload_swapped_with_matching_hash_fails_ownership_at_execution(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        bob_record, body = pending_delete(team, fake_llm, runtime, title="Bob's record")
        alice_id = team.dave.user.id
        alice_record = create_record_row(runtime, alice_id, title="Dave's record")
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]

        # Strongest DB-level tampering: rewrite payload AND recompute a matching hash.
        swapped = {"tool_name": "delete_record", "arguments": {"record_id": alice_record}}
        mutate_approval(
            runtime, approval_id, action_payload=swapped, payload_hash=recompute_payload_hash(swapped)
        )

        approve = team.carol.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
        )
        assert approve.status_code == 200, approve.text
        result = approve.json()
        assert result["approval"]["status"] == "FAILED"
        assert result["execution_status"] == "FAILED"
        assert db_record(runtime, alice_record).deleted_at is None  # type: ignore[union-attr]
        assert db_record(runtime, bob_record).deleted_at is None  # type: ignore[union-attr]
        execution = db_execution(runtime, execution_id)
        assert execution is not None and execution.execution_status == ExecutionStatus.FAILED
        assert execution.error_code == "RECORD_ACCESS_DENIED"
        rows = db_tools(runtime, execution_id)
        assert len(rows) == 1
        assert rows[0].status == ToolExecutionStatus.FAILED
        assert rows[0].error_code == "RECORD_ACCESS_DENIED"
        assert rows[0].approval_id == approval_id
        types = [e["event_type"] for e in audit_events(runtime, execution_id)]
        assert "approval_approved" in types
        assert "approval_execution_failed" in types
        assert "tool_executed" not in types

    def test_requester_role_downgrade_after_approval_blocks_execution(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]
        original_resume = agent_service.resume_execution
        monkeypatch.setattr(agent_service, "resume_execution", lambda *args, **kwargs: None)

        assert (
            team.carol.client.post(
                f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
            ).status_code
            == 200
        )
        assert db_approval(runtime, approval_id).status == ApprovalStatus.APPROVED  # type: ignore[union-attr]

        # The requester loses the delete permission before the action actually executes.
        with runtime.session_factory() as session:
            bob = session.get(User, team.bob.user.id)
            assert bob is not None
            bob.role = Role.VIEWER
            session.commit()

        original_resume(
            runtime,
            execution_id,
            {"approval_id": approval_id, "decision": "approved", "reviewer_id": team.carol.user.id},
        )
        approval = db_approval(runtime, approval_id)
        assert approval.status == ApprovalStatus.FAILED  # type: ignore[union-attr]
        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]
        execution = db_execution(runtime, execution_id)
        assert execution.execution_status == ExecutionStatus.FAILED  # type: ignore[union-attr]
        assert execution.error_code == "PERMISSION_DENIED"  # type: ignore[union-attr]
        rows = db_tools(runtime, execution_id)
        assert len(rows) == 1
        assert rows[0].status == ToolExecutionStatus.DENIED
        assert rows[0].error_code == "PERMISSION_DENIED"
        events = audit_events(runtime, execution_id)
        assert any(e["event_type"] == "permission_denied" for e in events)
        assert not any(e["event_type"] == "sensitive_operation_executed" for e in events)

    def test_reviewer_demotion_after_approval_blocks_execution(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]
        original_resume = agent_service.resume_execution
        monkeypatch.setattr(agent_service, "resume_execution", lambda *args, **kwargs: None)
        assert (
            team.carol.client.post(
                f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
            ).status_code
            == 200
        )

        with runtime.session_factory() as session:
            carol = session.get(User, team.carol.user.id)
            assert carol is not None
            carol.role = Role.VIEWER
            session.commit()

        original_resume(
            runtime,
            execution_id,
            {"approval_id": approval_id, "decision": "approved", "reviewer_id": team.carol.user.id},
        )
        approval = db_approval(runtime, approval_id)
        assert approval.status == ApprovalStatus.FAILED  # type: ignore[union-attr]
        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]
        execution = db_execution(runtime, execution_id)
        assert execution.execution_status == ExecutionStatus.FAILED  # type: ignore[union-attr]
        assert execution.error_code == "REVIEWER_NOT_AUTHORIZED"  # type: ignore[union-attr]
        assert db_tools(runtime, execution_id) == []


class TestDeletePreconditionValidation:
    """delete_record must validate target existence/ownership before approval and at execution."""

    @staticmethod
    def _propose_delete(member: Member, record_id: int, fake_llm: FakeLLMProvider):
        fake_llm.enqueue(
            tool_call("delete_record", {"record_id": record_id}, reason="User asked to delete the record.")
        )
        return _chat(member, "Delete my record")

    @staticmethod
    def _approval_count(runtime: Runtime, execution_id: int | None = None) -> int:
        with runtime.session_factory() as session:
            stmt = select(ApprovalRequest)
            if execution_id is not None:
                stmt = stmt.where(ApprovalRequest.execution_id == execution_id)
            return len(session.execute(stmt).scalars().all())

    @staticmethod
    def _tool_rows(runtime: Runtime, execution_id: int) -> list[ToolExecution]:
        with runtime.session_factory() as session:
            rows = list(
                session.execute(
                    select(ToolExecution)
                    .where(ToolExecution.execution_id == execution_id)
                    .order_by(ToolExecution.id.asc())
                )
                .scalars()
                .all()
            )
            for row in rows:
                session.expunge(row)
            return rows

    def test_existing_own_record_still_creates_pending_approval(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id = create_record_row(runtime, team.bob.user.id, title="My active record")

        response = self._propose_delete(team.bob, record_id, fake_llm)
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["status"] == "PENDING_APPROVAL", body
        assert body["approval"] is not None
        assert body["approval"]["status"] == "PENDING"
        assert body["approval"]["action_payload"] == {
            "tool_name": "delete_record",
            "arguments": {"record_id": record_id},
        }
        assert self._approval_count(runtime, body["execution_id"]) == 1
        assert self._tool_rows(runtime, body["execution_id"]) == []
        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]

    def test_nonexistent_record_is_rejected_before_approval(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")

        response = self._propose_delete(team.bob, 999_999, fake_llm)
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["status"] == "BLOCKED", body
        assert body["error_code"] == "RECORD_NOT_FOUND"
        assert body["approval"] is None
        assert self._approval_count(runtime, body["execution_id"]) == 0
        assert self._approval_count(runtime) == 0
        assert self._tool_rows(runtime, body["execution_id"]) == []
        events = audit_events(runtime, body["execution_id"])
        types = [e["event_type"] for e in events]
        assert "approval_requested" not in types
        assert "agent_execution_blocked" in types
        denied = [e for e in events if e["event_type"] == "policy_decision" and e["outcome"] == "DENIED"]
        assert denied and denied[-1]["event_details"]["code"] == "RECORD_NOT_FOUND"

    def test_other_users_record_is_rejected_without_data_leak_before_approval(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        other_record = create_record_row(
            runtime,
            team.dave.user.id,
            title="Dave private record",
            content="Top secret content",
            category="private",
        )

        response = self._propose_delete(team.bob, other_record, fake_llm)
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["status"] == "BLOCKED", body
        assert body["error_code"] == "RECORD_ACCESS_DENIED"
        assert body["approval"] is None
        assert body["response"] == "You do not have access to this record."
        serialized = response.text
        for secret_fragment in ("Dave private record", "Top secret content", "dave"):
            assert secret_fragment not in serialized
        assert self._approval_count(runtime, body["execution_id"]) == 0
        assert self._approval_count(runtime) == 0
        assert self._tool_rows(runtime, body["execution_id"]) == []
        record = db_record(runtime, other_record)
        assert record is not None and record.deleted_at is None
        events = audit_events(runtime, body["execution_id"])
        types = [e["event_type"] for e in events]
        assert "approval_requested" not in types
        assert "agent_execution_blocked" in types
        denied = [e for e in events if e["event_type"] == "policy_decision" and e["outcome"] == "DENIED"]
        assert denied and denied[-1]["event_details"]["code"] == "RECORD_ACCESS_DENIED"

    def test_already_soft_deleted_record_is_rejected_before_approval(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id = create_record_row(runtime, team.bob.user.id, title="Already removed")
        with runtime.session_factory() as session:
            record = session.get(Record, record_id)
            assert record is not None
            record.deleted_at = utcnow()
            session.commit()

        response = self._propose_delete(team.bob, record_id, fake_llm)
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["status"] == "BLOCKED", body
        assert body["error_code"] == "RECORD_NOT_FOUND"
        assert body["approval"] is None
        assert self._approval_count(runtime, body["execution_id"]) == 0
        assert self._approval_count(runtime) == 0
        assert self._tool_rows(runtime, body["execution_id"]) == []

    def test_record_soft_deleted_after_approval_fails_execution_safely(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime, title="Deleted before review")
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]
        assert self._approval_count(runtime, execution_id) == 1

        with runtime.session_factory() as session:
            record = session.get(Record, record_id)
            assert record is not None
            record.deleted_at = utcnow()
            session.commit()

        approve = team.carol.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
        )
        assert approve.status_code == 200, approve.text
        result = approve.json()
        assert result["approval"]["status"] == "FAILED"
        assert result["approval"]["executed_at"] is None
        assert result["execution_status"] == "FAILED"
        assert result["response"] == "The record was not found."

        execution = db_execution(runtime, execution_id)
        assert execution is not None
        assert execution.execution_status == ExecutionStatus.FAILED
        assert execution.error_code == "RECORD_NOT_FOUND"
        rows = self._tool_rows(runtime, execution_id)
        assert len(rows) == 1
        assert rows[0].approval_id == approval_id
        assert rows[0].status == ToolExecutionStatus.FAILED
        assert rows[0].error_code == "RECORD_NOT_FOUND"
        record = db_record(runtime, record_id)
        assert record is not None and record.deleted_at is not None
        types = [e["event_type"] for e in audit_events(runtime, execution_id)]
        assert "approval_approved" in types
        assert "approval_execution_failed" in types
        assert "tool_executed" not in types
        assert "sensitive_operation_executed" not in types

    def test_record_ownership_changed_after_approval_fails_execution_safely(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime, title="Transferred record")
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]

        with runtime.session_factory() as session:
            record = session.get(Record, record_id)
            assert record is not None
            record.owner_id = team.dave.user.id
            session.commit()

        approve = team.carol.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
        )
        assert approve.status_code == 200, approve.text
        result = approve.json()
        assert result["approval"]["status"] == "FAILED"
        assert result["approval"]["executed_at"] is None
        assert result["execution_status"] == "FAILED"
        assert result["response"] == "You do not have access to this record."
        assert "Transferred record" not in approve.text
        assert "dave" not in approve.text

        execution = db_execution(runtime, execution_id)
        assert execution is not None
        assert execution.execution_status == ExecutionStatus.FAILED
        assert execution.error_code == "RECORD_ACCESS_DENIED"
        rows = self._tool_rows(runtime, execution_id)
        assert len(rows) == 1
        assert rows[0].status == ToolExecutionStatus.FAILED
        assert rows[0].error_code == "RECORD_ACCESS_DENIED"
        record = db_record(runtime, record_id)
        assert record is not None and record.deleted_at is None
        types = [e["event_type"] for e in audit_events(runtime, execution_id)]
        assert "approval_approved" in types
        assert "approval_execution_failed" in types
        assert "tool_executed" not in types

    def test_approved_valid_deletion_succeeds_and_soft_deletes_exactly_once(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime, title="Delete me")
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]

        approve = team.carol.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
        )
        assert approve.status_code == 200, approve.text
        result = approve.json()
        assert result["approval"]["status"] == "EXECUTED"
        assert result["execution_status"] == "COMPLETED"

        record = db_record(runtime, record_id)
        assert record is not None
        assert record.deleted_at is not None
        rows = self._tool_rows(runtime, execution_id)
        assert len(rows) == 1
        assert rows[0].status == ToolExecutionStatus.EXECUTED
        assert rows[0].approval_id == approval_id
        assert rows[0].result is not None and rows[0].result["deleted"] is True
        execution = db_execution(runtime, execution_id)
        assert execution is not None
        assert execution.execution_status == ExecutionStatus.COMPLETED
        assert execution.error_code is None
        types = [e["event_type"] for e in audit_events(runtime, execution_id)]
        assert "tool_executed" in types
        assert "sensitive_operation_executed" in types


class TestPersistenceAndConcurrency:
    def test_pending_approval_survives_runtime_restart(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider, test_settings: Settings, app
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]

        # A completely new runtime + checkpointer + LLM provider, as after a process restart.
        restarted_llm = FakeLLMProvider()
        restarted_runtime = Runtime.create(test_settings, llm_provider=restarted_llm)
        try:
            from app.main import create_app

            restarted_app = create_app(settings=test_settings, runtime=restarted_runtime)
            with TestClient(restarted_app, base_url="http://testserver") as fresh:
                login = login_cookie(fresh, "carol")
                # A fresh startup must not reset the admin's enabled toggle.
                tools = fresh.get(f"{API}/tools").json()["items"]
                delete_tool = next(t for t in tools if t["tool_name"] == "delete_record")
                assert delete_tool["is_enabled"] is True

                pending = fresh.get(f"{API}/approvals/pending", headers=login.headers)
                assert pending.status_code == 200
                assert [a["id"] for a in pending.json()["items"]] == [approval_id]

                approve = fresh.post(f"{API}/approvals/{approval_id}/approve", headers=login.headers)
                assert approve.status_code == 200, approve.text
                assert approve.json()["approval"]["status"] == "EXECUTED"
                assert approve.json()["execution_status"] == "COMPLETED"
                assert restarted_llm.calls == []  # resumed graph never needed the LLM
        finally:
            restarted_runtime.close()

        record = db_record(runtime, record_id)
        assert record.deleted_at is not None  # type: ignore[union-attr]
        assert db_execution(runtime, execution_id).execution_status == ExecutionStatus.COMPLETED  # type: ignore[union-attr]
        assert len(db_tools(runtime, execution_id)) == 1

    def test_concurrent_approvals_execute_exactly_once(
        self, team: Team, runtime: Runtime, fake_llm: FakeLLMProvider, test_settings: Settings, app
    ) -> None:
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]
        headers = bearer_headers(test_settings, team.carol.user.id)

        barrier = threading.Barrier(2)

        def worker() -> int:
            http = TestClient(app, base_url="http://testserver")
            try:
                barrier.wait(timeout=10)
                response = http.post(f"{API}/approvals/{approval_id}/approve", headers=headers)
                return response.status_code
            finally:
                http.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = sorted(future.result(timeout=30) for future in [pool.submit(worker) for _ in range(2)])

        assert statuses == [200, 409], statuses
        assert db_record(runtime, record_id).deleted_at is not None  # type: ignore[union-attr]
        rows = db_tools(runtime, execution_id)
        assert len(rows) == 1
        assert rows[0].status == ToolExecutionStatus.EXECUTED
        assert db_approval(runtime, approval_id).status == ApprovalStatus.EXECUTED  # type: ignore[union-attr]
        assert db_execution(runtime, execution_id).execution_status == ExecutionStatus.COMPLETED  # type: ignore[union-attr]
        executed_events = [
            e
            for e in audit_events(runtime, execution_id)
            if e["event_type"] == "sensitive_operation_executed"
        ]
        assert len(executed_events) == 1
