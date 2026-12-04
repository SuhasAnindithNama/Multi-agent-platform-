import pytest
from fastapi.testclient import TestClient

from grounded.api import create_app


@pytest.mark.parametrize("path,method", [("/health", "get"), ("/documents", "post"),
                                        ("/ask", "post"), ("/compare", "post"),
                                        ("/runs/00000000-0000-0000-0000-000000000001", "get")])
def test_all_endpoints_require_api_key(path, method, settings, pipeline_factory):
    pipeline, _ = pipeline_factory([])
    with TestClient(create_app(pipeline, settings)) as client:
        response = getattr(client, method)(path)
        assert response.status_code == 401
        assert response.json()["error"] == "Invalid or missing X-API-Key"


def test_upload_ask_trace_readback(settings, pipeline_factory, plan):
    pipeline, _ = pipeline_factory([
        plan, {"claims": [{"claim": "Return within 30 days.", "citations": ["P1"]}]},
        {"supported": True, "reason": "Stated in policy"},
    ])
    with TestClient(create_app(pipeline, settings), headers={"X-API-Key": "mock-api"}) as client:
        assert client.get("/health").json() == {"database": "ok", "vector_store": "ok"}
        upload = client.post("/documents", json={"name": "policy.md", "text": "Return within 30 days."})
        assert upload.status_code == 201
        assert client.post("/documents", json={"name": "policy.md", "text": "Return within 30 days."}).json()["duplicate"]
        result = client.post("/ask", json={"question": "What is the return window?"}).json()
        assert result["status"] == "passed"
        trace = client.get(f'/runs/{result["run_id"]}').json()
        assert trace["run"]["answer"] == result["answer"]
        assert trace["run"]["status"] == "passed"
        assert trace["claim_checks"][0]["verdict"] == "pass"


def test_multipart_and_invalid_input(settings, pipeline_factory):
    pipeline, _ = pipeline_factory([])
    with TestClient(create_app(pipeline, settings), headers={"X-API-Key": "mock-api"}) as client:
        assert client.post("/documents", files={"file": ("a.txt", b"Document text")}).status_code == 201
        assert client.post("/documents", json={"name": "a.pdf", "text": "text"}).status_code == 400
        assert client.post("/ask", json={"question": "a"}).status_code == 400
        same = "00000000-0000-0000-0000-000000000001"
        assert client.post("/compare", json={"question": "Compare policies", "document_a": same,
                                             "document_b": same}).status_code == 400
        assert client.get(f"/runs/{same}").status_code == 404