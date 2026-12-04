import pytest

from grounded.core import CHUNK_OVERLAP, CHUNK_SIZE, MAX_DISTANCE, TOP_K, chunk_text, code_check
from grounded.schemas import DraftClaim


def test_chunking_800_characters_and_100_overlap():
    chunks = chunk_text("x" * 1800)
    assert CHUNK_SIZE == 800
    assert CHUNK_OVERLAP == 100
    assert [(c.start, c.end) for c in chunks] == [(0, 800), (700, 1500), (1400, 1800)]
    assert chunks[0].text[-100:] == chunks[1].text[:100]


def test_chunking_preserves_content_and_boundaries():
    text = "first paragraph\n\n" * 90
    chunks = chunk_text(text)
    assert chunks[0].end < 800
    assert all(c.text == text[c.start:c.end].strip() for c in chunks)
    assert chunks[-1].end == len(text)
    assert all(len(c.text) <= 800 for c in chunks)


def test_blank_text_produces_no_chunks():
    assert chunk_text(" \n\t ") == []


@pytest.mark.parametrize("size,overlap", [(0, 0), (800, 800), (800, -1)])
def test_invalid_chunk_settings_fail(size, overlap):
    with pytest.raises(ValueError):
        chunk_text("abc", size, overlap)


def test_uncited_claim_is_rejected():
    result = code_check([DraftClaim(claim="Claim", citations=[])], {"P1"})
    assert result == [{"index": 0, "ok": False, "reason": "Claim cites no passage."}]


def test_unretrieved_citation_is_rejected_even_with_valid_citation():
    result = code_check([DraftClaim(claim="Claim", citations=["P1", "P99"])], {"P1"})
    assert result[0]["ok"] is False
    assert "P99" in result[0]["reason"]


def test_retrieved_labels_are_accepted():
    assert code_check([DraftClaim(claim="Claim", citations=["P1", "P2"])],
                      {"P1", "P2"})[0]["ok"] is True


def test_retrieval_limits():
    assert TOP_K == 6
    assert MAX_DISTANCE == 0.6