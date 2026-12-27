"""LLM provider interface with local Ollama and Google Gemini implementations.

System prompts are built separately. This module only turns messages into a
validated AgentDecision. Tests use a deterministic fake provider instead.
"""

from __future__ import annotations

import logging
from typing import Any, Protocol

from langchain_core.exceptions import OutputParserException
from langchain_core.messages import BaseMessage
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_ollama import ChatOllama
from pydantic import ValidationError

from app.agents.schemas import AgentDecision
from app.core.config import Settings

logger = logging.getLogger("aegentix.llm")

_UNAVAILABLE_MESSAGE = "The AI model is currently unavailable. Please try again."
_INVALID_OUTPUT_MESSAGE = (
    "The AI model returned a response that could not be used, so no action was taken. "
    "Please rephrase your request and try again."
)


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


class _StructuredLLMProvider:
    """Shared LangChain structured-output handling and safe failure mapping."""

    def _build_model(self) -> Any:  # pragma: no cover - implemented by subclasses
        raise NotImplementedError

    def decide(self, messages: list[BaseMessage]) -> AgentDecision:
        try:
            model = self._build_model()
            structured = model.with_structured_output(AgentDecision, method="json_schema")
            raw = structured.invoke(messages)
            if isinstance(raw, AgentDecision):
                return raw
            if isinstance(raw, dict):
                return AgentDecision.model_validate(raw)
            raise LLMProviderError(_INVALID_OUTPUT_MESSAGE, code="LLM_INVALID_OUTPUT")
        except LLMProviderError:
            raise
        except (OutputParserException, ValidationError) as exc:
            # The model was reachable but its output was empty, truncated,
            # malformed or violated the AgentDecision schema.
            logger.warning("LLM provider returned invalid output: %s", type(exc).__name__)
            raise LLMProviderError(_INVALID_OUTPUT_MESSAGE, code="LLM_INVALID_OUTPUT") from exc
        except Exception as exc:  # connection, timeout or other transport errors
            logger.warning("LLM provider failure: %s", type(exc).__name__)
            raise LLMProviderError(_UNAVAILABLE_MESSAGE) from exc


class OllamaLLMProvider(_StructuredLLMProvider):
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


class GeminiLLMProvider(_StructuredLLMProvider):
    """Google Gemini API chat model using LangChain structured output."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def _build_model(self) -> ChatGoogleGenerativeAI:
        settings = self._settings
        api_key = settings.gemini_api_key
        if api_key is None:
            raise LLMProviderError(_UNAVAILABLE_MESSAGE)
        return ChatGoogleGenerativeAI(
            model=settings.gemini_model,
            api_key=api_key,
            temperature=settings.llm_temperature,
            max_tokens=settings.llm_max_tokens,
            request_timeout=settings.llm_timeout_seconds,
            max_retries=2,
            vertexai=False,
        )


def build_llm_provider(settings: Settings) -> LLMProvider:
    """Construct the configured provider: local Ollama or Google Gemini."""
    if settings.llm_provider == "gemini":
        return GeminiLLMProvider(settings)
    if settings.llm_provider == "ollama":
        return OllamaLLMProvider(settings)
    raise ValueError(f"Unsupported LLM_PROVIDER: {settings.llm_provider}")
