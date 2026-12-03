import { describe, expect, it } from "vitest";
import { chunkText, codeCheck } from "@/lib/grounded/core";

describe("chunkText", () => {
  it("keeps chunks near 800 chars with 100 chars of overlap", () => {
    const text = Array.from({ length: 300 }, (_, i) => `word${i}`).join(" ");
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.end - c.start).toBeLessThanOrEqual(800);
    expect(chunks[0]!.end - chunks[1]!.start).toBe(100);
  });
  it("splits on a paragraph boundary when one is available", () => {
    const text = "a".repeat(600) + "\n\n" + "b".repeat(600);
    expect(chunkText(text)[0]!.text).toBe("a".repeat(600));
  });
});

describe("codeCheck", () => {
  const retrieved = new Set(["P1", "P2"]);
  it("rejects a claim that cites nothing", () => {
    expect(codeCheck([{ claim: "x", citations: [] }], retrieved)[0]!.ok).toBe(false);
  });
  it("rejects a claim citing a passage that was not retrieved", () => {
    expect(codeCheck([{ claim: "x", citations: ["P1", "P9"] }], retrieved)[0]!.ok).toBe(false);
  });
  it("accepts a claim citing retrieved passages", () => {
    expect(codeCheck([{ claim: "x", citations: ["P2"] }], retrieved)[0]!.ok).toBe(true);
  });
});
