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
