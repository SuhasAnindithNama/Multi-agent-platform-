import { createFileRoute } from "@tanstack/react-router";
import { uploadSchema } from "@/lib/grounded/core";
import { apiCtx, checkApiKey, unavailable } from "@/lib/grounded/api.server";
import { ingest } from "@/lib/grounded/agents.server";

export const Route = createFileRoute("/api/public/documents")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = checkApiKey(request);
        if (denied) return denied;
        let input: unknown;
        const type = request.headers.get("content-type") ?? "";
        if (type.includes("multipart/form-data")) {
          const file = (await request.formData()).get("file");
          if (!(file instanceof File)) return Response.json({ error: "Send a 'file' field" }, { status: 400 });
          input = { name: file.name, text: await file.text() };
        } else input = await request.json().catch(() => null);
        const parsed = uploadSchema.safeParse(input);
        if (!parsed.success) return Response.json({ error: "Invalid file", details: parsed.error.flatten() }, { status: 400 });
        try {
          const r = await ingest(await apiCtx(), parsed.data.name, parsed.data.text);
          return Response.json(r, { status: r.duplicate ? 200 : 201 });
        } catch (e) { return unavailable(e); }
      },
    },
  },
});
