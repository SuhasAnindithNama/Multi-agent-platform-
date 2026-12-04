// Grounding eval: 15 questions (10 answerable, 3 unanswerable, 2 compare).
// TypeScript: BASE_URL=https://<app> GROUNDED_API_KEY=... bun eval/run.ts
// Python: EVAL_TARGET=python BASE_URL=http://localhost:8000 GROUNDED_API_KEY=... bun eval/run.ts
// Writes separate target results, then refreshes that target's README section from them.
import { fileURLToPath } from "url";
import { readdirSync, readFileSync, writeFileSync } from "fs";
import { writeReadme } from "./readme";
import { evalConfig } from "./target";

type Q = { type: "ask" | "compare"; q: string; expect: string; docs?: [string, string] };
const { base, prefix, target, resultsFile } = evalConfig(process.env);
const api = `${base}${prefix}`;
const key = process.env["GROUNDED_API_KEY"] ?? "";
if (!key) throw new Error("Set GROUNDED_API_KEY");
const h = { "X-API-Key": key, "Content-Type": "application/json" };
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

const ids: Record<string, string> = {};
for (const f of readdirSync(here("./docs/"))) {
  const r = await fetch(`${api}/documents`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({ name: f, text: readFileSync(here(`./docs/${f}`), "utf8") }),
  });
  const body = (await r.json()) as { document_id?: string };
  if (!r.ok || !body.document_id)
    throw new Error(`upload ${f} failed: ${r.status} ${JSON.stringify(body)}`);
  ids[f] = body.document_id;
}

const qs: Q[] = JSON.parse(readFileSync(here("./questions.json"), "utf8"));
const rows: {
  n: number;
  type: string;
  question: string;
  expected: string;
  status: string;
  ok: boolean;
  claims: number;
  dropped: number;
  run_id: string;
}[] = [];
let provider = "",
  model = "";
for (const [i, q] of qs.entries()) {
  const documentA = q.docs ? ids[q.docs[0]] : undefined;
  const documentB = q.docs ? ids[q.docs[1]] : undefined;
  if (q.type === "compare" && (!documentA || !documentB))
    throw new Error(`question ${i + 1}: missing comparison documents`);
  const res =
    q.type === "compare"
      ? await fetch(`${api}/compare`, {
          method: "POST",
          headers: h,
          body: JSON.stringify({ question: q.q, document_a: documentA, document_b: documentB }),
        })
      : await fetch(`${api}/ask`, {
          method: "POST",
          headers: h,
          body: JSON.stringify({ question: q.q }),
        });
  const r = (await res.json()) as {
    run_id?: string;
    status?: string;
    answer?: unknown;
    error?: string;
  };
  if (!res.ok || !r.run_id)
    throw new Error(`question ${i + 1} failed: ${res.status} ${JSON.stringify(r)}`);
  const traceResponse = await fetch(`${api}/runs/${r.run_id}`, { headers: h });
  if (!traceResponse.ok) throw new Error(`trace ${r.run_id} failed: ${traceResponse.status}`);
  const trace = (await traceResponse.json()) as {
    run: { provider: string; model: string };
    claim_checks: { verdict: string; attempt: number; claim_index: number }[];
  };
  provider = trace.run.provider;
  model = trace.run.model;
  const failed = new Set(
    trace.claim_checks
      .filter((c) => c.verdict === "fail")
      .map((c) => `${c.attempt}:${c.claim_index}`),
  );
  const claims = Array.isArray(r.answer)
    ? r.answer.length
    : r.answer && typeof r.answer === "object"
      ? (r.answer as { agreements: unknown[] }).agreements.length +
        (r.answer as { differences: unknown[] }).differences.length
      : 0;
  rows.push({
    n: i + 1,
    type: q.type,
    question: q.q,
    expected: q.expect,
    status: r.status ?? "?",
    ok: r.status === q.expect,
    claims,
    dropped: failed.size,
    run_id: r.run_id,
  });
}

const pad = (s: string | number, w: number) => String(s).slice(0, w).padEnd(w);
console.log(
  `${pad("#", 3)} ${pad("type", 8)} ${pad("expected", 22)} ${pad("got", 22)} ${pad("result", 6)} question`,
);
for (const r of rows)
  console.log(
    `${pad(r.n, 3)} ${pad(r.type, 8)} ${pad(r.expected, 22)} ${pad(r.status, 22)} ${pad(r.ok ? "PASS" : "FAIL", 6)} ${r.question}`,
  );

const summary = {
  total: rows.length,
  matched_expected: rows.filter((r) => r.ok).length,
  passed_grounding: rows.filter((r) => r.status === "passed").length,
  insufficient_evidence: rows.filter((r) => r.status === "insufficient_evidence").length,
  errors: rows.filter((r) => r.status === "error").length,
  claims_dropped_by_verifier: rows.reduce((s, r) => s + r.dropped, 0),
};
console.log(`\n${JSON.stringify(summary, null, 2)}`);
const results = {
  date: new Date().toISOString(),
  base_url: base,
  provider,
  model,
  summary,
  questions: rows,
};
writeFileSync(here(`./${resultsFile}`), JSON.stringify(results, null, 2) + "\n");
writeReadme(target);
console.log(`Wrote eval/${resultsFile} and refreshed README.md (${target})`);
