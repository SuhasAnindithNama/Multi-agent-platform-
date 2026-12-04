from dataclasses import dataclass

from .schemas import DraftClaim

CHUNK_SIZE = 800
CHUNK_OVERLAP = 100
TOP_K = 6
MAX_DISTANCE = 0.6


@dataclass(frozen=True)
class Chunk:
    text: str
    start: int
    end: int


def chunk_text(text: str, size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[Chunk]:
    if size <= 0 or overlap < 0 or overlap >= size:
        raise ValueError("Chunk size must be positive and overlap must be smaller than size")
    result = []
    pos = 0
    while pos < len(text):
        end = min(pos + size, len(text))
        if end < len(text):
            window = text[pos + size // 2:end]
            for separator in ("\n\n", "\n", " "):
                index = window.rfind(separator)
                if index >= 0:
                    end = pos + size // 2 + index + len(separator)
                    break
        value = text[pos:end].strip()
        if value:
            result.append(Chunk(value, pos, end))
        if end >= len(text):
            break
        pos = max(end - overlap, pos + 1)
    return result


def code_check(claims: list[DraftClaim], labels: set[str]) -> list[dict]:
    verdicts = []
    for index, claim in enumerate(claims):
        unknown = [label for label in claim.citations if label not in labels]
        if not claim.citations:
            ok, reason = False, "Claim cites no passage."
        elif unknown:
            ok, reason = False, "Cites passages that were not retrieved: " + ", ".join(unknown) + "."
        else:
            ok, reason = True, "Citations refer to retrieved passages."
        verdicts.append({"index": index, "ok": ok, "reason": reason})
    return verdicts