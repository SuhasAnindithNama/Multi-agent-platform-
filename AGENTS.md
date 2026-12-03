<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Grounded answers architecture
- Agents + orchestrator in src/lib/grounded/agents.server.ts (Planner → Retriever → Answerer → Verifier); each model agent is one streamed Responses call with strict json_schema — structured output, no request timeouts.
- Grounding is enforced in code: codeCheck (src/lib/grounded/core.ts) rejects uncited/unretrieved citations, quotes are copied from stored chunk text, one Answerer retry, else insufficient_evidence — the Verifier is the only path to an answer.
- Vectors live in Postgres pgvector (chunks.embedding), not ChromaDB — the Cloud database is the only store available.
- Every step is persisted to runs/run_steps/claim_checks with explicit user_id — traces are the observability layer.
- Web UI uses requireSupabaseAuth server fns (RLS as the user); outside callers use /api/public/{documents,ask,runs/$id,health} with X-API-Key = GROUNDED_API_KEY, running as service role under a fixed API owner id — the public routes authenticate themselves.
- Sign-in is email/password via Lovable Cloud; the app lives under src/routes/_authenticated/ — only signed-in users spend AI credits.
