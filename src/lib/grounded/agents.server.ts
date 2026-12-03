import { GatewayError, generateEmbeddings, streamResponse } from "@lovable.dev/ai-gateway";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { MAX_DISTANCE, TOP_K, chunkText, codeCheck, type AnswerClaim, type AskResult, type DraftClaim } from "./core";

export const MODEL = "openai/gpt-6.1-sol" as const;
export const EMBED_MODEL = "google/gemini-embedding-2" as const;
type Db = SupabaseClient<Database>;
type JsonSchema = Record<string, unknown>;
const str = { type: "string" };
const obj = (properties: Record<string, unknown>): JsonSchema => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

function log(level: "info" | "error", event: string, fields: Record<string, unknown>) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, service: "grounded-answers", event, ...fields });
  if (level === "error") console.error(line); else console.log(line);
}

async function embed(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 50) {
    const r = await generateEmbeddings({ model: EMBED_MODEL, input: texts.slice(i, i + 50) });
    out.push(...r.data.map((d) => d.embedding as number[]));
  }
  return out;
}

type Usage = { tokens_in: number | null; tokens_out: number | null };
/** One structured model call; re-asks once if the output is not valid JSON for the schema. */
async function callModel<T>(name: string, instructions: string, input: unknown, schema: JsonSchema): Promise<{ out: T } & Usage> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const stream = await streamResponse({
      model: MODEL,
      instructions,
      input: [{ role: "user", content: JSON.stringify(input) }],
      text: { format: { type: "json_schema", name, schema, strict: true } },
    });
    let text = "";
    let usage: Usage = { tokens_in: null, tokens_out: null };
    for await (const ev of stream) {
      if (ev.type === "response.output_text.delta") text += ev.delta;
      if (ev.type === "response.refusal.done") throw new Error(`${name} refused`);
      if (ev.type === "response.completed") {
        const u = ev.response.usage;
        usage = { tokens_in: u?.input_tokens ?? null, tokens_out: u?.output_tokens ?? null };
      }
    }
    try { return { out: JSON.parse(text) as T, ...usage }; } catch (e) { lastErr = e; }
  }
  throw new Error(`${name} returned invalid JSON twice: ${String(lastErr)}`);
}

// ---------- Ingestion ----------
export type Ctx = { db: Db; userId: string };

export async function ingest({ db, userId }: Ctx, name: string, text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const sha256 = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const { data: existing } = await db.from("documents").select("id, chunk_count").eq("user_id", userId).eq("sha256", sha256).maybeSingle();
  if (existing) return { document_id: existing.id, chunk_count: existing.chunk_count, duplicate: true };

  const chunks = chunkText(text);
  if (!chunks.length) throw new Error("The file has no text.");
  const vectors = await embed(chunks.map((c) => c.text));
  const { data: doc, error } = await db.from("documents").insert({ user_id: userId, name, sha256, chunk_count: chunks.length }).select("id").single();
  if (error || !doc) throw new Error(error?.message ?? "Could not save document");
  const rows = chunks.map((c, i) => ({ user_id: userId, document_id: doc.id, ordinal: i, text: c.text, char_start: c.start, char_end: c.end, embedding: JSON.stringify(vectors[i]) }));
  for (let i = 0; i < rows.length; i += 50) {
    const { error: e } = await db.from("chunks").insert(rows.slice(i, i + 50));
    if (e) { await db.from("documents").delete().eq("id", doc.id); throw new Error(e.message); }
  }
  log("info", "document.ingested", { document_id: doc.id, chunks: chunks.length });
  return { document_id: doc.id, chunk_count: chunks.length, duplicate: false };
}

// ---------- Agents ----------
type Plan = { answerable: boolean; reason: string; sub_questions: string[] };
type Passage = { label: string; id: string; document: string; text: string; distance: number };
type Verdict = { claim_index: number; supported: boolean; reason: string };

const PLANNER = "You are the Planner. Decide whether the question could plausibly be answered from a private document collection (refuse only for questions that clearly need outside or real-time knowledge, opinions, or are not questions). If answerable, split it into 1 to 3 short, self-contained search sub-questions. If not, give the reason and an empty list.";
const ANSWERER = "You are the Answerer. Answer the question using ONLY the given passages. Return a list of short claims; every claim must cite the labels (e.g. P1) of the passages that directly support it. Never use outside knowledge, never guess, never cite a label not given. If the passages do not answer the question, return an empty list. If previous_failures are given, rewrite or drop those claims to fix the stated reasons.";
const VERIFIER = "You are the Verifier. For each claim, decide strictly whether the cited passage text fully supports it (no outside facts, no extrapolation). Return one verdict per claim_index with a short reason.";

export async function ask({ db, userId }: Ctx, question: string, serviceRole = false): Promise<AskResult> {
  const { data: run, error } = await db.from("runs").insert({ user_id: userId, question }).select("id").single();
  if (error || !run) throw new Error(error?.message ?? "Could not start run");
  const run_id = run.id;
  log("info", "run.started", { run_id });

  async function step<T>(agent: string, input: unknown, fn: () => Promise<{ out: T } & Partial<Usage>>): Promise<T> {
    const t = Date.now();
    try {
      const r = await fn();
      await db.from("run_steps").insert({ user_id: userId, run_id, agent, input: input as never, output: r.out as never, latency_ms: Date.now() - t, tokens_in: r.tokens_in ?? null, tokens_out: r.tokens_out ?? null });
      log("info", "step.completed", { run_id, agent, latency_ms: Date.now() - t });
      return r.out;
    } catch (e) {
      const msg = e instanceof GatewayError ? `${e.code} (${e.httpStatus ?? "?"})` : String(e instanceof Error ? e.message : e);
      await db.from("run_steps").insert({ user_id: userId, run_id, agent, input: input as never, latency_ms: Date.now() - t, error: msg });
      log("error", "step.failed", { run_id, agent, error: msg });
      throw e;
    }
  }
  async function finish(r: Omit<AskResult, "run_id">): Promise<AskResult> {
    await db.from("runs").update({ status: r.status, answer: r.answer as never, reason: r.reason ?? null, finished_at: new Date().toISOString() }).eq("id", run_id);
    log("info", "run.finished", { run_id, status: r.status, claims: r.answer.length });
    return { run_id, ...r };
  }

  try {
    const plan = await step<Plan>("Planner", { question }, () =>
      callModel("planner", PLANNER, { question }, obj({ answerable: { type: "boolean" }, reason: str, sub_questions: { type: "array", items: str } })));
    if (!plan.answerable || plan.sub_questions.length === 0)
      return finish({ status: "insufficient_evidence", answer: [], reason: `Planner: ${plan.reason}` });
    const subs = plan.sub_questions.slice(0, 3);

    const passages = await step<Passage[]>("Retriever", { sub_questions: subs }, async () => {
      const vecs = await embed(subs);
      const byId = new Map<string, Omit<Passage, "label">>();
      for (const v of vecs) {
        const { data, error: e } = serviceRole
          ? await db.rpc("match_chunks_for", { owner: userId, query_embedding: JSON.stringify(v), match_count: TOP_K })
          : await db.rpc("match_chunks", { query_embedding: JSON.stringify(v), match_count: TOP_K });
        if (e) throw new Error(e.message);
        for (const r of data ?? []) {
          if (r.distance > MAX_DISTANCE) continue;
          const prev = byId.get(r.id);
          if (!prev || r.distance < prev.distance) byId.set(r.id, { id: r.id, document: r.document_name, text: r.text, distance: r.distance });
        }
      }
      const out = [...byId.values()].sort((a, b) => a.distance - b.distance).map((p, i) => ({ label: `P${i + 1}`, ...p }));
      return { out };
    });
    if (!passages.length)
      return finish({ status: "insufficient_evidence", answer: [], reason: "No relevant passages were found in your documents." });

    const labelMap = new Map(passages.map((p) => [p.label, p]));
    const labels = new Set(labelMap.keys());
    const passageInput = passages.map((p) => ({ label: p.label, document: p.document, text: p.text }));
    const claimSchema = obj({ claims: { type: "array", items: obj({ claim: str, citations: { type: "array", items: str } }) } });

    let failures: { claim: string; reason: string }[] = [];
    let passed: DraftClaim[] = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      const input = { question, passages: passageInput, previous_failures: failures };
      const draft = await step<{ claims: DraftClaim[] }>(attempt === 1 ? "Answerer" : "Answerer (retry)", { question, attempt, previous_failures: failures }, () =>
        callModel("answerer", ANSWERER, input, claimSchema));
      if (!draft.claims.length)
        return finish({ status: "insufficient_evidence", answer: [], reason: "The retrieved passages do not answer this question." });

      const code = codeCheck(draft.claims, labels);
      const toModel = draft.claims.map((c, i) => ({ c, i })).filter(({ i }) => code[i]!.ok);
      const model = toModel.length
        ? await step<{ verdicts: Verdict[] }>(attempt === 1 ? "Verifier" : "Verifier (retry)", { claims: toModel.length }, () =>
            callModel("verifier", VERIFIER, {
              claims: toModel.map(({ c, i }) => ({ claim_index: i, claim: c.claim, passages: c.citations.map((l) => labelMap.get(l)!.text) })),
            }, obj({ verdicts: { type: "array", items: obj({ claim_index: { type: "integer" }, supported: { type: "boolean" }, reason: str }) } })))
        : { verdicts: [] };

      const verdictOf = (i: number) => {
        if (!code[i]!.ok) return { ok: false, reason: code[i]!.reason };
        const v = model.verdicts.find((x) => x.claim_index === i);
        return v ? { ok: v.supported, reason: v.reason } : { ok: false, reason: "Verifier returned no verdict." };
      };
      const rows = draft.claims.flatMap((c, i) => {
        const v = verdictOf(i);
        const ids = c.citations.map((l) => labelMap.get(l)?.id ?? null);
        return (ids.length ? ids : [null]).map((chunk_id) => ({ user_id: userId, run_id, attempt, claim_index: i, claim: c.claim, chunk_id, verdict: v.ok ? "pass" : "fail", reason: v.reason }));
      });
      await db.from("claim_checks").insert(rows);

      passed = draft.claims.filter((_, i) => verdictOf(i).ok);
      failures = draft.claims.map((c, i) => ({ claim: c.claim, ...verdictOf(i) })).filter((x) => !x.ok).map(({ claim, reason }) => ({ claim, reason }));
      if (!failures.length) break;
    }

    // Quotes are copied from stored chunk text by code, never written by the model.
    const answer: AnswerClaim[] = passed.map((c) => ({
      claim: c.claim,
      citations: [...new Set(c.citations)].map((l) => { const p = labelMap.get(l)!; return { chunk_id: p.id, document: p.document, quote: p.text }; }),
    }));
    if (failures.length)
      return finish({ status: "insufficient_evidence", answer, reason: `Not enough evidence in the documents for: ${failures.map((f) => `"${f.claim}" (${f.reason})`).join("; ")}` });
    return finish({ status: "passed", answer });
  } catch (e) {
    const reason = e instanceof GatewayError && e.code === "payment_required" ? "AI credits are exhausted. Add credits and try again."
      : e instanceof GatewayError && e.httpStatus === 429 ? "Too many requests right now. Please wait a moment and try again."
      : "An agent failed to complete. See the trace for details.";
    return finish({ status: "error", answer: [], reason });
  }
}
