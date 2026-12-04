from collections import deque

import pytest
from langchain_core.messages import AIMessage
from langchain_core.runnables import RunnableLambda
from sqlalchemy import create_engine

from grounded.config import Settings
from grounded.models import LangChainModels
from grounded.pipeline import Pipeline
from grounded.traces import Base, TraceStore
from grounded.vectors import VectorStore


class FakeLLM:
    """Mock only the model boundary; the real LangChain parsing/retry code still runs."""
    def __init__(self, outputs):
        self.outputs = deque(outputs)
        self.calls = []

    def with_structured_output(self, schema, include_raw=False):
        assert include_raw

        def invoke(prompt):
            self.calls.append((schema.__name__, prompt.to_messages()))
            if not self.outputs:
                raise AssertionError("Unexpected extra model call")
            output = self.outputs.popleft()
            if isinstance(output, Exception):
                raise output
            return {"parsed": output, "raw": AIMessage(
                content="", usage_metadata={"input_tokens": 10, "output_tokens": 5,
                                            "total_tokens": 15}), "parsing_error": None}
        return RunnableLambda(invoke)


class FakeEmbeddings:
    """Deterministic vectors; Chroma itself is real and persisted in each temporary directory."""
    def embed_documents(self, texts):
        return [[1.0, 0.0, 0.0] for _ in texts]

    def embed_query(self, text):
        return [1.0, 0.0, 0.0]


@pytest.fixture
def settings(tmp_path):
    return Settings("mock-anthropic", "claude-haiku-4-5", "mock-google", "mock-api",
                    "postgresql+psycopg://unused", str(tmp_path / "chroma"))


@pytest.fixture
def traces(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'traces.sqlite'}")
    Base.metadata.create_all(engine)
    store = TraceStore("unused", engine=engine)
    yield store
    engine.dispose()


@pytest.fixture
def vectors(settings):
    return VectorStore(settings, FakeEmbeddings())


@pytest.fixture
def pipeline_factory(settings, traces, vectors):
    def build(outputs):
        llm = FakeLLM(outputs)
        pipeline = Pipeline(settings, LangChainModels(settings, llm), vectors, traces)
        return pipeline, llm
    return build


@pytest.fixture
def plan():
    return {"answerable": True, "reason": "Document question", "sub_questions": ["return window"]}