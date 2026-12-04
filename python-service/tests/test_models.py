import pytest

from grounded.config import ConfigError, Settings
from grounded.models import LangChainModels
from grounded.schemas import Plan
from conftest import FakeLLM

ENV = {"ANTHROPIC_API_KEY": "mock", "ANTHROPIC_MODEL": "claude-haiku-4-5",
       "GOOGLE_API_KEY": "mock", "GROUNDED_API_KEY": "mock",
       "DATABASE_URL": "postgresql+psycopg://unused", "CHROMA_DIR": "/tmp/mock"}


@pytest.mark.parametrize("name", ["ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "GOOGLE_API_KEY"])
def test_required_model_configuration_fails_clearly(name):
    with pytest.raises(ConfigError, match=name):
        Settings.from_env({key: value for key, value in ENV.items() if key != name})


def test_no_other_provider_fallback():
    with pytest.raises(ConfigError, match="ANTHROPIC_API_KEY"):
        Settings.from_env({**ENV, "ANTHROPIC_API_KEY": "", "OPENAI_API_KEY": "mock"})


def test_database_must_be_postgresql():
    with pytest.raises(ConfigError, match="PostgreSQL"):
        Settings.from_env({**ENV, "DATABASE_URL": "sqlite:///file.db"})


def test_anthropic_client_uses_selected_model(settings):
    # Construct the real client without making a request; confirms configuration/SDK compatibility.
    client = LangChainModels(settings)
    assert client.llm.model == "claude-haiku-4-5"
    assert client.llm.max_retries == 0


def test_one_retry_on_invalid_model_output(settings, plan):
    llm = FakeLLM([{"answerable": "yes"}, plan])
    result = LangChainModels(settings, llm).call("Planner", "Plan", {}, Plan)
    assert result.out.answerable is True
    assert len(llm.calls) == 2
    assert "last output did not match" in llm.calls[1][1][-1].content
    assert result.tokens_in == 20
    assert result.tokens_out == 10


def test_invalid_model_output_twice_stops(settings):
    llm = FakeLLM([{}, {}, {}])
    with pytest.raises(ValueError, match="invalid structured output twice"):
        LangChainModels(settings, llm).call("Planner", "Plan", {}, Plan)
    assert len(llm.calls) == 2
    assert len(llm.outputs) == 1


def test_provider_error_is_not_schema_retry(settings):
    llm = FakeLLM([RuntimeError("provider unavailable")])
    with pytest.raises(RuntimeError, match="provider unavailable"):
        LangChainModels(settings, llm).call("Planner", "Plan", {}, Plan)
    assert len(llm.calls) == 1