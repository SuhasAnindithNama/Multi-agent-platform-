import { z } from "zod";

/** Chunking settings — settings, not constants (per design). */
export const CHUNK_SIZE = 800;
export const CHUNK_OVERLAP = 100;
export const TOP_K = 6;
/** Cosine distance above which a passage counts as not relevant. */
export const MAX_DISTANCE = 0.6;

export type Chunk = { text: string; start: number; end: number };

/** ~800-char chunks with 100-char overlap, preferring paragraph, then line, then word boundaries. */
export function chunkText(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): Chunk[] {
  const out: Chunk[] = [];
  let pos = 0;
  while (pos < text.length) {
    let end = Math.min(pos + size, text.length);
    if (end < text.length) {
      const window = text.slice(pos + Math.floor(size / 2), end);
      for (const sep of ["\n\n", "\n", " "]) {
        const i = window.lastIndexOf(sep);
        if (i >= 0) { end = pos + Math.floor(size / 2) + i + sep.length; break; }
      }
    }
    const slice = text.slice(pos, end);
    if (slice.trim()) out.push({ text: slice.trim(), start: pos, end });
    if (end >= text.length) break;
    pos = Math.max(end - overlap, pos + 1);
  }
  return out;
}

export type DraftClaim = { claim: string; citations: string[] };
export type CodeVerdict = { index: number; ok: boolean; reason: string };

/** Verifier step 1: every claim must cite at least one passage label that was actually retrieved. */
export function codeCheck(claims: DraftClaim[], retrievedLabels: Set<string>): CodeVerdict[] {
  return claims.map((c, index) => {
    if (c.citations.length === 0) return { index, ok: false, reason: "Claim cites no passage." };
    const unknown = c.citations.filter((l) => !retrievedLabels.has(l));
    if (unknown.length) return { index, ok: false, reason: `Cites passages that were not retrieved: ${unknown.join(", ")}.` };
    return { index, ok: true, reason: "Citations refer to retrieved passages." };
  });
}

export const uploadSchema = z.object({
  name: z.string().trim().min(1).max(200).refine((n) => /\.(md|txt)$/i.test(n), "Only .md and .txt files"),
  text: z.string().min(1).max(300_000),
});
export const askSchema = z.object({ question: z.string().trim().min(3).max(2000) });

export type Citation = { chunk_id: string; document: string; quote: string };
export type AnswerClaim = { claim: string; citations: Citation[] };
export type AskResult = {
  run_id: string;
  status: "passed" | "insufficient_evidence" | "error";
  answer: AnswerClaim[];
  reason?: string;
};

export const compareSchema = z.object({
  question: z.string().trim().min(3).max(2000),
  document_a: z.string().uuid(),
  document_b: z.string().uuid(),
}).refine((d) => d.document_a !== d.document_b, "Pick two different documents");

export type CompareAnswer = { agreements: AnswerClaim[]; differences: AnswerClaim[] };
export type CompareResult = {
  run_id: string;
  status: AskResult["status"];
  answer: CompareAnswer;
  reason?: string;
};

export type LabeledPassage<P> = P & { label: string };
/** Labels passages P1..Pn across both documents; only these labels count as retrieved for the code check. */
export function labelPassages<P>(groups: P[][]): LabeledPassage<P>[] {
  return groups.flat().map((p, i) => ({ ...p, label: `P${i + 1}` }));
}

/** Minimal structural check of a model's JSON against the schema's top-level required keys. */
export function matchesShape(value: unknown, schema: { required?: unknown; properties?: unknown }): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const req = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  const props = (schema.properties ?? {}) as Record<string, { type?: string }>;
  return req.every((k) => {
    const v = (value as Record<string, unknown>)[k];
    const t = props[k]?.type;
    if (v === undefined) return false;
    if (t === "array") return Array.isArray(v);
    if (t === "integer") return Number.isInteger(v);
    if (t === "object") return typeof v === "object" && v !== null;
    return t ? typeof v === t : true;
  });
}
