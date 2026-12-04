import { createFileRoute } from "@tanstack/react-router";
import { compareSchema } from "@/lib/grounded/core";
import { apiCtx, checkApiKey, unavailable } from "@/lib/grounded/api.server";
import { ConfigError, compare } from "@/lib/grounded/agents.server";

export const Route = createFileRoute("/api/public/compare")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = checkApiKey(request);
        if (denied) return denied;
        const parsed = compareSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ error: "Send {\"question\", \"document_a\", \"document_b\"} with two different document ids" }, { status: 400 });
        try {
          return Response.json(await compare(await apiCtx(), parsed.data.question, parsed.data.document_a, parsed.data.document_b));
        } catch (e) {
          if (e instanceof ConfigError) return Response.json({ error: e.message }, { status: 500 });
          if (e instanceof Error && e.message === "Both documents must exist.") return Response.json({ error: e.message }, { status: 404 });
          return unavailable(e);
        }
      },
    },
  },
});
