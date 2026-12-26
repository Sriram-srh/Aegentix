"""Unit tests for agent prompt construction (no network calls)."""

from __future__ import annotations

from langchain_core.messages import HumanMessage, SystemMessage

from app.agents.prompts import build_agent_messages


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
