import { z } from "zod";

export const profileSchema = z.object({
  full_name: z.string().trim().min(1).max(120),
  target_role: z.string().trim().min(1).max(120),
  email: z.string().trim().max(200).optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(80).default([]),
  experience: z
    .array(
      z.object({
        title: z.string().max(120),
        company: z.string().max(120),
        start: z.string().max(40),
        end: z.string().max(40),
        description: z.string().max(3000),
      }),
    )
    .max(20)
    .default([]),
  projects: z.array(z.object({ name: z.string().max(120), description: z.string().max(2000) })).max(20).default([]),
  education: z.array(z.string().max(300)).max(10).default([]),
  certifications: z.array(z.string().max(200)).max(20).default([]),
  job_description: z.string().max(8000).optional(),
});
export type Profile = z.infer<typeof profileSchema>;

export type ProfileAnalysis = {
  candidate_level: string;
  primary_domain: string;
  years_experience: number;
  strengths: string[];
  gaps: string[];
};
export type AtsAnalysis = {
  ats_score: number;
  matched_keywords: string[];
  missing_keywords: string[];
  formatting_suggestions: string[];
  role_targeting: string;
};
export type ResumeDraft = {
  professional_summary: string;
  experience: { title: string; company: string; dates: string; bullets: string[] }[];
  skills: string[];
  projects: { name: string; description: string }[];
};
export type Review = {
  approved: boolean;
  quality_score: number;
  issues: { category: "grammar" | "consistency" | "formatting" | "professionalism"; detail: string }[];
  final_resume: ResumeDraft;
};
export type AgentTrace = { agent: string; status: "ok" | "error"; duration_ms: number };
export type ResumeResult = {
  request_id: string;
  status: "success" | "error";
  model: string;
  profile_analysis?: ProfileAnalysis;
  ats_optimization?: AtsAnalysis;
  resume?: ResumeDraft;
  review?: Omit<Review, "final_resume">;
  trace: AgentTrace[];
  total_duration_ms: number;
  error?: string;
};
