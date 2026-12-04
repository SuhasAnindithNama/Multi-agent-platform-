import os
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from grounded.api import create_app
from grounded.migrate import migrate
from grounded.models import LangChainModels
from grounded.pipeline import Pipeline
from grounded.traces import TraceStore
from conftest import FakeLLM


def test_postgresql_migration_and_api_trace_persistence(settings, vectors, plan):
    """Opt-in real PostgreSQL test; never run against a production/shared database."""
    url = os.environ.get("PYTHON_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set PYTHON_TEST_DATABASE_URL to a dedicated local *_test database")
    parsed = make_url(url)
    if parsed.host not in ("localhost", "127.0.0.1") or not (parsed.database or "").endswith("_test"):
        pytest.fail("PostgreSQL test requires a dedicated local database ending in _test")
    config = replace(settings, database_url=url)
    migrate(config)
    migrate(config)  # Must not apply the same migration a second time.
    engine = create_engine(url)
    with engine.connect() as connection:
        assert connection.execute(text("SELECT count(*) FROM python_schema_migrations")).scalar() == 1
    engine.dispose()
    traces = TraceStore(url)
    llm = FakeLLM([
        plan, {"claims": [{"claim": "Return within 30 days.", "citations": ["P1"]}]},
        {"supported": True, "reason": "Stated"},
        plan, {"agreements": [], "differences": [
            {"claim": "A allows 30 days; B allows 45 days.", "citations": ["P1", "P2"]}]},
        {"supported": True, "reason": "Stated in both policies"},
    ])
    pipeline = Pipeline(config, LangChainModels(config, llm), vectors, traces)
    with TestClient(create_app(pipeline, config), headers={"X-API-Key": "mock-api"}) as client:
        upload = client.post("/documents", json={"name": "a.md", "text": "Return within 30 days."})
        assert upload.status_code == 201
        a = upload.json()["document_id"]
        ask = client.post("/ask", json={"question": "What is the return window?"}).json()
        assert ask["status"] == "passed"
        b = client.post("/documents", json={"name": "b.md", "text": "Return within 45 days."}).json()["document_id"]
        compare = client.post("/compare", json={"question": "Compare return windows", "document_a": a,
                                               "document_b": b}).json()
        assert compare["status"] == "passed"
        assert len(compare["answer"]["differences"][0]["citations"]) == 2
    # Reopen SQLAlchemy after the app's shutdown, then read real rows back through the API.
    reopened = Pipeline(config, LangChainModels(config, FakeLLM([])), vectors, TraceStore(url))
    with TestClient(create_app(reopened, config), headers={"X-API-Key": "mock-api"}) as client:
        trace = client.get(f'/runs/{compare["run_id"]}').json()
        assert trace["run"]["answer"] == compare["answer"]
        assert trace["run"]["provider"] == "anthropic"
        assert trace["run"]["workflow"] == "compare"
        assert len(trace["claim_checks"]) == 2
        assert client.get("/health").json() == {"database": "ok", "vector_store": "ok"}