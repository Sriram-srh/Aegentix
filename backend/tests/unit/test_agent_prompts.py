"""Unit tests for agent prompt construction (no network calls)."""

from __future__ import annotations

from langchain_core.messages import HumanMessage, SystemMessage

from app.agents.graph import _describe_tool_arguments
from app.agents.prompts import AGENT_SYSTEM_PROMPT, build_agent_messages
from app.tools.registry import get_tool


def _build(steps: list[dict[str, object]]) -> list[SystemMessage | HumanMessage]:
    return build_agent_messages(
        user_request="What does the knowledge base say about human approval?",
        role="ADMIN",
        iteration=1,
        max_iterations=6,
        tools=[{"name": "search_knowledge", "description": "Search shared knowledge"}],
        history=[],
        steps=steps,
    )


def test_initial_turn_has_no_tool_status_note() -> None:
    messages = _build([])

    assert isinstance(messages[0], SystemMessage)
    assert isinstance(messages[1], HumanMessage)
    assert "TOOL STATUS" not in str(messages[0].content)
    assert str(messages[1].content).startswith("INPUT_JSON:\n")


def test_latest_failed_tool_result_adds_actionable_failure_note() -> None:
    steps = [
        {"type": "tool_call", "tool_name": "search_records", "arguments": {"limit": 100}},
        {
            "type": "tool_result",
            "tool_name": "search_records",
            "success": False,
            "executed": False,
            "error_code": "INVALID_TOOL_ARGUMENTS",
            "validation_errors": [{"loc": ["limit"], "msg": "Input should be less than or equal to 20"}],
        },
    ]
    messages = _build(steps)

    system = str(messages[0].content)
    human = str(messages[1].content)
    assert "TOOL STATUS: the previous tool call was rejected before execution" in system
    assert "make one corrected call" in system
    assert human.startswith("TOOL STATUS: the previous tool call was rejected before execution")
    assert '"error_code": "INVALID_TOOL_ARGUMENTS"' in human


def test_not_found_failure_note_forbids_retrying_the_same_id() -> None:
    steps = [
        {"type": "tool_call", "tool_name": "get_record_details", "arguments": {"record_id": 101}},
        {
            "type": "tool_result",
            "tool_name": "get_record_details",
            "success": False,
            "error_code": "RECORD_NOT_FOUND",
        },
    ]
    messages = _build(steps)

    system = str(messages[0].content)
    assert "Do not retry the same record ID" in system
    assert "TOOL STATUS: the previous tool call failed because the record was not found" in (
        str(messages[1].content)
    )


def test_argument_summary_exposes_bounds_defaults_and_required_fields() -> None:
    search = _describe_tool_arguments(get_tool("search_records"))
    assert search == {
        "query": "string, optional, max length 200",
        "category": "string, optional, max length 100",
        "limit": "integer, optional, 1-20, default 10",
    }

    knowledge = _describe_tool_arguments(get_tool("search_knowledge"))
    assert knowledge["query"] == "string, required, length 1-200"
    assert knowledge["limit"] == "integer, optional, 1-10, default 5"

    details = _describe_tool_arguments(get_tool("get_record_details"))
    assert details == {"record_id": "integer, required, > 0"}

    create = _describe_tool_arguments(get_tool("create_record"))
    assert create["title"] == "string, required, length 1-500"
    assert create["content"] == 'string, optional, max length 200000, default ""'
    assert create["category"] == 'string, optional, length 1-200, default "general"'

    update = _describe_tool_arguments(get_tool("update_record"))
    assert update["title"] == "string, optional, length 1-500"


def test_system_prompt_contains_schema_and_record_id_guards() -> None:
    assert "search_records.limit is 1-20 with default 10" in AGENT_SYSTEM_PROMPT
    assert "Never invent or guess a record_id" in AGENT_SYSTEM_PROMPT
    assert "omit optional keys you do not need" in AGENT_SYSTEM_PROMPT.lower()


def test_successful_tool_result_adds_stop_rule_to_both_messages() -> None:
    steps = [
        {"type": "tool_call", "tool_name": "search_knowledge", "arguments": {"query": "approval"}},
        {
            "type": "tool_result",
            "tool_name": "search_knowledge",
            "success": True,
            "result": {"articles": [{"title": "Human approval workflow"}], "count": 1},
        },
    ]
    messages = _build(steps)

    assert "TOOL STATUS" in str(messages[0].content)
    assert "Never repeat a tool call with the same arguments" in str(messages[0].content)
    human = str(messages[1].content)
    assert human.startswith("TOOL STATUS: completed_steps already contains a successful tool result")
    assert "INPUT_JSON:\n" in human
    assert "Human approval workflow" in human


def test_failed_or_missing_tool_result_does_not_trigger_stop_rule() -> None:
    steps = [
        {
            "type": "tool_result",
            "tool_name": "search_knowledge",
            "success": False,
            "error_code": "TOOL_FAILED",
        },
        {"type": "tool_call", "tool_name": "search_knowledge", "arguments": {"query": "approval"}},
    ]
    messages = _build(steps)

    assert "TOOL STATUS" not in str(messages[0].content)
    assert str(messages[1].content).startswith("INPUT_JSON:\n")
