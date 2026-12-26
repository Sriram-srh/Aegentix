"""LLM provider interface and the local Ollama implementation.

System prompts are built separately. This module only turns messages into a
validated AgentDecision. Tests use a deterministic fake provider instead.
"""

from __future__ import annotations

import logging
from typing import Protocol

from langchain_core.messages import BaseMessage
from langchain_ollama import ChatOllama

from app.agents.schemas import AgentDecision
from app.core.config import Settings

logger = logging.getLogger("aegentix.llm")


class LLMProviderError(Exception):
    """Raised when the model cannot be reached or returns unusable output."""

    def __init__(
        self,
        message: str = "The AI model is currently unavailable. Please try again.",
        *,
        code: str = "LLM_UNAVAILABLE",
    ) -> None:
        self.code = code
        self.message = message
        super().__init__(message)


class LLMProvider(Protocol):
    """Minimal interface required by the LangGraph agent."""

    def decide(self, messages: list[BaseMessage]) -> AgentDecision:  # pragma: no cover - protocol
        ...


class OllamaLLMProvider:
    """Local Ollama chat model using LangChain structured output."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def _build_model(self) -> ChatOllama:
        settings = self._settings
        return ChatOllama(
            model=settings.ollama_model,
            base_url=settings.ollama_base_url,
            temperature=settings.llm_temperature,
            num_predict=settings.llm_max_tokens,
            reasoning=settings.llm_reasoning,
            validate_model_on_init=False,
            # Ollama streams tokens through ChatOllama, so the httpx timeout applies per
            # streamed chunk: it is an idle timeout, not a total turn cap. Total generation
            # is bounded by num_predict (llm_max_tokens).
            client_kwargs={"timeout": settings.llm_timeout_seconds},
        )

    def decide(self, messages: list[BaseMessage]) -> AgentDecision:
        try:
            model = self._build_model()
            structured = model.with_structured_output(AgentDecision, method="json_schema")
            raw = structured.invoke(messages)
            if isinstance(raw, AgentDecision):
                return raw
            if isinstance(raw, dict):
                return AgentDecision.model_validate(raw)
            raise LLMProviderError("The AI model returned an unexpected response.", code="LLM_INVALID_OUTPUT")
        except LLMProviderError:
            raise
        except Exception as exc:  # langchain/httpx/validation errors
            logger.warning("LLM provider failure: %s", type(exc).__name__)
            raise LLMProviderError() from exc


def build_llm_provider(settings: Settings) -> LLMProvider:
    """Construct the configured provider. Ollama is the only MVP provider."""
    return OllamaLLMProvider(settings)
