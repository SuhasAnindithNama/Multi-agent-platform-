# Grounded Answers — multi-agent, cited answers over your documents

**Live app:** https://briefcraft-project-maker.lovable.app

Upload `.md`/`.txt` files, ask a question, and get an answer only if every claim cites a passage that was actually retrieved and verified. A second workflow compares two documents and returns verified agreements and differences.

## Architecture

```mermaid
flowchart LR
    C["Client: web UI or X-API-Key caller"] --> S["TanStack Start server"]
    subgraph S ["TanStack Start server (orchestrator)"]
        P["Planner<br/>sub-questions"] --> R["Retriever<br/>top 6 per sub-question<br/>(per document in compare)"]
        R --> A["Answerer<br/>cited claims, or agreements + differences"]
        A --> V["Verifier<br/>code check, then model check"]
        V -- "one retry with reasons" --> A
    end
    S -- "LLM_PROVIDER=gateway" --> G["Lovable AI Gateway<br/>agents + embeddings"]
    S -- "LLM_PROVIDER=anthropic" --> AN["Anthropic Messages API<br/>agents only"]
    S -- "vector search + traces" --> DB["Postgres + pgvector<br/>documents, chunks, runs, run_steps, claim_checks"]
```

The Verifier is the only path to a returned answer. Quotes in responses are copied from stored chunk text by code, never written by the model.

## Agents (fixed order, plain TypeScript orchestrator)
1. **Planner** decides whether the question is answerable from documents and writes 1–3 sub-questions.
2. **Retriever** finds the top 6 passages per sub-question by vector search (no model call). A distance threshold drops irrelevant passages. In compare, it runs once per document.
3. **Answerer** writes claims citing passage labels only. In compare, it writes `agreements` and `differences`.
4. **Verifier** runs a code check (no citation, or a citation that wasn't retrieved), then a model check per claim. The Answerer gets one retry with the reasons; otherwise the run returns `insufficient_evidence` with only the passing claims.

Both workflows reuse the same Planner, Retriever, Answerer and Verifier functions.

## Model providers
`LLM_PROVIDER=gateway` (default) uses the Lovable AI Gateway. `LLM_PROVIDER=anthropic` calls the Anthropic Messages API directly with `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL`; if either is missing, requests fail with a clear error and do not fall back to the gateway. Both providers use the same JSON contract, the same one retry on invalid JSON, and the same Verifier. Embeddings always use the gateway. Each run records `provider`, `model` and `workflow`.

**Current configuration.** The published app runs with `LLM_PROVIDER=anthropic` and `ANTHROPIC_MODEL=claude-haiku-4-5`; embeddings still use the gateway, so the vectors already stored for uploaded documents stay compatible. A self-hosted container reads the same two settings from its own `.env`, which is why `.env.example` ships pre-filled with them.

## API (header `X-API-Key: $GROUNDED_API_KEY`)
| Method | Path | Returns |
|---|---|---|
| POST | /api/public/documents | `{document_id, chunk_count, duplicate}` (JSON `{name,text}` or multipart `file`) |
| POST | /api/public/ask | `{run_id, status, answer, reason?}` |
| POST | /api/public/compare | `{run_id, status, answer: {agreements, differences}, reason?}` from `{question, document_a, document_b}` |
| GET | /api/public/runs/{id} | run (with provider, model, workflow), steps, claim checks |
| GET | /api/public/health | status per dependency |

## Run on your own server with Docker

The container runs only the web app and API. The database, sign-in and vector search stay in Lovable Cloud, reached over HTTPS with the public URL and publishable key (already filled in `.env.example`). There is no local database.

Two things differ from the Lovable-hosted app, because Lovable-only secrets cannot leave Lovable:
- **AI keys:** bring your own. Agents use Anthropic (`LLM_PROVIDER=anthropic`, `ANTHROPIC_MODEL=claude-haiku-4-5`); embeddings use Google's `gemini-embedding-2` (`EMBED_PROVIDER=google`, `GOOGLE_API_KEY` from Google AI Studio), the same model and 3072-dim size the hosted app stores.
- **Outside API identity:** without the service role key, `/api/public/*` signs in as a normal app account (`GROUNDED_API_USER_EMAIL` / `GROUNDED_API_USER_PASSWORD`) and runs under row-level security. Create that account with Sign up in the app and confirm its email first. Documents uploaded through the Lovable-hosted API belong to a different owner and are not visible to it.

```bash
cp .env.example .env          # fill in the keys and the API account
docker compose up -d --build
curl http://localhost:3000/api/public/health
```

Web users sign in with the same accounts as the hosted app and see the same documents. Confirmation and password-reset emails link to the Lovable-hosted URL.

## Tests
`bun run test` runs vitest: chunking, the citation code check, provider selection, compare citation rejection, and one retry on an invalid model response.

## Eval
`BASE_URL=... GROUNDED_API_KEY=... bun eval/run.ts` runs 15 questions over `eval/docs` (10 answerable, 3 unanswerable, 2 compare). It prints a pass/fail table, writes `eval/results.json` (date, provider, model, per-question results), and regenerates the section below from that file.

The table below is the run recorded in `eval/results.json`: provider `gateway`, model `openai/gpt-6.1-sol`. It has not been re-run since the published app switched to Anthropic `claude-haiku-4-5`, so it does not describe Claude's output.

## Eval results
<!-- EVAL:START -->
Run 2026-12-03T23:47:39.220Z against https://briefcraft-project-maker.lovable.app · provider `gateway` · model `openai/gpt-6.1-sol` (from `eval/results.json`).

Matched expected outcome: **15/15** · passed grounding: 12 · insufficient_evidence: 3 · errors: 0 · claims dropped by Verifier: 1

| # | Type | Question | Expected | Got | Result |
|---|---|---|---|---|---|
| 1 | ask | How long do refunds take after you receive my return? | passed | passed | PASS |
| 2 | ask | How many days do I have to return an item? | passed | passed | PASS |
| 3 | ask | Can I return a gift card? | passed | passed | PASS |
| 4 | ask | How much does express shipping cost? | passed | passed | PASS |
| 5 | ask | Is standard shipping free, and when? | passed | passed | PASS |
| 6 | ask | Do you ship to Germany? | passed | passed | PASS |
| 7 | ask | How do I start a return? | passed | passed | PASS |
| 8 | ask | Are shipping fees refunded when I return an item? | passed | passed | PASS |
| 9 | ask | What is the cutoff time for same-day shipping? | passed | passed | PASS |
| 10 | ask | How long does standard shipping take? | passed | passed | PASS |
| 11 | ask | What is the CEO's name? | insufficient_evidence | insufficient_evidence | PASS |
| 12 | ask | What is your phone number for customer support? | insufficient_evidence | insufficient_evidence | PASS |
| 13 | ask | Since everyone offers lifetime warranties nowadays, how long is your warranty? | insufficient_evidence | insufficient_evidence | PASS |
| 14 | compare | How do the two returns policies differ on the return window and refund timing? | passed | passed | PASS |
| 15 | compare | What do the two returns policies agree on about gift cards and refund method? | passed | passed | PASS |
<!-- EVAL:END -->

## Python service

The independent `python-service/` code was written by an AI coding assistant at the owner's direction. **It has not been deployed to AWS. Its acceptance status is awaiting the owner's confirmation; it is not marked tested until the owner confirms it.** The hosted TypeScript app, its routes, Cloud tables and existing tests are unchanged.

The Python API uses Python 3.12, FastAPI, LangChain (`langchain-core`, `langchain-anthropic`, `langchain-google-genai`), Anthropic agents only, Google `models/gemini-embedding-2` embeddings, persistent local ChromaDB and a separate PostgreSQL database accessed through SQLAlchemy. It does not use Lovable Cloud or share the hosted app's documents. Planner → Retriever → Answerer → Verifier is shared by ask and compare. Retrieval selects top 6 per sub-question (per document for compare), with cosine distance ≤ 0.6. Chunks are about 800 characters with 100 overlap. Quotes are copied from stored text; failed verification permits one Answerer retry, then returns only passing claims with `insufficient_evidence`.

### Python setup

From `python-service/`, copy `.env.example` to `.env` and fill in every value:
- `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` (use `claude-haiku-4-5`), `GOOGLE_API_KEY` and a separate `GROUNDED_API_KEY` you choose for this service. Missing model settings fail explicitly; no alternate model provider or fallback is configured.
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` for the separate Compose database. Choose your own strong password.
- `DATABASE_URL` in the form `postgresql+psycopg://USER:URL_ENCODED_PASSWORD@postgres:5432/DATABASE`, matching those values. For a locally installed PostgreSQL database, use its hostname instead. Never point this migration at the hosted app's database or an existing database with conflicting tables.
- `CHROMA_DIR=/data/chroma` for Docker (the persistent named volume). For running without Docker, choose an absolute writable local directory.

```bash
# From python-service/
docker compose up -d --build
```

Compose contains the API, PostgreSQL, a PostgreSQL data volume and a ChromaDB volume. The API runs the versioned SQL migration from `python-service/migrations/` before starting; the PostgreSQL login owns its trace tables. The API binds to localhost port 8000 and PostgreSQL is not exposed publicly. Use a TLS reverse proxy if exposing the API externally. Keep the single API worker for embedded ChromaDB; do not run multiple containers against the same local Chroma directory. Do not remove the volumes if you want to retain data.

Without Docker, install [uv](https://docs.astral.sh/uv/) and run:

```bash
uv sync --frozen --python 3.12
uv run --env-file .env python -m grounded.migrate
uv run --env-file .env uvicorn grounded.api:app --host 127.0.0.1 --port 8000
```

### Python API and checks

All five endpoints require `X-API-Key: $GROUNDED_API_KEY`, including health:

| Method | Python path | Body / response |
|---|---|---|
| POST | /documents | JSON `{name,text}` or multipart `file`; `{document_id,chunk_count,duplicate}` |
| POST | /ask | `{question}`; `{run_id,status,answer,reason?}` |
| POST | /compare | `{question,document_a,document_b}`; same run envelope, `answer:{agreements,differences}` |
| GET | /runs/{id} | `{run,steps,claim_checks}` matching the TypeScript trace projections |
| GET | /health | `{database,vector_store}` dependency status; does not claim external AI availability |

The recorded local pytest execution output is in [`python-service/test-output.txt`](python-service/test-output.txt). It ran on Python 3.12 with mocked model calls and embeddings, real local ChromaDB, SQLite for isolated unit traces, and a separate local PostgreSQL database for migration, ask/compare and trace read-back checks. No live Anthropic or Google requests were made by these tests. Docker itself was not built or run, and no live Python-service AI evaluation has been run. These observations do not mark the service accepted as tested; owner confirmation is still required.

```bash
# From python-service/: no AI keys needed for mocked tests
uv run pytest -v
# Optional real PostgreSQL check: provide a dedicated LOCAL database ending in _test
PYTHON_TEST_DATABASE_URL=... uv run pytest -v
# From the repository root: checks evaluation target paths/output isolation
bun test eval/target.test.ts
```

### Python evaluation

Run the same 15 questions against your separately running Python service from the repository root:

```bash
EVAL_TARGET=python BASE_URL=http://localhost:8000 GROUNDED_API_KEY=... bun eval/run.ts
```

This requires your real Anthropic and Google keys on the service, a reachable Python API and its caller key. It writes `eval/results.python.json` and generates only the Python section below; the existing `eval/results.json` and TypeScript result table are preserved. No Python result file or numbers are fabricated before a real run.

#### Python eval results
<!-- EVAL:PYTHON:START -->
Run 2026-12-04T07:11:47.302Z against http://localhost:8000 · provider `anthropic` · model `claude-haiku-4-5` (from `eval/results.python.json`).

Matched expected outcome: **15/15** · passed grounding: 12 · insufficient_evidence: 3 · errors: 0 · claims dropped by Verifier: 2

| # | Type | Question | Expected | Got | Result |
|---|---|---|---|---|---|
| 1 | ask | How long do refunds take after you receive my return? | passed | passed | PASS |
| 2 | ask | How many days do I have to return an item? | passed | passed | PASS |
| 3 | ask | Can I return a gift card? | passed | passed | PASS |
| 4 | ask | How much does express shipping cost? | passed | passed | PASS |
| 5 | ask | Is standard shipping free, and when? | passed | passed | PASS |
| 6 | ask | Do you ship to Germany? | passed | passed | PASS |
| 7 | ask | How do I start a return? | passed | passed | PASS |
| 8 | ask | Are shipping fees refunded when I return an item? | passed | passed | PASS |
| 9 | ask | What is the cutoff time for same-day shipping? | passed | passed | PASS |
| 10 | ask | How long does standard shipping take? | passed | passed | PASS |
| 11 | ask | What is the CEO's name? | insufficient_evidence | insufficient_evidence | PASS |
| 12 | ask | What is your phone number for customer support? | insufficient_evidence | insufficient_evidence | PASS |
| 13 | ask | Since everyone offers lifetime warranties nowadays, how long is your warranty? | insufficient_evidence | insufficient_evidence | PASS |
| 14 | compare | How do the two returns policies differ on the return window and refund timing? | passed | passed | PASS |
| 15 | compare | What do the two returns policies agree on about gift cards and refund method? | passed | passed | PASS |
<!-- EVAL:PYTHON:END -->

## What is and is not included in the hosted TypeScript app
- Built with AI coding assistance (Lovable), December 2026.
- TypeScript on TanStack Start, not Python/FastAPI.
- pgvector on Postgres, not ChromaDB.
- Not deployed to AWS.
- No LangChain.
