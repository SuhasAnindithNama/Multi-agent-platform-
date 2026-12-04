export type EvalTarget = "typescript" | "python";

export function evalConfig(env: Record<string, string | undefined>) {
  const target = env["EVAL_TARGET"]?.trim() || "typescript";
  if (target !== "typescript" && target !== "python") {
    throw new Error("EVAL_TARGET must be typescript or python");
  }
  const base = (
    env["BASE_URL"]?.trim() || (target === "python" ? "" : "http://localhost:8080")
  ).replace(/\/$/, "");
  if (!base) throw new Error("Set BASE_URL to the Python service URL");
  const url = new URL(base);
  if (!["http:", "https:"].includes(url.protocol))
    throw new Error("BASE_URL must use HTTP or HTTPS");
  return {
    target: target as EvalTarget,
    base,
    prefix: target === "python" ? "" : "/api/public",
    resultsFile: target === "python" ? "results.python.json" : "results.json",
  };
}
