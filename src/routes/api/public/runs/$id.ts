import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { API_OWNER_ID, checkApiKey, unavailable } from "@/lib/grounded/api.server";

export const Route = createFileRoute("/api/public/runs/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const denied = checkApiKey(request);
        if (denied) return denied;
        if (!z.string().uuid().safeParse(params.id).success) return Response.json({ error: "Invalid run id" }, { status: 400 });
        try {
          const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
          const run = await db.from("runs").select("id, question, status, workflow, provider, model, answer, reason, started_at, finished_at").eq("id", params.id).eq("user_id", API_OWNER_ID).maybeSingle();
          if (run.error) throw run.error;
          if (!run.data) return Response.json({ error: "Run not found" }, { status: 404 });
          const [steps, checks] = await Promise.all([
            db.from("run_steps").select("agent, workflow, input, output, latency_ms, tokens_in, tokens_out, error, created_at").eq("run_id", params.id).order("created_at"),
            db.from("claim_checks").select("attempt, claim_index, claim, chunk_id, verdict, reason").eq("run_id", params.id).order("attempt").order("claim_index"),
          ]);
          return Response.json({ run: run.data, steps: steps.data ?? [], claim_checks: checks.data ?? [] });
        } catch (e) { return unavailable(e); }
      },
    },
  },
});
