"""Deterministic fake LLM provider and decision builders for tests."""

from __future__ import annotations

from collections import deque
from collections.abc import Iterable
from typing import Any

from langchain_core.messages import BaseMessage

from app.agents.provider import LLMProviderError
from app.agents.schemas import AgentDecision


def tool_call(
    tool_name: str, arguments: dict[str, Any] | None = None, reason: str | None = None
) -> AgentDecision:
    return AgentDecision(
        type="tool_call",
        tool_name=tool_name,
        arguments={} if arguments is None else arguments,
        reason=reason,
    )


def final(response: str) -> AgentDecision:
    return AgentDecision(type="final", response=response)


class FakeLLMProvider:
    """Queue-driven provider: tests script the exact sequence of model decisions."""

    def __init__(self) -> None:
        self._queue: deque[AgentDecision | Exception] = deque()
        self.calls: list[list[BaseMessage]] = []

    def reset(self) -> None:
        self._queue.clear()
        self.calls.clear()

    def enqueue(self, *items: AgentDecision | Exception) -> None:
        self._queue.extend(items)

    def enqueue_sequence(self, items: Iterable[AgentDecision | Exception]) -> None:
        self._queue.extend(items)

    @property
    def pending(self) -> int:
        return len(self._queue)

    def decide(self, messages: list[BaseMessage]) -> AgentDecision:
        self.calls.append(list(messages))
        if not self._queue:
            raise LLMProviderError(
                "The fake LLM provider has no scripted decision left.", code="LLM_UNAVAILABLE"
            )
        item = self._queue.popleft()
        if isinstance(item, Exception):
            raise item
        return item
