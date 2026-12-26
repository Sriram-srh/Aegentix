"""Unit tests for local Ollama provider configuration wiring (no network calls)."""

from __future__ import annotations

from app.agents.provider import OllamaLLMProvider, build_llm_provider
from app.core.config import Settings


def make_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "jwt_secret_key": "unit-test-secret-0123456789abcdef-0123456789abcdef",
        "environment": "test",
    }
    values.update(overrides)
    return Settings(**values)  # type: ignore[arg-type]


class TestOllamaProviderConfig:
    def test_defaults_target_local_qwen3_with_reasoning_budget_and_timeout(self) -> None:
        settings = make_settings()

        assert settings.llm_provider == "ollama"
        assert settings.ollama_model == "qwen3:4b"
        assert settings.llm_reasoning is True
        assert settings.llm_timeout_seconds == 300.0
        assert settings.llm_max_tokens == 2048

    def test_build_model_wires_settings_without_initial_network_validation(self) -> None:
        settings = make_settings()
        provider = build_llm_provider(settings)
        assert isinstance(provider, OllamaLLMProvider)

        model = provider._build_model()

        assert model.model == "qwen3:4b"
        assert model.base_url == settings.ollama_base_url
        assert model.reasoning is True
        assert model.temperature == 0.0
        assert model.num_predict == 2048
        assert model.client_kwargs == {"timeout": 300.0}

    def test_non_thinking_model_can_disable_reasoning(self) -> None:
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
