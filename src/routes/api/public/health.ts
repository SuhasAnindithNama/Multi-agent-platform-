import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/health")({
  server: {
    handlers: {
      GET: async () => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error } = await supabaseAdmin.from("documents").select("id", { head: true, count: "exact" }).limit(1);
        const status = { database: error ? "down" : "ok", vector_store: error ? "down" : "ok" };
        return Response.json(status, { status: error ? 503 : 200 });
      },
    },
  },
});
