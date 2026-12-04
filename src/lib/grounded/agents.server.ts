import { GatewayError, generateEmbeddings, streamResponse } from "@lovable.dev/ai-gateway";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  MAX_DISTANCE, TOP_K, chunkText, codeCheck, labelPassages, matchesShape,
  type AnswerClaim, type AskResult, type CompareAnswer, type CompareResult, type DraftClaim,
} from "./core";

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

// ---------- Provider switch ----------
export type Provider = "gateway" | "anthropic";
export class ConfigError extends Error {}
export type ProviderChoice = { provider: Provider; model: string; apiKey?: string };

/** LLM_PROVIDER = "gateway" (default) | "anthropic". Anthropic needs ANTHROPIC_API_KEY and ANTHROPIC_MODEL; never falls back silently. */
export function selectProvider(env: Record<string, string | undefined> = process.env): ProviderChoice {
  const p = (env["LLM_PROVIDER"] ?? "").trim().toLowerCase() || "gateway";
  if (p === "gateway") return { provider: "gateway", model: MODEL };
  if (p === "anthropic") {
    const apiKey = env["ANTHROPIC_API_KEY"]?.trim();
    if (!apiKey) throw new ConfigError("LLM_PROVIDER is \"anthropic\" but ANTHROPIC_API_KEY is not set.");
    const model = env["ANTHROPIC_MODEL"]?.trim();
    if (!model) throw new ConfigError("LLM_PROVIDER is \"anthropic\" but ANTHROPIC_MODEL is not set.");
    return { provider: "anthropic", model, apiKey };
  }
  throw new ConfigError(`Unknown LLM_PROVIDER "${p}". Use "gateway" or "anthropic".`);
}

export type RawResult = { text: string; tokens_in: number | null; tokens_out: number | null };
export type RawCall = (name: string, instructions: string, input: unknown, schema: JsonSchema) => Promise<RawResult>;

const gatewayCall: RawCall = async (name, instructions, input, schema) => {
  const stream = await streamResponse({
    model: MODEL,
    instructions,
    input: [{ role: "user", content: JSON.stringify(input) }],
    text: { format: { type: "json_schema", name, schema, strict: true } },
  });
  let text = "";
  let tokens_in: number | null = null, tokens_out: number | null = null;
  for await (const ev of stream) {
    if (ev.type === "response.output_text.delta") text += ev.delta;
    if (ev.type === "response.refusal.done") throw new Error(`${name} refused`);
    if (ev.type === "response.completed") {
      tokens_in = ev.response.usage?.input_tokens ?? null;
      tokens_out = ev.response.usage?.output_tokens ?? null;
    }
  }
  return { text, tokens_in, tokens_out };
};

/** Anthropic Messages API: the JSON contract is enforced by forcing a single tool whose input_schema is the agent schema. */
function anthropicCall(apiKey: string, model: string): RawCall {
  return async (name, instructions, input, schema) => {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: instructions,
        messages: [{ role: "user", content: JSON.stringify(input) }],
        tools: [{ name, description: `Return the ${name} result.`, input_schema: schema }],
        tool_choice: { type: "tool", name },
      }),
    });
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = (await res.json()) as { content?: { type: string; input?: unknown }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const tool = body.content?.find((c) => c.type === "tool_use");
    return { text: tool ? JSON.stringify(tool.input) : "", tokens_in: body.usage?.input_tokens ?? null, tokens_out: body.usage?.output_tokens ?? null };
  };
}

export function rawCallFor(choice: ProviderChoice): RawCall {
  return choice.provider === "anthropic" ? anthropicCall(choice.apiKey!, choice.model) : gatewayCall;
}

/** One structured model call; re-asks exactly once if the output is not valid JSON of the expected shape. */
export async function callModel<T>(raw: RawCall, name: string, instructions: string, input: unknown, schema: JsonSchema): Promise<{ out: T; tokens_in: number | null; tokens_out: number | null }> {
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await raw(name, instructions, input, schema);
    try {
      const out = JSON.parse(r.text) as unknown;
      if (matchesShape(out, schema)) return { out: out as T, tokens_in: r.tokens_in, tokens_out: r.tokens_out };
      last = "response did not match the schema";
    } catch (e) { last = String(e); }
  }
  throw new Error(`${name} returned invalid JSON twice: ${last}`);
}

/** EMBED_PROVIDER = "gateway" (default) | "google". Both run gemini-embedding-2 at its native 3072 dims, so stored vectors stay comparable. Never falls back silently. */
export type EmbedChoice = { provider: "gateway" } | { provider: "google"; apiKey: string };
export function selectEmbedder(env: Record<string, string | undefined> = process.env): EmbedChoice {
  const p = (env["EMBED_PROVIDER"] ?? "").trim().toLowerCase() || "gateway";
  if (p === "gateway") return { provider: "gateway" };
  if (p === "google") {
    const apiKey = env["GOOGLE_API_KEY"]?.trim();
    if (!apiKey) throw new ConfigError("EMBED_PROVIDER is \"google\" but GOOGLE_API_KEY is not set.");
    return { provider: "google", apiKey };
  }
  throw new ConfigError(`Unknown EMBED_PROVIDER "${p}". Use "gateway" or "google".`);
}

async function googleEmbed(apiKey: string, texts: string[]): Promise<number[][]> {
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents", {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "content-type": "application/json" },
    body: JSON.stringify({ requests: texts.map((t) => ({ model: "models/gemini-embedding-2", content: { parts: [{ text: t }] } })) }),
  });
  if (!res.ok) throw new Error(`Google embeddings failed [${res.status}]: ${await res.text()}`);
  const j = (await res.json()) as { embeddings: { values: number[] }[] };
  return j.embeddings.map((e) => e.values);
}

async function embed(texts: string[]): Promise<number[][]> {
  const choice = selectEmbedder();
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 50) {
    const batch = texts.slice(i, i + 50);
    if (choice.provider === "google") out.push(...(await googleEmbed(choice.apiKey, batch)));
    else {
      const r = await generateEmbeddings({ model: EMBED_MODEL, input: batch });
      out.push(...r.data.map((d) => d.embedding as number[]));
    }
  }
  return out;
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

// ---------- Agents (shared by both workflows) ----------
type Workflow = "ask" | "compare";
type Plan = { answerable: boolean; reason: string; sub_questions: string[] };
type Passage = { id: string; document_id: string; document: string; text: string; distance: number };
type Labeled = Passage & { label: string };
type Section = "answer" | "agreements" | "differences";
type Claim = DraftClaim & { section: Section };
type Verdict = { claim_index: number; supported: boolean; reason: string };

const PLANNER = "You are the Planner. Decide whether the question could plausibly be answered from a private document collection (refuse only for questions that clearly need outside or real-time knowledge, opinions, or are not questions). If answerable, split it into 1 to 3 short, self-contained search sub-questions. If not, give the reason and an empty list.";
const ANSWERER_ASK = "You are the Answerer. Answer the question using ONLY the given passages. Return a list of short claims; every claim must cite the labels (e.g. P1) of the passages that directly support it. Never use outside knowledge, never guess, never cite a label not given. If the passages do not answer the question, return an empty list. If previous_failures are given, rewrite or drop those claims to fix the stated reasons.";
const ANSWERER_COMPARE = "You are the Answerer, comparing two documents (A and B) on the question using ONLY the given passages. Return 'agreements' (points both documents state consistently) and 'differences' (points where they differ, or one covers and the other contradicts). Each item is one short claim citing the labels (e.g. P1) of the passages that support it; a difference should cite passages from both documents when both address it. Never use outside knowledge, never cite a label not given. Return empty lists if the passages do not address the question. If previous_failures are given, rewrite or drop those items to fix the stated reasons.";
const VERIFIER = "You are the Verifier. For each claim, decide strictly whether the cited passage texts fully support it (no outside facts, no extrapolation). For comparison claims, the passages are labelled with their document; check the comparison itself is supported. Return one verdict per claim_index with a short reason.";

const claimItem = obj({ claim: str, citations: { type: "array", items: str } });
const ASK_SCHEMA = obj({ claims: { type: "array", items: claimItem } });
const COMPARE_SCHEMA = obj({ agreements: { type: "array", items: claimItem }, differences: { type: "array", items: claimItem } });

type Runner = Ctx & { run_id: string; workflow: Workflow; raw: RawCall };

async function step<T>(r: Runner, agent: string, input: unknown, fn: () => Promise<{ out: T; tokens_in?: number | null; tokens_out?: number | null }>): Promise<T> {
  const t = Date.now();
  try {
    const res = await fn();
    await r.db.from("run_steps").insert({ user_id: r.userId, run_id: r.run_id, workflow: r.workflow, agent, input: input as never, output: res.out as never, latency_ms: Date.now() - t, tokens_in: res.tokens_in ?? null, tokens_out: res.tokens_out ?? null });
    log("info", "step.completed", { run_id: r.run_id, agent, latency_ms: Date.now() - t });
    return res.out;
  } catch (e) {
    const msg = e instanceof GatewayError ? `${e.code} (${e.httpStatus ?? "?"})` : String(e instanceof Error ? e.message : e);
    await r.db.from("run_steps").insert({ user_id: r.userId, run_id: r.run_id, workflow: r.workflow, agent, input: input as never, latency_ms: Date.now() - t, error: msg });
    log("error", "step.failed", { run_id: r.run_id, agent, error: msg });
    throw e;
  }
}

const planner = (r: Runner, question: string) =>
  step<Plan>(r, "Planner", { question }, () =>
    callModel(r.raw, "planner", PLANNER, { question }, obj({ answerable: { type: "boolean" }, reason: str, sub_questions: { type: "array", items: str } })));

/** Retriever: vector search only. `doc` limits the search to one document. */
const retriever = (r: Runner, subs: string[], doc: string | null, label = "Retriever") =>
  step<Passage[]>(r, label, { sub_questions: subs, document_id: doc }, async () => {
    const vecs = await embed(subs);
    const byId = new Map<string, Passage>();
    for (const v of vecs) {
      const { data, error } = await r.db.rpc("match_chunks_scoped", { owner: r.userId, query_embedding: JSON.stringify(v), match_count: TOP_K, ...(doc ? { doc } : {}) });
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        if (row.distance > MAX_DISTANCE) continue;
        const prev = byId.get(row.id);
        if (!prev || row.distance < prev.distance) byId.set(row.id, { id: row.id, document_id: row.document_id, document: row.document_name, text: row.text, distance: row.distance });
      }
    }
    return { out: [...byId.values()].sort((a, b) => a.distance - b.distance) };
  });

/** Answerer + Verifier with one retry. Returns verified claims and remaining failures. */
async function answerAndVerify(r: Runner, question: string, passages: Labeled[], mode: Workflow, docLabels?: Record<string, string>) {
  const labelMap = new Map(passages.map((p) => [p.label, p]));
  const labels = new Set(labelMap.keys());
  const passageInput = passages.map((p) => ({ label: p.label, document: docLabels?.[p.document_id] ?? p.document, text: p.text }));
  let failures: { claim: string; reason: string }[] = [];
  let passed: Claim[] = [];
  let drafted = 0;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const input = { question, passages: passageInput, previous_failures: failures };
    const agent = attempt === 1 ? "Answerer" : "Answerer (retry)";
    let claims: Claim[];
    if (mode === "ask") {
      const d = await step<{ claims: DraftClaim[] }>(r, agent, { question, attempt, previous_failures: failures }, () => callModel(r.raw, "answerer", ANSWERER_ASK, input, ASK_SCHEMA));
      claims = d.claims.map((c) => ({ ...c, section: "answer" }));
    } else {
      const d = await step<{ agreements: DraftClaim[]; differences: DraftClaim[] }>(r, agent, { question, attempt, previous_failures: failures }, () => callModel(r.raw, "answerer", ANSWERER_COMPARE, input, COMPARE_SCHEMA));
      claims = [...d.agreements.map((c) => ({ ...c, section: "agreements" as const })), ...d.differences.map((c) => ({ ...c, section: "differences" as const }))];
    }
    drafted = claims.length;
    if (!claims.length) return { passed: [], failures: [], labelMap, empty: true };

    const code = codeCheck(claims, labels);
    const toModel = claims.map((c, i) => ({ c, i })).filter(({ i }) => code[i]!.ok);
    const model = toModel.length
      ? await step<{ verdicts: Verdict[] }>(r, attempt === 1 ? "Verifier" : "Verifier (retry)", { claims: toModel.length }, () =>
          callModel(r.raw, "verifier", VERIFIER, {
            claims: toModel.map(({ c, i }) => ({
              claim_index: i,
              claim: c.section === "answer" ? c.claim : `${c.section === "agreements" ? "Agreement" : "Difference"}: ${c.claim}`,
              passages: c.citations.map((l) => { const p = labelMap.get(l)!; return { document: docLabels?.[p.document_id] ?? p.document, text: p.text }; }),
            })),
          }, obj({ verdicts: { type: "array", items: obj({ claim_index: { type: "integer" }, supported: { type: "boolean" }, reason: str }) } })))
      : { verdicts: [] };

    const verdictOf = (i: number) => {
      if (!code[i]!.ok) return { ok: false, reason: code[i]!.reason };
      const v = model.verdicts.find((x) => x.claim_index === i);
      return v ? { ok: v.supported, reason: v.reason } : { ok: false, reason: "Verifier returned no verdict." };
    };
    const rows = claims.flatMap((c, i) => {
      const v = verdictOf(i);
      const ids = c.citations.map((l) => labelMap.get(l)?.id ?? null);
      return (ids.length ? ids : [null]).map((chunk_id) => ({ user_id: r.userId, run_id: r.run_id, attempt, claim_index: i, claim: c.claim, chunk_id, verdict: v.ok ? "pass" : "fail", reason: v.reason }));
    });
    await r.db.from("claim_checks").insert(rows);

    passed = claims.filter((_, i) => verdictOf(i).ok);
    failures = claims.map((c, i) => ({ claim: c.claim, ...verdictOf(i) })).filter((x) => !x.ok).map(({ claim, reason }) => ({ claim, reason }));
    if (!failures.length) break;
  }
  return { passed, failures, labelMap, empty: drafted === 0 };
}

/** Quotes are copied from stored chunk text by code, never written by the model. */
function cite(claims: Claim[], labelMap: Map<string, Labeled>): AnswerClaim[] {
  return claims.map((c) => ({
    claim: c.claim,
    citations: [...new Set(c.citations)].map((l) => { const p = labelMap.get(l)!; return { chunk_id: p.id, document: p.document, quote: p.text }; }),
  }));
}

async function startRun(ctx: Ctx, question: string, workflow: Workflow): Promise<Runner> {
  const choice = selectProvider(); // throws ConfigError before anything is written
  const { data: run, error } = await ctx.db.from("runs").insert({ user_id: ctx.userId, question, workflow, provider: choice.provider, model: choice.model }).select("id").single();
  if (error || !run) throw new Error(error?.message ?? "Could not start run");
  log("info", "run.started", { run_id: run.id, workflow, provider: choice.provider, model: choice.model });
  return { ...ctx, run_id: run.id, workflow, raw: rawCallFor(choice) };
}

async function finishRun<A>(r: Runner, status: AskResult["status"], answer: A, reason?: string) {
  await r.db.from("runs").update({ status, answer: answer as never, reason: reason ?? null, finished_at: new Date().toISOString() }).eq("id", r.run_id);
  log("info", "run.finished", { run_id: r.run_id, status });
  return { run_id: r.run_id, status, answer, ...(reason ? { reason } : {}) };
}

function failureReason(e: unknown) {
  return e instanceof GatewayError && e.code === "payment_required" ? "AI credits are exhausted. Add credits and try again."
    : e instanceof GatewayError && e.httpStatus === 429 ? "Too many requests right now. Please wait a moment and try again."
    : "An agent failed to complete. See the trace for details.";
}
const notEnough = (f: { claim: string; reason: string }[]) => `Not enough evidence in the documents for: ${f.map((x) => `"${x.claim}" (${x.reason})`).join("; ")}`;

// ---------- Workflow 1: ask ----------
export async function ask(ctx: Ctx, question: string): Promise<AskResult> {
  const r = await startRun(ctx, question, "ask");
  try {
    const plan = await planner(r, question);
    if (!plan.answerable || plan.sub_questions.length === 0) return finishRun(r, "insufficient_evidence", [], `Planner: ${plan.reason}`);
    const found = await retriever(r, plan.sub_questions.slice(0, 3), null);
    if (!found.length) return finishRun(r, "insufficient_evidence", [], "No relevant passages were found in your documents.");
    const res = await answerAndVerify(r, question, labelPassages([found]), "ask");
    if (res.empty) return finishRun(r, "insufficient_evidence", [], "The retrieved passages do not answer this question.");
    const answer = cite(res.passed, res.labelMap);
    return res.failures.length ? finishRun(r, "insufficient_evidence", answer, notEnough(res.failures)) : finishRun(r, "passed", answer);
  } catch (e) {
    return finishRun(r, "error", [], failureReason(e));
  }
}

// ---------- Workflow 2: compare two documents ----------
export async function compare(ctx: Ctx, question: string, docA: string, docB: string): Promise<CompareResult> {
  const { data: docs, error } = await ctx.db.from("documents").select("id, name").eq("user_id", ctx.userId).in("id", [docA, docB]);
  if (error) throw new Error(error.message);
  if ((docs ?? []).length !== 2) throw new Error("Both documents must exist.");
  const r = await startRun(ctx, question, "compare");
  const empty: CompareAnswer = { agreements: [], differences: [] };
  try {
    const plan = await planner(r, question);
    if (!plan.answerable || plan.sub_questions.length === 0) return finishRun(r, "insufficient_evidence", empty, `Planner: ${plan.reason}`);
    const subs = plan.sub_questions.slice(0, 3);
    const a = await retriever(r, subs, docA, "Retriever (document A)");
    const b = await retriever(r, subs, docB, "Retriever (document B)");
    if (!a.length || !b.length) return finishRun(r, "insufficient_evidence", empty, `No relevant passages were found in ${!a.length ? "document A" : "document B"}.`);
    const names = Object.fromEntries((docs ?? []).map((d) => [d.id, `${d.id === docA ? "A" : "B"}: ${d.name}`]));
    const res = await answerAndVerify(r, question, labelPassages([a, b]), "compare", names);
    if (res.empty) return finishRun(r, "insufficient_evidence", empty, "The retrieved passages do not address this comparison.");
    const answer: CompareAnswer = {
      agreements: cite(res.passed.filter((c) => c.section === "agreements"), res.labelMap),
      differences: cite(res.passed.filter((c) => c.section === "differences"), res.labelMap),
    };
    return res.failures.length ? finishRun(r, "insufficient_evidence", answer, notEnough(res.failures)) : finishRun(r, "passed", answer);
  } catch (e) {
    return finishRun(r, "error", empty, failureReason(e));
  }
}
