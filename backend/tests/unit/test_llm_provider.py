"""Unit tests for local Ollama provider configuration and failure mapping (no network calls)."""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from langchain_core.exceptions import OutputParserException
from pydantic import ValidationError

from app.agents.provider import LLMProviderError, OllamaLLMProvider, build_llm_provider
from app.agents.schemas import AgentDecision
from app.core.config import Settings


def make_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "jwt_secret_key": "unit-test-secret-0123456789abcdef-0123456789abcdef",
        "environment": "test",
    }
    values.update(overrides)
    return Settings(**values)  # type: ignore[arg-type]


class _StubStructured:
    def __init__(self, outcome: object) -> None:
        self._outcome = outcome

    def invoke(self, messages: list[Any]) -> object:
        if isinstance(self._outcome, BaseException):
            raise self._outcome
        return self._outcome


class _StubModel:
    def __init__(self, outcome: object) -> None:
        self._outcome = outcome

    def with_structured_output(self, schema: object, **kwargs: object) -> _StubStructured:
        return _StubStructured(self._outcome)


def _provider_with_outcome(outcome: object) -> OllamaLLMProvider:
    provider = OllamaLLMProvider(make_settings())
    provider._build_model = lambda: _StubModel(outcome)  # type: ignore[method-assign]
    return provider


class TestOllamaProviderConfig:
    def test_defaults_target_local_qwen3_without_thinking_and_with_headroom(self) -> None:
        settings = make_settings()

        assert settings.llm_provider == "ollama"
        assert settings.ollama_model == "qwen3:4b"
        assert settings.llm_reasoning is False
        assert settings.llm_timeout_seconds == 300.0
        assert settings.llm_max_tokens == 4096

    def test_build_model_wires_settings_without_initial_network_validation(self) -> None:
        settings = make_settings()
        provider = build_llm_provider(settings)
        assert isinstance(provider, OllamaLLMProvider)

        model = provider._build_model()

        assert model.model == "qwen3:4b"
        assert model.base_url == settings.ollama_base_url
        assert model.reasoning is False
        assert model.temperature == 0.0
        assert model.num_predict == 4096
        assert model.client_kwargs == {"timeout": 300.0}

    def test_non_thinking_model_and_explicit_overrides_are_honored(self) -> None:
        settings = make_settings(
            ollama_model="llama3.2:3b",
            llm_reasoning=False,
            llm_timeout_seconds=90.0,
            llm_max_tokens=512,
        )

        model = OllamaLLMProvider(settings)._build_model()

        assert model.model == "llama3.2:3b"
        assert model.reasoning is False
        assert model.num_predict == 512
        assert model.client_kwargs == {"timeout": 90.0}

    def test_thinking_can_be_enabled_explicitly(self) -> None:
        settings = make_settings(llm_reasoning=True, llm_max_tokens=8192)

        model = OllamaLLMProvider(settings)._build_model()

        assert model.reasoning is True
        assert model.num_predict == 8192


class TestOllamaProviderFailures:
    def test_parser_failure_maps_to_invalid_output(self) -> None:
        provider = _provider_with_outcome(
            OutputParserException("Invalid json output: internal parser detail")
        )

        with pytest.raises(LLMProviderError) as caught:
            provider.decide([])

        assert caught.value.code == "LLM_INVALID_OUTPUT"
        assert "could not be used" in caught.value.message
        assert "internal parser detail" not in caught.value.message

    def test_schema_validation_failure_maps_to_invalid_output(self) -> None:
        with pytest.raises(ValidationError) as invalid:
            AgentDecision.model_validate({"type": "final"})
        provider = _provider_with_outcome(invalid.value)

        with pytest.raises(LLMProviderError) as caught:
            provider.decide([])

        assert caught.value.code == "LLM_INVALID_OUTPUT"

    def test_connection_failure_maps_to_unavailable(self) -> None:
        provider = _provider_with_outcome(httpx.ConnectError("connection refused to internal host"))

        with pytest.raises(LLMProviderError) as caught:
            provider.decide([])

        assert caught.value.code == "LLM_UNAVAILABLE"
        assert "internal host" not in caught.value.message

    def test_dict_response_is_validated(self) -> None:
        decision = _provider_with_outcome({"type": "final", "response": "Hello"}).decide([])

        assert isinstance(decision, AgentDecision)
        assert decision.type == "final"
        assert decision.response == "Hello"

    def test_unexpected_response_type_maps_to_invalid_output(self) -> None:
        provider = _provider_with_outcome("not a decision")

        with pytest.raises(LLMProviderError) as caught:
            provider.decide([])

        assert caught.value.code == "LLM_INVALID_OUTPUT"
