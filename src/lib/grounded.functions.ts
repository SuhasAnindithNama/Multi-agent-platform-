import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { askSchema, compareSchema, uploadSchema } from "./grounded/core";
import { ask, compare, ingest } from "./grounded/agents.server";

export const uploadDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => uploadSchema.parse(d))
  .handler(async ({ data, context }) => ingest({ db: context.supabase, userId: context.userId }, data.name, data.text));

export const askQuestion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => askSchema.parse(d))
  .handler(async ({ data, context }) => ask({ db: context.supabase, userId: context.userId }, data.question));

export const compareDocuments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => compareSchema.parse(d))
  .handler(async ({ data, context }) => compare({ db: context.supabase, userId: context.userId }, data.question, data.document_a, data.document_b));

export const listDocuments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.from("documents").select("id, name, chunk_count, created_at").order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data;
  });

export const deleteDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("documents").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listRuns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.from("runs").select("id, question, status, workflow, started_at, finished_at").order("started_at", { ascending: false }).limit(20);
    if (error) throw new Error(error.message);
    return data;
  });

export const getRun = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const [run, steps, checks] = await Promise.all([
      db.from("runs").select("id, question, status, workflow, provider, model, answer, reason, started_at, finished_at").eq("id", data.id).maybeSingle(),
      db.from("run_steps").select("id, agent, output, latency_ms, tokens_in, tokens_out, error, created_at").eq("run_id", data.id).order("created_at"),
      db.from("claim_checks").select("id, attempt, claim_index, claim, chunk_id, verdict, reason").eq("run_id", data.id).order("attempt").order("claim_index"),
    ]);
    if (run.error) throw new Error(run.error.message);
    if (!run.data) return null;
    return { run: run.data, steps: steps.data ?? [], claim_checks: checks.data ?? [] };
  });
