// Rewrites the README "Eval results" section from eval/results.json. Leaves it empty if no results exist.
import { fileURLToPath } from "url";
import { existsSync, readFileSync, writeFileSync } from "fs";
import type { EvalTarget } from "./target";

export function writeReadme(target: EvalTarget = "typescript") {
  const readme = fileURLToPath(new URL("../README.md", import.meta.url));
  const resultsFile = target === "python" ? "results.python.json" : "results.json";
  const resultsPath = fileURLToPath(new URL(`./${resultsFile}`, import.meta.url));
  const s = readFileSync(readme, "utf8");
  let body = "_No eval has been run yet._";
  if (existsSync(resultsPath)) {
    const r = JSON.parse(readFileSync(resultsPath, "utf8"));
    const m = r.summary;
    body = [
      `Run ${r.date} against ${r.base_url} · provider \`${r.provider}\` · model \`${r.model}\` (from \`eval/${resultsFile}\`).`,
      "",
      `Matched expected outcome: **${m.matched_expected}/${m.total}** · passed grounding: ${m.passed_grounding} · insufficient_evidence: ${m.insufficient_evidence} · errors: ${m.errors} · claims dropped by Verifier: ${m.claims_dropped_by_verifier}`,
      "",
      "| # | Type | Question | Expected | Got | Result |",
      "|---|---|---|---|---|---|",
      ...r.questions.map(
        (q: {
          n: number;
          type: string;
          question: string;
          expected: string;
          status: string;
          ok: boolean;
        }) =>
          `| ${q.n} | ${q.type} | ${q.question.replace(/\|/g, "\\|")} | ${q.expected} | ${q.status} | ${q.ok ? "PASS" : "FAIL"} |`,
      ),
    ].join("\n");
  }
  const marker = target === "python" ? "EVAL:PYTHON" : "EVAL";
  const pattern = new RegExp(`<!-- ${marker}:START -->[\\s\\S]*?<!-- ${marker}:END -->`);
  if (!pattern.test(s)) throw new Error(`README is missing ${marker} markers`);
  const out = s.replace(pattern, `<!-- ${marker}:START -->\n${body}\n<!-- ${marker}:END -->`);
  writeFileSync(readme, out);
}

if (import.meta.main) writeReadme();
