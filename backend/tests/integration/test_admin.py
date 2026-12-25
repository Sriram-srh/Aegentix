"""Integration tests for admin user management, tool toggles, audit, dashboard, settings and health."""

from __future__ import annotations

from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.runtime import Runtime
from app.models.enums import Role
from app.models.tool import ToolRegistry
from app.models.user import User
from tests.fakes import FakeLLMProvider, final, tool_call
from tests.helpers import API, CookieSession, audit_events, create_record_row, login_cookie


@dataclass
class Member:
    user: User
    client: TestClient
    session: CookieSession


@pytest.fixture
def members(client: TestClient, make_client, user_factory) -> dict[str, Member]:
    def member(username: str, role: Role) -> Member:
        user = user_factory(username, role=role)
        http = make_client()
        return Member(user=user, client=http, session=login_cookie(http, username))

    return {
        "root": member("root", Role.ADMIN),
        "ops": member("ops", Role.OPERATOR),
        "viewer": member("viewer", Role.VIEWER),
    }


def _chat(member: Member, message: str):
    return member.client.post(f"{API}/agent/chat", json={"message": message}, headers=member.session.headers)


def _tool(member: Member, tool_name: str) -> dict:
    items = member.client.get(f"{API}/tools").json()["items"]
    return next(row for row in items if row["tool_name"] == tool_name)


class TestUserAdministration:
    def test_non_admins_cannot_list_or_modify_users(self, members: dict[str, Member]) -> None:
        for name in ("ops", "viewer"):
            member = members[name]
            listing = member.client.get(f"{API}/users", headers=member.session.headers)
            assert listing.status_code == 403
            assert listing.json()["error"]["code"] == "FORBIDDEN"
            patch = member.client.patch(
                f"{API}/users/{member.user.id}",
                json={"role": "ADMIN"},
                headers=member.session.headers,
            )
            assert patch.status_code == 403
            assert patch.json()["error"]["code"] == "FORBIDDEN"
            # Self-promotion attempt left the role untouched.
            me = member.client.get(f"{API}/auth/me").json()
            assert me["user"]["role"] == member.user.role

    def test_unauthenticated_user_endpoints_are_401(self, client: TestClient) -> None:
        assert client.get(f"{API}/users").status_code == 401
        assert client.patch(f"{API}/users/1", json={"role": "ADMIN"}).status_code == 401

    def test_admin_lists_users_with_filters_and_pagination(self, members: dict[str, Member]) -> None:
        root = members["root"]
        extra = [("alice", Role.VIEWER), ("alina", Role.OPERATOR), ("bob", Role.VIEWER)]
        # Users are already created by the fixture; add a few more through the admin API is not possible,
        # so register them via the public endpoint.
        for username, _ in extra[:2]:
            response = root.client.post(
                f"{API}/auth/register",
                json={
                    "username": username,
                    "email": f"{username}@example.com",
                    "password": "Correct-Horse-9-Battery",
                },
            )
            assert response.status_code == 201
        all_users = root.client.get(f"{API}/users").json()
        assert all_users["total"] == 5
        assert [u["username"] for u in all_users["items"]] == ["root", "ops", "viewer", "alice", "alina"]
        assert all("password" not in u for u in all_users["items"])

        page = root.client.get(f"{API}/users?page=1&page_size=2").json()
        assert len(page["items"]) == 2
        assert page["pages"] == 3
        assert page["total"] == 5

        by_query = root.client.get(f"{API}/users?query=ali").json()
        assert {u["username"] for u in by_query["items"]} == {"alice", "alina"}

        # LIKE wildcards in the query are escaped, not interpreted.
        wildcard = root.client.get(f"{API}/users?query=%25").json()
        assert wildcard["total"] == 0

        admins = root.client.get(f"{API}/users?role=ADMIN").json()
        assert [u["username"] for u in admins["items"]] == ["root"]

        inactive = root.client.get(f"{API}/users?is_active=false").json()
        assert inactive["total"] == 0

    def test_admin_changes_role_and_deactivates_with_audit(
        self, members: dict[str, Member], runtime: Runtime
    ) -> None:
        root, ops = members["root"], members["ops"]

        promote = root.client.patch(
            f"{API}/users/{ops.user.id}", json={"role": "VIEWER"}, headers=root.session.headers
        )
        assert promote.status_code == 200, promote.text
        assert promote.json()["role"] == "VIEWER"
        # The demoted user's existing session loses operator/reviewer rights immediately.
        denied = ops.client.get(f"{API}/approvals/pending", headers=ops.session.headers)
        assert denied.status_code == 403
        assert denied.json()["error"]["code"] == "REVIEWER_REQUIRED"

        deactivate = root.client.patch(
            f"{API}/users/{members['viewer'].user.id}",
            json={"is_active": False},
            headers=root.session.headers,
        )
        assert deactivate.status_code == 200
        assert deactivate.json()["is_active"] is False
        # Deactivation invalidates existing tokens immediately.
        disabled = members["viewer"].client.get(f"{API}/auth/me")
        assert disabled.status_code == 401
        assert disabled.json()["error"]["code"] == "ACCOUNT_DISABLED"

        events = audit_events(runtime)
        role_events = [e for e in events if e["event_type"] == "user_role_changed"]
        status_events = [e for e in events if e["event_type"] == "user_status_changed"]
        assert len(role_events) == 1 and role_events[0]["user_id"] == root.user.id
        assert role_events[0]["event_details"]["before"] == "OPERATOR"
        assert role_events[0]["event_details"]["after"] == "VIEWER"
        assert len(status_events) == 1
        assert status_events[0]["event_details"] == {
            "before": True,
            "after": False,
            "target_user_id": members["viewer"].user.id,
        }

    def test_admin_cannot_self_modify_or_remove_last_admin(
        self, members: dict[str, Member], runtime: Runtime
    ) -> None:
        root = members["root"]
        demote_self = root.client.patch(
            f"{API}/users/{root.user.id}", json={"role": "VIEWER"}, headers=root.session.headers
        )
        assert demote_self.status_code == 409
        assert demote_self.json()["error"]["code"] == "SELF_MODIFICATION_FORBIDDEN"
        deactivate_self = root.client.patch(
            f"{API}/users/{root.user.id}", json={"is_active": False}, headers=root.session.headers
        )
        assert deactivate_self.status_code == 409
        assert deactivate_self.json()["error"]["code"] == "SELF_MODIFICATION_FORBIDDEN"

        # The sole administrator is still active and still an administrator.
        with runtime.session_factory() as db:
            row = db.get(User, root.user.id)
            assert row is not None and row.role == Role.ADMIN and row.is_active is True
            admins = (
                db.execute(select(User).where(User.role == Role.ADMIN, User.is_active.is_(True)))
                .scalars()
                .all()
            )
            assert [u.username for u in admins] == ["root"]
        assert not any(
            e["event_type"] in {"user_role_changed", "user_status_changed"} for e in audit_events(runtime)
        )

    def test_validation_and_missing_user(self, members: dict[str, Member]) -> None:
        root = members["root"]
        empty = root.client.patch(
            f"{API}/users/{members['ops'].user.id}", json={}, headers=root.session.headers
        )
        assert empty.status_code == 422
        extra = root.client.patch(
            f"{API}/users/{members['ops'].user.id}",
            json={"role": "ADMIN", "password_hash": "x"},
            headers=root.session.headers,
        )
        assert extra.status_code == 422
        bad_role = root.client.patch(
            f"{API}/users/{members['ops'].user.id}", json={"role": "SUPERUSER"}, headers=root.session.headers
        )
        assert bad_role.status_code == 422
        missing = root.client.patch(
            f"{API}/users/999999", json={"role": "VIEWER"}, headers=root.session.headers
        )
        assert missing.status_code == 404
        assert missing.json()["error"]["code"] == "NOT_FOUND"

    def test_deactivating_requester_before_approval_blocks_execution(
        self, members: dict[str, Member], runtime: Runtime, fake_llm: FakeLLMProvider, make_client
    ) -> None:
        """A pending action from a now-disabled requester must not be approved into execution."""
        from app.core.security import hash_password
        from app.models.approval import ApprovalRequest
        from tests.integration.test_approvals import (
            Team,
            db_approval,
            db_record,
            db_tools,
            enable_tool,
            pending_delete,
        )

        root, ops = members["root"], members["ops"]
        with runtime.session_factory() as db:
            carol = User(
                username="carol",
                email="carol@example.com",
                password_hash=hash_password("Correct-Horse-9-Battery"),
                role=Role.OPERATOR,
                is_active=True,
            )
            db.add(carol)
            db.commit()
            db.refresh(carol)

        carol_client = make_client()
        team = Team(
            bob=ops,
            carol=Member(user=carol, client=carol_client, session=login_cookie(carol_client, "carol")),
            root=root,
            dave=members["viewer"],
        )
        enable_tool(team.root, "delete_record")
        record_id, body = pending_delete(team, fake_llm, runtime)
        approval_id = body["approval"]["id"]
        execution_id = body["execution_id"]

        # The requester is deactivated while the approval is still pending.
        disabled = root.client.patch(
            f"{API}/users/{ops.user.id}", json={"is_active": False}, headers=root.session.headers
        )
        assert disabled.status_code == 200

        approve = team.carol.client.post(
            f"{API}/approvals/{approval_id}/approve", headers=team.carol.session.headers
        )
        assert approve.status_code == 200, approve.text
        result = approve.json()
        assert result["approval"]["status"] == "FAILED"
        assert result["execution_status"] == "FAILED"
        assert "no longer active" in result["response"].lower()

        # Nothing was executed and the approval is terminally consumed.
        assert db_record(runtime, record_id).deleted_at is None  # type: ignore[union-attr]
        rows = db_tools(runtime, execution_id)
        assert len(rows) == 1
        assert rows[0].status.value == "FAILED"
        assert rows[0].error_code == "USER_INACTIVE"
        events = audit_events(runtime, execution_id)
        assert any(e["event_type"] == "approval_execution_failed" for e in events)
        assert not any(e["event_type"] == "sensitive_operation_executed" for e in events)
        with runtime.session_factory() as db:
            approval = db.get(ApprovalRequest, approval_id)
            assert approval is not None and approval.status.value == "FAILED"
        assert db_approval(runtime, approval_id) is not None


class TestToolAdministration:
    def test_tools_are_listed_with_metadata_and_require_auth(
        self, members: dict[str, Member], client: TestClient
    ) -> None:
        assert client.get(f"{API}/tools").status_code == 401
        items = members["viewer"].client.get(f"{API}/tools").json()["items"]
        assert len(items) == 6
        by_name = {item["tool_name"]: item for item in items}
        assert set(by_name) == {
            "search_records",
            "get_record_details",
            "search_knowledge",
            "create_record",
            "update_record",
            "delete_record",
        }
        assert by_name["delete_record"]["is_enabled"] is False
        assert by_name["delete_record"]["risk_level"] == "HIGH"
        assert by_name["delete_record"]["requires_approval"] is True
        assert by_name["delete_record"]["required_permission"] == "records:delete"
        assert by_name["search_records"]["risk_level"] == "LOW"
        assert by_name["create_record"]["requires_approval"] is False
        detail = members["viewer"].client.get(f"{API}/tools/{by_name['create_record']['id']}")
        assert detail.status_code == 200
        assert detail.json()["tool_name"] == "create_record"
        assert members["viewer"].client.get(f"{API}/tools/999999").status_code == 404

    def test_only_admins_can_toggle_tools(self, members: dict[str, Member], runtime: Runtime) -> None:
        root = members["root"]
        delete_tool = _tool(root, "delete_record")
        for name in ("ops", "viewer"):
            member = members[name]
            response = member.client.patch(
                f"{API}/tools/{delete_tool['id']}",
                json={"is_enabled": True},
                headers=member.session.headers,
            )
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "FORBIDDEN"
        with runtime.session_factory() as db:
            row = db.execute(
                select(ToolRegistry).where(ToolRegistry.tool_name == "delete_record")
            ).scalar_one()
            assert row.is_enabled is False

        enabled = root.client.patch(
            f"{API}/tools/{delete_tool['id']}", json={"is_enabled": True}, headers=root.session.headers
        )
        assert enabled.status_code == 200, enabled.text
        assert enabled.json()["is_enabled"] is True
        # Toggling again is a no-op and does not append a duplicate audit record.
        again = root.client.patch(
            f"{API}/tools/{delete_tool['id']}", json={"is_enabled": True}, headers=root.session.headers
        )
        assert again.status_code == 200
        disabled = root.client.patch(
            f"{API}/tools/{delete_tool['id']}", json={"is_enabled": False}, headers=root.session.headers
        )
        assert disabled.status_code == 200 and disabled.json()["is_enabled"] is False

        events = [e for e in audit_events(runtime) if e["event_type"] in {"tool_enabled", "tool_disabled"}]
        assert [e["event_type"] for e in events] == ["tool_enabled", "tool_disabled"]
        assert all(e["user_id"] == root.user.id for e in events)
        assert events[0]["event_details"] == {
            "tool_id": delete_tool["id"],
            "tool_name": "delete_record",
            "before": False,
            "after": True,
        }

    def test_tool_metadata_is_immutable_and_payload_is_validated(self, members: dict[str, Member]) -> None:
        root = members["root"]
        tool = _tool(root, "search_records")
        for body in (
            {"is_enabled": False, "risk_level": "LOW"},
            {"risk_level": "LOW"},
            {"is_enabled": "yes"},
            {"is_enabled": False, "required_permission": "records:delete"},
            {},
        ):
            response = root.client.patch(f"{API}/tools/{tool['id']}", json=body, headers=root.session.headers)
            assert response.status_code == 422, body
        unchanged = root.client.get(f"{API}/tools/{tool['id']}").json()
        assert unchanged["is_enabled"] is True
        assert unchanged["risk_level"] == "LOW"
        assert unchanged["required_permission"] == "records:read"
        missing = root.client.patch(
            f"{API}/tools/999999", json={"is_enabled": True}, headers=root.session.headers
        )
        assert missing.status_code == 404

    def test_disabling_a_tool_blocks_agent_execution_immediately(
        self,
        members: dict[str, Member],
        runtime: Runtime,
        fake_llm: FakeLLMProvider,
    ) -> None:
        root, ops = members["root"], members["ops"]
        search_tool = _tool(root, "search_records")
        assert (
            root.client.patch(
                f"{API}/tools/{search_tool['id']}", json={"is_enabled": False}, headers=root.session.headers
            ).status_code
            == 200
        )

        fake_llm.enqueue(tool_call("search_records", {"query": "anything"}))
        body = _chat(ops, "Search my records").json()
        assert body["status"] == "BLOCKED"
        assert body["error_code"] == "TOOL_DISABLED"
        assert fake_llm.pending == 0
        with runtime.session_factory() as db:
            from app.models.tool_execution import ToolExecution

            assert db.execute(select(ToolExecution)).scalars().all() == []


class TestAuditLogApi:
    def test_audit_logs_are_admin_only(
        self, members: dict[str, Member], runtime: Runtime, fake_llm: FakeLLMProvider
    ) -> None:
        for name in ("ops", "viewer"):
            member = members[name]
            assert member.client.get(f"{API}/audit-logs").status_code == 403
            assert member.client.get(f"{API}/audit-logs/1").status_code == 403
        root = members["root"]
        fake_llm.enqueue(final("Hello."))
        chat = _chat(members["viewer"], "Say hello").json()
        execution_id = chat["execution_id"]

        listing = root.client.get(f"{API}/audit-logs?page_size=100").json()
        assert listing["total"] >= 3
        assert any(item["event_type"] == "agent_execution_completed" for item in listing["items"])
        filtered = root.client.get(f"{API}/audit-logs?execution_id={execution_id}").json()
        types = [item["event_type"] for item in filtered["items"]]
        # The audit log page lists newest events first.
        assert types[0] == "agent_execution_completed"
        assert types[-1] == "agent_execution_started"
        by_type = root.client.get(f"{API}/audit-logs?event_type=agent_execution_completed").json()
        assert by_type["total"] == 1
        by_user = root.client.get(
            f"{API}/audit-logs?user_id={members['viewer'].user.id}&page_size=100"
        ).json()
        assert by_user["total"] >= 2
        assert all(item["user_id"] == members["viewer"].user.id for item in by_user["items"])
        by_outcome = root.client.get(f"{API}/audit-logs?outcome=SUCCESS&page_size=100").json()
        assert all(item["outcome"] == "SUCCESS" for item in by_outcome["items"])
        paginated = root.client.get(f"{API}/audit-logs?page=1&page_size=2").json()
        assert len(paginated["items"]) == 2 and paginated["pages"] >= 2

        per_execution = root.client.get(f"{API}/audit-logs/{execution_id}").json()
        assert [item["event_type"] for item in per_execution["items"]] == types

        # Audit payloads never include credential material.
        serialized = str(root.client.get(f"{API}/audit-logs?page_size=100").json())
        assert "Correct-Horse-9-Battery" not in serialized
        assert "password_hash" not in serialized
        assert "aegentix_access_token" not in serialized


class TestDashboard:
    def test_dashboard_is_scoped_to_requester(
        self,
        members: dict[str, Member],
        runtime: Runtime,
        fake_llm: FakeLLMProvider,
    ) -> None:
        from tests.integration.test_approvals import enable_tool

        root, ops, viewer = members["root"], members["ops"], members["viewer"]
        assert viewer.client.get(f"{API}/dashboard/summary").status_code == 200

        enable_tool(root, "delete_record")
        # Ops is the requester; root is a reviewer; viewer cannot review.
        bob_record = create_record_row(runtime, ops.user.id, title="Ops only")
        fake_llm.enqueue(tool_call("delete_record", {"record_id": bob_record}, reason="Cleanup"))
        pending = _chat(ops, "Delete my record").json()
        assert pending["status"] == "PENDING_APPROVAL", pending

        ops_summary = ops.client.get(f"{API}/dashboard/summary").json()
        assert ops_summary["role"] == "OPERATOR"
        assert ops_summary["my_executions_pending_approval"] == 1
        assert ops_summary["my_records_count"] == 1
        assert ops_summary["pending_approvals_for_me"] == 0  # own request excluded
        assert ops_summary["can_review_approvals"] is True
        assert ops_summary["can_manage_tools"] is False and ops_summary["can_manage_users"] is False
        assert ops_summary["can_read_audit"] is False
        assert len(ops_summary["recent_executions"]) == 1
        assert ops_summary["recent_executions"][0]["id"] == pending["execution_id"]

        root_summary = root.client.get(f"{API}/dashboard/summary").json()
        assert root_summary["role"] == "ADMIN"
        assert root_summary["pending_approvals_for_me"] == 1
        assert root_summary["my_executions_total"] == 0
        assert root_summary["my_records_count"] == 0
        assert root_summary["recent_executions"] == []
        assert [a["id"] for a in root_summary["recent_pending_approvals"]] == [pending["approval"]["id"]]
        assert root_summary["can_review_approvals"] and root_summary["can_manage_users"]
        assert root_summary["can_read_audit"] and root_summary["can_manage_tools"]

        viewer_summary = viewer.client.get(f"{API}/dashboard/summary").json()
        assert viewer_summary["role"] == "VIEWER"
        assert viewer_summary["pending_approvals_for_me"] == 0
        assert viewer_summary["recent_pending_approvals"] == []
        assert viewer_summary["can_review_approvals"] is False
        assert viewer_summary["can_manage_tools"] is False
        assert viewer_summary["my_records_count"] == 0  # not ops' record
        assert viewer_summary["my_executions_total"] == 0

        assert root_summary["knowledge_articles_count"] >= 1
        assert root_summary["tools_total"] == 6
        assert root_summary["tools_enabled"] == 6  # delete_record was enabled above


class TestSettingsAndHealth:
    def test_health_is_public_and_reports_database(self, client: TestClient) -> None:
        response = client.get(f"{API}/health")
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "ok"
        assert body["database"] == "ok"
        assert body["app"] == "AEGENTIX"

    def test_settings_requires_auth_and_exposes_no_secrets(
        self, members: dict[str, Member], runtime: Runtime, client: TestClient
    ) -> None:
        assert client.get(f"{API}/settings").status_code == 401
        response = members["viewer"].client.get(f"{API}/settings")
        assert response.status_code == 200
        body = response.json()
        assert body["app_name"] == "AEGENTIX"
        assert body["environment"] == "test"
        assert body["llm_provider"] == runtime.settings.llm_provider
        assert body["llm_model"] == runtime.settings.ollama_model
        assert body["checkpoint_backend"] == "postgres"
        assert body["approval_ttl_minutes"] == runtime.settings.approval_ttl_minutes
        assert body["cookie_secure"] is False
        text = response.text
        for secret in (
            runtime.settings.jwt_secret_key,
            runtime.settings.database_url,
            "postgresql",
            "password",
            "secret",
        ):
            assert secret not in text, secret
