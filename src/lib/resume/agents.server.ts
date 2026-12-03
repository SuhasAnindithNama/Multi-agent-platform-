import { GatewayError, streamResponse } from "@lovable.dev/ai-gateway";
import type { AgentTrace, AtsAnalysis, Profile, ProfileAnalysis, ResumeDraft, ResumeResult, Review } from "./schema";

export const MODEL = "openai/gpt-6.1-sol" as const;

type JsonSchema = Record<string, unknown>;
const str = { type: "string" };
const strArr = { type: "array", items: str };
const obj = (properties: Record<string, unknown>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

/** Structured JSON log line — picked up by the platform's server logs. */
export function log(level: "info" | "error", event: string, fields: Record<string, unknown>) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, service: "resume-orchestrator", event, ...fields });
  if (level === "error") console.error(line);
  else console.log(line);
}

async function runAgent<T>(name: string, instructions: string, input: unknown, schema: JsonSchema): Promise<T> {
  const stream = await streamResponse({
    model: MODEL,
    instructions,
    input: [{ role: "user", content: JSON.stringify(input) }],
    text: { format: { type: "json_schema", name: name.replace(/\W/g, "_"), schema, strict: true } },
  });
  let text = "";
  for await (const ev of stream) {
    if (ev.type === "response.output_text.delta") text += ev.delta;
    if (ev.type === "response.refusal.done") throw new Error(`${name} refused the request`);
  }
  return JSON.parse(text) as T;
}

const draftSchema = obj({
  professional_summary: str,
  experience: { type: "array", items: obj({ title: str, company: str, dates: str, bullets: strArr }) },
  skills: strArr,
  projects: { type: "array", items: obj({ name: str, description: str }) },
});

export const profileAnalyzer = (p: Profile) =>
  runAgent<ProfileAnalysis>(
    "profile_analyzer",
    "You are the Profile Analyzer Agent. Analyze the candidate's skills, experience, projects, education and certifications. Determine candidate_level (Entry-Level, Mid-Level, Senior, Lead, Executive), primary_domain, total years_experience (integer, from dates), key strengths and gaps for the target role.",
    p,
    obj({ candidate_level: str, primary_domain: str, years_experience: { type: "integer" }, strengths: strArr, gaps: strArr }),
  );

export const atsOptimizer = (p: Profile, a: ProfileAnalysis) =>
  runAgent<AtsAnalysis>(
    "ats_optimizer",
    "You are the ATS Optimization Agent. Using the profile, its analysis and the job description if provided (else typical postings for the target role), identify ATS keywords already matched and missing, give an ats_score 0-100 for the current profile, formatting suggestions, and a one-sentence role_targeting recommendation.",
    { profile: p, analysis: a },
    obj({ ats_score: { type: "integer" }, matched_keywords: strArr, missing_keywords: strArr, formatting_suggestions: strArr, role_targeting: str }),
  );

export const resumeWriter = (p: Profile, a: ProfileAnalysis, ats: AtsAnalysis) =>
  runAgent<ResumeDraft>(
    "resume_writer",
    "You are the Resume Writer Agent. Write a professional summary (3-4 sentences), 3-5 achievement-oriented experience bullets per role (strong action verbs, quantified where the source supports it — never invent numbers or employers), a skills section that naturally incorporates relevant missing keywords only when the candidate's background supports them, and concise project descriptions.",
    { profile: p, analysis: a, ats },
    draftSchema,
  );

export const reviewer = (p: Profile, draft: ResumeDraft) =>
  runAgent<Review>(
    "reviewer",
    "You are the Reviewer Agent. Validate the resume draft for grammar, consistency (tense, dates, formatting of titles), formatting structure and enterprise professionalism, and check it does not claim anything absent from the source profile. List issues found, give quality_score 0-100, set approved, and return final_resume with all issues corrected.",
    { source_profile: p, draft },
    obj({
      approved: { type: "boolean" },
      quality_score: { type: "integer" },
      issues: { type: "array", items: obj({ category: { type: "string", enum: ["grammar", "consistency", "formatting", "professionalism"] }, detail: str }) },
      final_resume: draftSchema,
    }),
  );

/** Orchestrator: runs the four agents in sequence and assembles the structured response. */
export async function orchestrate(profile: Profile, caller: string): Promise<ResumeResult> {
  const request_id = crypto.randomUUID();
  const started = Date.now();
  const trace: AgentTrace[] = [];
  log("info", "request.received", { request_id, caller, target_role: profile.target_role });

  async function step<T>(agent: string, fn: () => Promise<T>): Promise<T> {
    const t = Date.now();
    try {
      const out = await fn();
      trace.push({ agent, status: "ok", duration_ms: Date.now() - t });
      log("info", "agent.completed", { request_id, agent, duration_ms: Date.now() - t });
      return out;
    } catch (e) {
      trace.push({ agent, status: "error", duration_ms: Date.now() - t });
      log("error", "agent.failed", {
        request_id,
        agent,
        error: e instanceof GatewayError ? { code: e.code, status: e.httpStatus } : String(e),
      });
      throw e;
    }
  }

  const base = { request_id, model: MODEL, trace };
  try {
    const analysis = await step("Profile Analyzer", () => profileAnalyzer(profile));
    const ats = await step("ATS Optimization", () => atsOptimizer(profile, analysis));
    const draft = await step("Resume Writer", () => resumeWriter(profile, analysis, ats));
    const review = await step("Reviewer", () => reviewer(profile, draft));
    const { final_resume, ...reviewMeta } = review;
    const total_duration_ms = Date.now() - started;
    log("info", "request.completed", { request_id, total_duration_ms, ats_score: ats.ats_score, quality: review.quality_score });
    return { ...base, status: "success", profile_analysis: analysis, ats_optimization: ats, resume: final_resume, review: reviewMeta, total_duration_ms };
  } catch (e) {
    const msg =
      e instanceof GatewayError && e.code === "payment_required"
        ? "AI credits are exhausted. Add credits and try again."
        : e instanceof GatewayError && e.httpStatus === 429
          ? "Too many requests right now. Please wait a moment and try again."
          : "An agent failed to complete. Please try again.";
    return { ...base, status: "error", error: msg, total_duration_ms: Date.now() - started };
  }
}
