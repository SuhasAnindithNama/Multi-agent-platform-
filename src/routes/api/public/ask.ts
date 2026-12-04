import { createFileRoute } from "@tanstack/react-router";
import { askSchema } from "@/lib/grounded/core";
import { apiCtx, checkApiKey, unavailable } from "@/lib/grounded/api.server";
import { ConfigError, ask } from "@/lib/grounded/agents.server";

export const Route = createFileRoute("/api/public/ask")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = checkApiKey(request);
        if (denied) return denied;
        const parsed = askSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ error: "Send {\"question\": \"...\"}" }, { status: 400 });
        try {
          return Response.json(await ask(await apiCtx(), parsed.data.question));
        } catch (e) {
          if (e instanceof ConfigError) return Response.json({ error: e.message }, { status: 500 });
          return unavailable(e);
        }
      },
    },
  },
});
