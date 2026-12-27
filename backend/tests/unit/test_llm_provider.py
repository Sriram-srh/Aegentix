"""Unit tests for Ollama and Gemini provider configuration and failure mapping (no network calls)."""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from langchain_core.exceptions import OutputParserException
from pydantic import ValidationError

from app.agents.provider import (
    GeminiLLMProvider,
    LLMProviderError,
    OllamaLLMProvider,
    build_llm_provider,
)
from app.agents.schemas import AgentDecision
from app.core.config import Settings

TEST_GEMINI_KEY = "unit-test-gemini-key-0123456789"


def make_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "jwt_secret_key": "unit-test-secret-0123456789abcdef-0123456789abcdef",
        "environment": "test",
        "llm_provider": "ollama",
        "ollama_base_url": "http://127.0.0.1:11434",
        "ollama_model": "qwen3:4b",
        "gemini_api_key": None,
        "gemini_model": "gemini-3.5-flash-lite",
        "llm_timeout_seconds": 300.0,
        "llm_temperature": 0.0,
        "llm_reasoning": False,
        "llm_max_tokens": 4096,
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)  # type: ignore[arg-type]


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


ProviderType = OllamaLLMProvider | GeminiLLMProvider


def _provider_with_outcome(
    outcome: object,
    provider_cls: type[ProviderType] = OllamaLLMProvider,
) -> ProviderType:
    if provider_cls is GeminiLLMProvider:
        settings = make_settings(llm_provider="gemini", gemini_api_key=TEST_GEMINI_KEY)
    else:
        settings = make_settings()
    provider = provider_cls(settings)
    provider._build_model = lambda: _StubModel(outcome)  # type: ignore[method-assign]
    return provider


class TestOllamaProviderConfig:
    def test_defaults_target_local_qwen3_without_thinking_and_with_headroom(self) -> None:
        settings = make_settings()

        assert settings.llm_provider == "ollama"
        assert settings.ollama_model == "qwen3:4b"
        assert settings.llm_model == "qwen3:4b"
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


class TestGeminiProviderConfig:
    def test_defaults_target_gemini_flash_through_api_provider(self) -> None:
        settings = make_settings(
            llm_provider="gemini",
            gemini_api_key=TEST_GEMINI_KEY,
        )

        assert settings.llm_provider == "gemini"
        assert settings.gemini_model == "gemini-3.5-flash-lite"
        assert settings.llm_model == "gemini-3.5-flash-lite"
        assert settings.gemini_api_key is not None
        assert settings.gemini_api_key.get_secret_value() == TEST_GEMINI_KEY

    def test_build_provider_wires_settings_and_hides_api_key(self) -> None:
        settings = make_settings(
            llm_provider="gemini",
            gemini_api_key=f"  {TEST_GEMINI_KEY}  ",
        )
        provider = build_llm_provider(settings)
        assert isinstance(provider, GeminiLLMProvider)

        model = provider._build_model()

        assert model.model == "gemini-3.5-flash-lite"
        assert model.temperature == 0.0
        assert model.max_output_tokens == 4096
        assert model.timeout == 300.0
        assert model.max_retries == 2
        assert model.vertexai is False
        assert model.google_api_key.get_secret_value() == TEST_GEMINI_KEY
        assert TEST_GEMINI_KEY not in repr(settings)
        assert TEST_GEMINI_KEY not in repr(model)
        assert TEST_GEMINI_KEY not in str(model.google_api_key)

    def test_explicit_overrides_are_honored(self) -> None:
        settings = make_settings(
            llm_provider="gemini",
            gemini_api_key=TEST_GEMINI_KEY,
            gemini_model="gemini-3.5-flash",
            llm_temperature=0.2,
            llm_timeout_seconds=90.0,
            llm_max_tokens=512,
        )

        model = GeminiLLMProvider(settings)._build_model()

        assert model.model == "gemini-3.5-flash"
        assert model.temperature == 0.2
        assert model.timeout == 90.0
        assert model.max_output_tokens == 512

    @pytest.mark.parametrize("api_key", [None, "", "   "])
    def test_gemini_provider_requires_non_empty_api_key(self, api_key: str | None) -> None:
        with pytest.raises(ValidationError, match="GEMINI_API_KEY"):
            make_settings(llm_provider="gemini", gemini_api_key=api_key)

    def test_gemini_api_key_is_not_required_for_ollama(self) -> None:
        settings = make_settings(llm_provider="ollama", gemini_api_key=None)

        assert isinstance(build_llm_provider(settings), OllamaLLMProvider)


@pytest.mark.parametrize(
    "provider_cls",
    [OllamaLLMProvider, GeminiLLMProvider],
    ids=["ollama", "gemini"],
)
class TestProviderFailures:
    def test_parser_failure_maps_to_invalid_output(self, provider_cls: type[ProviderType]) -> None:
        provider = _provider_with_outcome(
            OutputParserException("Invalid json output: internal parser detail"),
            provider_cls,
        )

        with pytest.raises(LLMProviderError) as caught:
            provider.decide([])

        assert caught.value.code == "LLM_INVALID_OUTPUT"
        assert "could not be used" in caught.value.message
        assert "internal parser detail" not in caught.value.message

    def test_schema_validation_failure_maps_to_invalid_output(self, provider_cls: type[ProviderType]) -> None:
        with pytest.raises(ValidationError) as invalid:
            AgentDecision.model_validate({"type": "final"})
        provider = _provider_with_outcome(invalid.value, provider_cls)

        with pytest.raises(LLMProviderError) as caught:
            provider.decide([])

        assert caught.value.code == "LLM_INVALID_OUTPUT"

    def test_connection_failure_maps_to_unavailable(self, provider_cls: type[ProviderType]) -> None:
        provider = _provider_with_outcome(
            httpx.ConnectError("connection refused to internal host"),
            provider_cls,
        )

        with pytest.raises(LLMProviderError) as caught:
            provider.decide([])

        assert caught.value.code == "LLM_UNAVAILABLE"
        assert "internal host" not in caught.value.message

    def test_dict_response_is_validated(self, provider_cls: type[ProviderType]) -> None:
        decision = _provider_with_outcome(
            {"type": "final", "response": "Hello"},
            provider_cls,
        ).decide([])

        assert isinstance(decision, AgentDecision)
        assert decision.type == "final"
        assert decision.response == "Hello"

    def test_unexpected_response_type_maps_to_invalid_output(self, provider_cls: type[ProviderType]) -> None:
        provider = _provider_with_outcome("not a decision", provider_cls)

        with pytest.raises(LLMProviderError) as caught:
            provider.decide([])

        assert caught.value.code == "LLM_INVALID_OUTPUT"
