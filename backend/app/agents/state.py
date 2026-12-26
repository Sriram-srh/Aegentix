"""LangGraph state for one agent execution (one thread per execution)."""

from __future__ import annotations

from typing import Any, TypedDict


class AgentState(TypedDict, total=False):
    """JSON-serializable state persisted by the checkpointer.

    Only execution-scoped identifiers live here. Trusted identity (user id/role)
    is always re-read from the database by backend code before executing tools.
    """

    execution_id: int
    session_id: int
    user_id: int
    user_role: str
    user_request: str
    history: list[dict[str, str]]

    iteration: int
    # Bounded one-shot retry after a recoverable validation/not-found failure.
    recovery_attempts: int
    # In-progress LLM proposal for the current iteration.
    proposed_tool: dict[str, Any] | None
    # Deterministic policy outcome for the proposal.
    policy_outcome: str | None
    policy_code: str | None
    policy_message: str | None
    validated_arguments: dict[str, Any] | None
    risk_level: str | None
    required_permission: str | None
    approval_required: bool
    approval_id: int | None
    target_resource: str | None
    approval_reason: str | None
    resume_payload: dict[str, Any] | None
    approval_authorized: bool

    # Transcript entries shown to the LLM and persisted for traceability.
    steps: list[dict[str, Any]]
    last_tool_result: dict[str, Any] | None

    response: str | None
    final_status: str | None
    error_code: str | None
