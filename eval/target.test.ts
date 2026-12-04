import { test } from "node:test";
import assert from "node:assert/strict";
import { evalConfig } from "./target";

test("Python eval uses root API paths and a separate results file", () => {
  const config = evalConfig({ EVAL_TARGET: "python", BASE_URL: "http://localhost:8000/" });
  assert.equal(config.base, "http://localhost:8000");
  assert.equal(config.prefix, "");
  assert.equal(config.resultsFile, "results.python.json");
});

test("TypeScript eval keeps its existing paths and results file", () => {
  const config = evalConfig({});
  assert.equal(config.base, "http://localhost:8080");
  assert.equal(config.prefix, "/api/public");
  assert.equal(config.resultsFile, "results.json");
});

test("Python eval requires an explicit BASE_URL", () => {
  assert.throws(() => evalConfig({ EVAL_TARGET: "python" }), /Set BASE_URL/);
});
