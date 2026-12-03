// 10-question grounding test set. Usage:
//   BASE_URL=https://<app> GROUNDED_API_KEY=... bun eval/run.ts
import { readdirSync, readFileSync } from "fs";
const base = process.env.BASE_URL ?? "http://localhost:8080";
const key = process.env.GROUNDED_API_KEY ?? "";
const h = { "X-API-Key": key, "Content-Type": "application/json" };
const dir = new URL("./docs/", import.meta.url).pathname;
for (const f of readdirSync(dir)) {
  const r = await fetch(`${base}/api/public/documents`, { method: "POST", headers: h, body: JSON.stringify({ name: f, text: readFileSync(dir + f, "utf8") }) });
  console.log(`upload ${f}: ${r.status}`);
}
const qs: { q: string; expect: string }[] = JSON.parse(readFileSync(new URL("./questions.json", import.meta.url), "utf8"));
let passed = 0, refused = 0, match = 0, dropped = 0;
for (const { q, expect } of qs) {
  const r = await (await fetch(`${base}/api/public/ask`, { method: "POST", headers: h, body: JSON.stringify({ question: q }) })).json();
  const trace = await (await fetch(`${base}/api/public/runs/${r.run_id}`, { headers: h })).json();
  const fails = (trace.claim_checks ?? []).filter((c: { verdict: string }) => c.verdict === "fail").length;
  dropped += fails;
  if (r.status === "passed") passed++;
  if (r.status === "insufficient_evidence") refused++;
  if (r.status === expect) match++;
  console.log(`${r.status === expect ? "OK  " : "MISS"} [${r.status}] ${q}`);
}
console.log(`\nPassed grounding check: ${passed}/10\nReturned insufficient_evidence: ${refused}/10\nMatched expected outcome: ${match}/10\nClaims dropped by Verifier: ${dropped}`);
