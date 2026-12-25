"""Unit tests for the deterministic policy engine and risk classification."""

from __future__ import annotations

import pytest

from app.core.permissions import Permission
from app.guardrails import policy_engine
from app.guardrails.policy_engine import (
    PolicyOutcome,
    build_action_payload,
    evaluate_tool_call,
    payload_hash,
    recompute_payload_hash,
    target_resource_for,
)
from app.guardrails.risk import classify_tool_risk, max_risk, risk_rank
from app.models.enums import RiskLevel, Role, ToolCategory
from app.models.tool import ToolRegistry
from app.tools.base import BaseTool, ToolArguments
from app.tools.registry import all_tool_specs, get_tool


def registry_row(tool_name: str, *, enabled: bool | None = None, **overrides: object) -> ToolRegistry:
    spec = get_tool(tool_name).spec()  # type: ignore[union-attr]
    row = ToolRegistry(
        tool_name=spec.name,
        description=spec.description,
        required_permission=spec.permission.value,
        risk_level=spec.risk_level,
        is_enabled=spec.default_enabled if enabled is None else enabled,
    )
    for key, value in overrides.items():
        setattr(row, key, value)
    return row


class TestPolicyEvaluation:
    def test_viewer_can_search_records(self) -> None:
        decision = evaluate_tool_call(
            tool_name="search_records",
            raw_arguments={"query": "plan"},
            user_role=Role.VIEWER,
            registry_row=registry_row("search_records"),
        )
        assert decision.outcome == PolicyOutcome.ALLOW
        assert decision.code == "POLICY_ALLOWED"
        assert decision.validated_arguments == {"query": "plan", "category": None, "limit": 10}
        assert decision.risk_level == RiskLevel.LOW

    def test_viewer_can_search_knowledge(self) -> None:
        decision = evaluate_tool_call(
            tool_name="search_knowledge",
            raw_arguments={"query": "approval"},
            user_role=Role.VIEWER,
            registry_row=registry_row("search_knowledge"),
        )
        assert decision.outcome == PolicyOutcome.ALLOW

    def test_viewer_cannot_create(self) -> None:
        decision = evaluate_tool_call(
            tool_name="create_record",
            raw_arguments={"title": "Mine"},
            user_role=Role.VIEWER,
            registry_row=registry_row("create_record"),
        )
        assert decision.outcome == PolicyOutcome.BLOCK
        assert decision.code == "PERMISSION_DENIED"
        assert decision.required_permission == Permission.RECORDS_CREATE.value

    def test_operator_can_create_and_update(self) -> None:
        create = evaluate_tool_call(
            tool_name="create_record",
            raw_arguments={"title": "Q4 plan", "content": "notes"},
            user_role=Role.OPERATOR,
            registry_row=registry_row("create_record"),
        )
        assert create.outcome == PolicyOutcome.ALLOW
        assert create.validated_arguments == {
            "title": "Q4 plan",
            "content": "notes",
            "category": "general",
        }
        update = evaluate_tool_call(
            tool_name="update_record",
            raw_arguments={"record_id": 5, "title": "New"},
            user_role=Role.OPERATOR,
            registry_row=registry_row("update_record"),
        )
        assert update.outcome == PolicyOutcome.ALLOW
        assert update.validated_arguments == {
            "record_id": 5,
            "title": "New",
            "content": None,
            "category": None,
        }

    def test_admin_has_no_ownership_bypass_permissions_are_role_only(self) -> None:
        # Admin may create records, but ownership is enforced by tools themselves.
        decision = evaluate_tool_call(
            tool_name="create_record",
            raw_arguments={"title": "Admin record"},
            user_role=Role.ADMIN,
            registry_row=registry_row("create_record"),
        )
        assert decision.outcome == PolicyOutcome.ALLOW

    def test_delete_requires_approval_when_enabled(self) -> None:
        decision = evaluate_tool_call(
            tool_name="delete_record",
            raw_arguments={"record_id": 7},
            user_role=Role.OPERATOR,
            registry_row=registry_row("delete_record", enabled=True),
        )
        assert decision.outcome == PolicyOutcome.REQUIRE_APPROVAL
        assert decision.code == "APPROVAL_REQUIRED"
        assert decision.risk_level == RiskLevel.HIGH
        assert decision.approval_required is True
        assert decision.validated_arguments == {"record_id": 7}

    def test_delete_is_disabled_by_default(self) -> None:
        decision = evaluate_tool_call(
            tool_name="delete_record",
            raw_arguments={"record_id": 7},
            user_role=Role.ADMIN,
            registry_row=registry_row("delete_record"),
        )
        assert decision.outcome == PolicyOutcome.BLOCK
        assert decision.code == "TOOL_DISABLED"

    def test_viewer_delete_is_permission_denied_even_if_enabled(self) -> None:
        decision = evaluate_tool_call(
            tool_name="delete_record",
            raw_arguments={"record_id": 7},
            user_role=Role.VIEWER,
            registry_row=registry_row("delete_record", enabled=True),
        )
        assert decision.outcome == PolicyOutcome.BLOCK
        assert decision.code == "PERMISSION_DENIED"

    def test_unknown_and_unregistered_tools_block(self) -> None:
        unknown = evaluate_tool_call(
            tool_name="run_shell",
            raw_arguments={"cmd": "whoami"},
            user_role=Role.ADMIN,
            registry_row=None,
        )
        assert unknown.outcome == PolicyOutcome.BLOCK
        assert unknown.code == "UNKNOWN_TOOL"

        unregistered = evaluate_tool_call(
            tool_name="search_records",
            raw_arguments={},
            user_role=Role.VIEWER,
            registry_row=None,
        )
        assert unregistered.outcome == PolicyOutcome.BLOCK
        assert unregistered.code == "TOOL_NOT_REGISTERED"

    @pytest.mark.parametrize(
        "overrides",
        [
            {"risk_level": RiskLevel.LOW},
            {"required_permission": "records:read"},
            {"tool_name": "something_else"},
        ],
    )
    def test_registry_mismatch_fails_closed(self, overrides: dict[str, object]) -> None:
        row = registry_row("delete_record", enabled=True)
        true_name = row.tool_name
        for key, value in overrides.items():
            setattr(row, key, value)
        if "tool_name" in overrides:
            row.tool_name = true_name  # spec name must match; mismatch via risk/permission below
            row.risk_level = RiskLevel.MEDIUM
        decision = evaluate_tool_call(
            tool_name="delete_record",
            raw_arguments={"record_id": 1},
            user_role=Role.ADMIN,
            registry_row=row,
        )
        assert decision.outcome == PolicyOutcome.BLOCK
        assert decision.code == "TOOL_POLICY_MISMATCH"

    @pytest.mark.parametrize(
        ("tool_name", "arguments"),
        [
            ("create_record", {"title": "ok", "owner_id": 99}),
            ("create_record", {"title": ""}),
            ("create_record", {"title": "x" * 1000}),
            ("create_record", {"title": "ok", "content": "c" * 200001}),
            ("update_record", {"record_id": 1}),
            ("update_record", {"record_id": 0, "title": "t"}),
            ("update_record", {"record_id": "1; DROP TABLE records", "title": "t"}),
            ("delete_record", {"record_id": -1}),
            ("delete_record", {}),
            ("search_records", {"query": "q", "limit": 1000}),
            ("search_knowledge", {"query": ""}),
            ("get_record_details", {"record_id": True}),
        ],
    )
    def test_argument_schema_violations_block(self, tool_name: str, arguments: dict[str, object]) -> None:
        decision = evaluate_tool_call(
            tool_name=tool_name,
            raw_arguments=arguments,
            user_role=Role.ADMIN,
            registry_row=registry_row(tool_name, enabled=True),
        )
        assert decision.outcome == PolicyOutcome.BLOCK
        assert decision.code == "INVALID_TOOL_ARGUMENTS"

    def test_non_dict_arguments_block(self) -> None:
        for raw in (None, [], "title=foo", 7):
            decision = evaluate_tool_call(
                tool_name="create_record",
                raw_arguments=raw,
                user_role=Role.ADMIN,
                registry_row=registry_row("create_record"),
            )
            assert decision.outcome == PolicyOutcome.BLOCK
            assert decision.code == "INVALID_TOOL_ARGUMENTS"

    def test_unknown_role_is_denied(self) -> None:
        decision = evaluate_tool_call(
            tool_name="search_records",
            raw_arguments={},
            user_role="SUPERUSER",
            registry_row=registry_row("search_records"),
        )
        assert decision.outcome == PolicyOutcome.BLOCK
        assert decision.code == "PERMISSION_DENIED"

    def test_validation_errors_do_not_echo_submitted_secrets(self) -> None:
        secret = "super-secret-value-should-not-appear"
        decision = evaluate_tool_call(
            tool_name="create_record",
            raw_arguments={"title": "T", "password": secret},
            user_role=Role.ADMIN,
            registry_row=registry_row("create_record"),
        )
        assert decision.code == "INVALID_TOOL_ARGUMENTS"
        assert secret not in str(decision.validation_errors)


class TestRiskAndCriticalTools:
    def test_every_registered_tool_is_policy_evaluable(self) -> None:
        for spec in all_tool_specs():
            assert spec.permission in Permission
            assert spec.risk_level in RiskLevel
        assert get_tool("delete_record").spec().requires_approval is True  # type: ignore[union-attr]
        assert get_tool("delete_record").spec().default_enabled is False  # type: ignore[union-attr]

    def test_risk_ranking_fails_closed(self) -> None:
        assert risk_rank("low") < risk_rank("medium") < risk_rank("high") < risk_rank("critical")
        assert risk_rank("nonsense") == risk_rank(RiskLevel.CRITICAL)
        assert max_risk(RiskLevel.LOW, "MEDIUM") == RiskLevel.MEDIUM
        assert max_risk("HIGH", "unknown") == RiskLevel.CRITICAL

    def test_critical_tool_is_blocked(self, monkeypatch: pytest.MonkeyPatch) -> None:
        class DangerousArgs(ToolArguments):
            pass

        class FakeCriticalTool(BaseTool):
            name = "fake_critical"
            description = "for tests"
            args_model = DangerousArgs
            permission = Permission.RECORDS_READ
            risk_level = RiskLevel.CRITICAL
            category = ToolCategory.DELETE

            def run(self, ctx, args):  # type: ignore[no-untyped-def,override]
                return {}

        fake = FakeCriticalTool()
        monkeypatch.setattr(policy_engine, "get_tool", lambda name: fake if name == fake.name else None)
        row = ToolRegistry(
            tool_name=fake.name,
            description=fake.description,
            required_permission=fake.permission.value,
            risk_level=RiskLevel.CRITICAL,
            is_enabled=True,
        )
        decision = evaluate_tool_call(
            tool_name="fake_critical",
            raw_arguments={},
            user_role=Role.ADMIN,
            registry_row=row,
        )
        assert decision.outcome == PolicyOutcome.BLOCK
        assert decision.code == "ACTION_RISK_BLOCKED"
        assert classify_tool_risk(fake.spec()) == RiskLevel.CRITICAL

    def test_high_risk_tool_requires_approval_even_without_flag(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        class MediumArgs(ToolArguments):
            record_id: int = 1

        class FakeHighTool(BaseTool):
            name = "fake_high"
            description = "for tests"
            args_model = MediumArgs
            permission = Permission.RECORDS_UPDATE
            risk_level = RiskLevel.HIGH
            category = ToolCategory.UPDATE
            requires_approval = False

            def run(self, ctx, args):  # type: ignore[no-untyped-def,override]
                return {}

        fake = FakeHighTool()
        monkeypatch.setattr(policy_engine, "get_tool", lambda name: fake if name == fake.name else None)
        row = ToolRegistry(
            tool_name=fake.name,
            description=fake.description,
            required_permission=fake.permission.value,
            risk_level=RiskLevel.HIGH,
            is_enabled=True,
        )
        decision = evaluate_tool_call(
            tool_name="fake_high",
            raw_arguments={"record_id": 3},
            user_role=Role.OPERATOR,
            registry_row=row,
        )
        assert decision.outcome == PolicyOutcome.REQUIRE_APPROVAL


class TestPayloadHashing:
    def test_hash_is_deterministic_and_order_independent(self) -> None:
        first = build_action_payload("delete_record", {"record_id": 1})
        second = {"arguments": {"record_id": 1}, "tool_name": "delete_record"}
        assert payload_hash(first) == payload_hash(second)
        assert len(payload_hash(first)) == 64
        assert recompute_payload_hash(second) == payload_hash(first)

    def test_any_modification_changes_hash(self) -> None:
        original = build_action_payload("delete_record", {"record_id": 1})
        modified = build_action_payload("delete_record", {"record_id": 2})
        assert payload_hash(original) != payload_hash(modified)
        modified_tool = build_action_payload("update_record", {"record_id": 1})
        assert payload_hash(original) != payload_hash(modified_tool)

    def test_target_resource_labels(self) -> None:
        assert target_resource_for("delete_record", {"record_id": 4}) == "record:4"
        assert target_resource_for("create_record", {"title": "x"}) == "records:own"
        assert target_resource_for("search_knowledge", {"query": "x"}) == "knowledge"
