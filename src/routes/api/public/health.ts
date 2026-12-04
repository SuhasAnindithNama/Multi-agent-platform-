import { createFileRoute } from "@tanstack/react-router";
import { apiCtx } from "@/lib/grounded/api.server";

export const Route = createFileRoute("/api/public/health")({
  server: {
    handlers: {
      GET: async () => {
        let error: unknown = null;
        try {
          const { db } = await apiCtx();
          ({ error } = await db.from("documents").select("id", { head: true, count: "exact" }).limit(1));
        } catch (e) { error = e; }
        const status = { database: error ? "down" : "ok", vector_store: error ? "down" : "ok" };
        return Response.json(status, { status: error ? 503 : 200 });
      },
    },
  },
});
