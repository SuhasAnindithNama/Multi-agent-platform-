import json
import subprocess
import sys

from grounded.vectors import VectorStore
from conftest import FakeEmbeddings


def test_ask_pipeline_returns_exact_stored_quotes_and_trace(pipeline_factory, vectors, plan):
    source = "Returns are accepted within 30 days."
    vectors.ingest("policy.md", source)
    pipeline, llm = pipeline_factory([
        plan, {"claims": [{"claim": "The return window is 30 days.", "citations": ["P1"]}]},
        {"supported": True, "reason": "Directly stated"},
    ])
    result = pipeline.run("What is the return window?")
    assert result["status"] == "passed"
    assert result["answer"][0]["citations"][0]["quote"] == source
    trace = pipeline.traces.get(result["run_id"])
    assert trace["run"]["provider"] == "anthropic"
    assert trace["run"]["model"] == "claude-haiku-4-5"
    assert [step["agent"] for step in trace["steps"]] == [
        "Planner", "Retriever", "Answerer", "Verifier (code)", "Verifier"]
    assert trace["claim_checks"][0]["verdict"] == "pass"
    assert len(llm.calls) == 3


def test_compare_rejects_unretrieved_citation_without_model_check(pipeline_factory, vectors, plan):
    a = vectors.ingest("a.md", "Return within 30 days.")["document_id"]
    b = vectors.ingest("b.md", "Return within 45 days.")["document_id"]
    draft = {"agreements": [], "differences": [
        {"claim": "The return windows differ.", "citations": ["P1", "P99"]}]}
    pipeline, llm = pipeline_factory([plan, draft, draft])
    result = pipeline.run("Compare return windows", "compare", [a, b])
    assert result["status"] == "insufficient_evidence"
    assert result["answer"] == {"agreements": [], "differences": []}
    assert [name for name, _ in llm.calls] == ["Plan", "CompareDraft", "CompareDraft"]
    checks = pipeline.traces.get(result["run_id"])["claim_checks"]
    assert {check["attempt"] for check in checks} == {1, 2}
    assert all(check["verdict"] == "fail" for check in checks)


def test_answerer_gets_one_retry_with_reasons(pipeline_factory, vectors, plan):
    vectors.ingest("policy.md", "Return within 30 days.")
    pipeline, llm = pipeline_factory([
        plan, {"claims": [{"claim": "Unsupported", "citations": []}]},
        {"claims": [{"claim": "Return within 30 days.", "citations": ["P1"]}]},
        {"supported": True, "reason": "Supported"},
    ])
    result = pipeline.run("What is the return window?")
    assert result["status"] == "passed"
    assert "Claim cites no passage" in llm.calls[2][1][1].content
    assert len([name for name, _ in llm.calls if name == "AskDraft"]) == 2


def test_only_passing_claims_survive_after_retry(pipeline_factory, vectors, plan):
    vectors.ingest("policy.md", "Returns take 30 days.")
    draft = {"claims": [{"claim": "Returns take 30 days.", "citations": ["P1"]},
                        {"claim": "There is a lifetime warranty.", "citations": ["P1"]}]}
    good = {"supported": True, "reason": "Stated"}
    bad = {"supported": False, "reason": "Not in passage"}
    pipeline, llm = pipeline_factory([plan, draft, good, bad, draft, good, bad])
    result = pipeline.run("What are the policies?")
    assert result["status"] == "insufficient_evidence"
    assert [c["claim"] for c in result["answer"]] == ["Returns take 30 days."]
    assert len([name for name, _ in llm.calls if name == "Verdict"]) == 4


def test_compare_uses_unique_labels_and_both_stored_documents(pipeline_factory, vectors, plan):
    a = vectors.ingest("a.md", "Return within 30 days.")["document_id"]
    b = vectors.ingest("b.md", "Return within 45 days.")["document_id"]
    pipeline, _ = pipeline_factory([
        plan, {"agreements": [], "differences": [
            {"claim": "A allows 30 days and B allows 45 days.", "citations": ["P1", "P2"]}]},
        {"supported": True, "reason": "Both policies state these windows"},
    ])
    result = pipeline.run("Compare return windows", "compare", [a, b])
    assert result["status"] == "passed"
    citations = result["answer"]["differences"][0]["citations"]
    assert {c["document"] for c in citations} == {"a.md", "b.md"}
    assert {c["quote"] for c in citations} == {"Return within 30 days.", "Return within 45 days."}


def test_no_passages_stops_before_answerer(pipeline_factory, plan):
    pipeline, llm = pipeline_factory([plan])
    result = pipeline.run("What is the return policy?")
    assert result["status"] == "insufficient_evidence"
    assert result["answer"] == []
    assert len(llm.calls) == 1


def test_agent_failure_is_saved_in_trace(pipeline_factory):
    pipeline, _ = pipeline_factory([RuntimeError("provider unavailable")])
    result = pipeline.run("What is the return policy?")
    assert result["status"] == "error"
    trace = pipeline.traces.get(result["run_id"])
    assert trace["steps"][0]["error"] == "provider unavailable"
    assert trace["run"]["finished_at"] is not None


def test_chroma_survives_reopen_and_deduplicates(settings, vectors):
    original = vectors.ingest("policy.md", "Return within 30 days.")
    reopened = VectorStore(settings, FakeEmbeddings())
    duplicate = reopened.ingest("copy.md", "Return within 30 days.")
    assert duplicate == {**original, "duplicate": True}
    assert reopened.search(["return"])[0]["text"] == "Return within 30 days."


def test_chroma_survives_process_restart(tmp_path):
    directory = str(tmp_path / "restart-chroma")
    setup = """
import sys, json
sys.path.insert(0, 'tests')
from conftest import FakeEmbeddings
from grounded.config import Settings
from grounded.vectors import VectorStore
settings = Settings('mock', 'claude-haiku-4-5', 'mock', 'mock',
                    'postgresql+psycopg://unused', sys.argv[1])
store = VectorStore(settings, FakeEmbeddings())
"""
    first = subprocess.run(
        [sys.executable, "-c", setup +
         "print(json.dumps(store.ingest('policy.md', 'Return within 30 days.')))", directory],
        capture_output=True, text=True, check=True,
    )
    second = subprocess.run(
        [sys.executable, "-c", setup + "print(json.dumps(store.search(['return'])))", directory],
        capture_output=True, text=True, check=True,
    )
    document = json.loads(first.stdout)
    passages = json.loads(second.stdout)
    assert passages[0]["document_id"] == document["document_id"]
    assert passages[0]["text"] == "Return within 30 days."


def test_retrieval_top_six_and_distance_threshold(vectors):
    # Write 8 near vectors and one distant vector into real Chroma, without any provider calls.
    vectors.collection.upsert(
        ids=[f"near-{i}" for i in range(8)] + ["far"],
        embeddings=[[1.0, 0.0, 0.0]] * 8 + [[-1.0, 0.0, 0.0]],
        documents=["near"] * 8 + ["far"],
        metadatas=[{"document_id": "a", "document": "a.md"}] * 8 +
                  [{"document_id": "b", "document": "b.md"}],
    )
    assert len(vectors.search(["query"], "a")) == 6
    assert vectors.search(["query"], "b") == []