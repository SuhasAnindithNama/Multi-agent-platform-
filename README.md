# Grounded Answers — multi-agent, cited answers over your documents

Built December 2026 with AI coding assistance.

Upload `.md`/`.txt` files, ask a question, and get an answer only if every claim cites a passage that was actually retrieved and verified.

## Agents (fixed order, plain TypeScript orchestrator)
1. **Planner** — decides if the question is answerable from documents; 1–3 sub-questions.
2. **Retriever** — top 6 passages per sub-question by vector search (no model call); distance threshold drops irrelevant passages.
3. **Answerer** — claims citing passage labels only.
4. **Verifier** — code check (no/unknown citations), then a model check per claim. One Answerer retry with reasons; otherwise `insufficient_evidence` with only the passing claims. Quotes are copied from stored text by code.

## Stores
Lovable Cloud Postgres: `documents`, `chunks` (text + pgvector embedding), `runs`, `run_steps` (latency, tokens), `claim_checks`. Chunks ≈800 chars, 100 overlap.

## API (header `X-API-Key: $GROUNDED_API_KEY`)
| Method | Path | Returns |
|---|---|---|
| POST | /api/public/documents | `{document_id, chunk_count}` (JSON `{name,text}` or multipart `file`) |
| POST | /api/public/ask | `{run_id, status, answer, reason?}` |
| GET | /api/public/runs/{id} | run, steps, claim checks |
| GET | /api/public/health | status per dependency |

## Test set
`BASE_URL=... GROUNDED_API_KEY=... bun eval/run.ts` — 10 questions over `eval/docs`.

## Differences from the original design
Runs on TanStack Start + Lovable Cloud instead of FastAPI/Docker; pgvector instead of ChromaDB; one model provider (OpenAI via Lovable AI) with Gemini embeddings instead of OpenAI + Anthropic; no LangChain. Includes a signed-in web UI.
