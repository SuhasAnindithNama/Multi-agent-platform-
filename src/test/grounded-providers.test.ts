import { describe, expect, it, vi } from "vitest";

vi.mock("@lovable.dev/ai-gateway", () => ({
  GatewayError: class extends Error {},
  generateEmbeddings: vi.fn(),
  streamResponse: vi.fn(),
}));

import { ConfigError, MODEL, callModel, selectProvider, type RawCall } from "@/lib/grounded/agents.server";
import { codeCheck, labelPassages } from "@/lib/grounded/core";

describe("selectProvider", () => {
  it("defaults to the gateway when LLM_PROVIDER is unset", () => {
    expect(selectProvider({})).toEqual({ provider: "gateway", model: MODEL });
  });
  it("uses Anthropic with the model from ANTHROPIC_MODEL", () => {
    const c = selectProvider({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "k", ANTHROPIC_MODEL: "claude-x" });
    expect(c.provider).toBe("anthropic");
    expect(c.model).toBe("claude-x");
  });
  it("fails clearly instead of falling back when ANTHROPIC_API_KEY is missing", () => {
    expect(() => selectProvider({ LLM_PROVIDER: "anthropic", ANTHROPIC_MODEL: "claude-x" })).toThrow(ConfigError);
    expect(() => selectProvider({ LLM_PROVIDER: "anthropic", ANTHROPIC_MODEL: "claude-x" })).toThrow(/ANTHROPIC_API_KEY/);
  });
  it("rejects an unknown provider", () => {
    expect(() => selectProvider({ LLM_PROVIDER: "other" })).toThrow(ConfigError);
  });
});

describe("callModel retry on invalid model output", () => {
  const schema = { type: "object", properties: { claims: { type: "array" } }, required: ["claims"], additionalProperties: false };
  it("re-asks exactly once after an invalid JSON response, then succeeds", async () => {
    const raw = vi.fn<RawCall>()
      .mockResolvedValueOnce({ text: "{not json", tokens_in: 1, tokens_out: 1 })
      .mockResolvedValueOnce({ text: '{"claims":[]}', tokens_in: 1, tokens_out: 1 });
    const r = await callModel<{ claims: unknown[] }>(raw, "answerer", "x", {}, schema);
    expect(r.out).toEqual({ claims: [] });
    expect(raw).toHaveBeenCalledTimes(2);
  });
  it("gives up after the second invalid response without a third call", async () => {
    const raw = vi.fn<RawCall>().mockResolvedValue({ text: '{"wrong":1}', tokens_in: null, tokens_out: null });
    await expect(callModel(raw, "answerer", "x", {}, schema)).rejects.toThrow(/invalid JSON twice/);
    expect(raw).toHaveBeenCalledTimes(2);
  });
});

describe("compare workflow citation rejection", () => {
  const a = [{ id: "a1", doc: "A" }, { id: "a2", doc: "A" }];
  const b = [{ id: "b1", doc: "B" }];
  const labels = new Set(labelPassages([a, b]).map((p) => p.label));
  it("labels passages from both documents only", () => {
    expect([...labels]).toEqual(["P1", "P2", "P3"]);
  });
  it("rejects an agreement or difference citing a chunk outside the two documents", () => {
    const v = codeCheck([
      { claim: "both say 14 days", citations: ["P1", "P3"] },
      { claim: "from another document", citations: ["P4"] },
      { claim: "uncited difference", citations: [] },
    ], labels);
    expect(v.map((x) => x.ok)).toEqual([true, false, false]);
  });
});
