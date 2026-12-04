// Rewrites the README "Eval results" section from eval/results.json. Leaves it empty if no results exist.
import { existsSync, readFileSync, writeFileSync } from "fs";

export function writeReadme() {
  const readme = new URL("../README.md", import.meta.url).pathname;
  const resultsPath = new URL("./results.json", import.meta.url).pathname;
  const s = readFileSync(readme, "utf8");
  let body = "_No eval has been run yet._";
  if (existsSync(resultsPath)) {
    const r = JSON.parse(readFileSync(resultsPath, "utf8"));
    const m = r.summary;
    body = [
      `Run ${r.date} against ${r.base_url} · provider \`${r.provider}\` · model \`${r.model}\` (from \`eval/results.json\`).`,
      "",
      `Matched expected outcome: **${m.matched_expected}/${m.total}** · passed grounding: ${m.passed_grounding} · insufficient_evidence: ${m.insufficient_evidence} · errors: ${m.errors} · claims dropped by Verifier: ${m.claims_dropped_by_verifier}`,
      "",
      "| # | Type | Question | Expected | Got | Result |",
      "|---|---|---|---|---|---|",
      ...r.questions.map((q: { n: number; type: string; question: string; expected: string; status: string; ok: boolean }) =>
        `| ${q.n} | ${q.type} | ${q.question.replace(/\|/g, "\\|")} | ${q.expected} | ${q.status} | ${q.ok ? "PASS" : "FAIL"} |`),
    ].join("\n");
  }
  const out = s.replace(/<!-- EVAL:START -->[\s\S]*<!-- EVAL:END -->/, `<!-- EVAL:START -->\n${body}\n<!-- EVAL:END -->`);
  writeFileSync(readme, out);
}

if (import.meta.main) writeReadme();
