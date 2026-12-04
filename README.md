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

## API (header `X-API-Key: $GROUNDED_API_KEY`)
| Method | Path | Returns |
|---|---|---|
| POST | /api/public/documents | `{document_id, chunk_count, duplicate}` (JSON `{name,text}` or multipart `file`) |
| POST | /api/public/ask | `{run_id, status, answer, reason?}` |
| POST | /api/public/compare | `{run_id, status, answer: {agreements, differences}, reason?}` from `{question, document_a, document_b}` |
| GET | /api/public/runs/{id} | run (with provider, model, workflow), steps, claim checks |
| GET | /api/public/health | status per dependency |

## Run locally with Docker

The app's sign-in and data access go through a Supabase-compatible API (`SUPABASE_URL`): Supabase Auth, the Data API, and row-level security with `auth.uid()`. The bundled `db` service is plain Postgres with pgvector. It does not provide that API, so the app still needs `SUPABASE_URL` pointing at a Supabase project (hosted or self-hosted) where the SQL in `drizzle/migrations/` has been applied.

```bash
cp .env.example .env          # fill in every value
docker compose build
docker compose up -d
curl http://localhost:3000/api/public/health
```

The Docker files are written for self-hosting but have not been built or run by the author, and nothing here is deployed anywhere except the Lovable-hosted app above.

## Tests
`bun run test` runs vitest: chunking, the citation code check, provider selection, compare citation rejection, and one retry on an invalid model response.

## Eval
`BASE_URL=... GROUNDED_API_KEY=... bun eval/run.ts` runs 15 questions over `eval/docs` (10 answerable, 3 unanswerable, 2 compare). It prints a pass/fail table, writes `eval/results.json` (date, provider, model, per-question results), and regenerates the section below from that file.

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

## What is and is not included
- Built with AI coding assistance (Lovable), December 2026.
- TypeScript on TanStack Start, not Python/FastAPI.
- pgvector on Postgres, not ChromaDB.
- Not deployed to AWS.
- No LangChain.
