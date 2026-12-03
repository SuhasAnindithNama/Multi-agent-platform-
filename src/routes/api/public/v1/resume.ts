import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "crypto";
import { profileSchema } from "@/lib/resume/schema";
import { log, orchestrate } from "@/lib/resume/agents.server";

function authorized(request: Request): boolean {
  const expected = process.env["RESUME_API_KEY"];
  if (!expected) return false;
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(token), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const Route = createFileRoute("/api/public/v1/resume")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorized(request)) {
          log("error", "auth.rejected", { path: "/api/public/v1/resume" });
          return Response.json({ status: "error", error: "Unauthorized" }, { status: 401 });
        }
        let body: unknown;
        try { body = await request.json(); } catch { return Response.json({ status: "error", error: "Invalid JSON" }, { status: 400 }); }
        const parsed = profileSchema.safeParse(body);
        if (!parsed.success) return Response.json({ status: "error", error: "Validation failed", details: parsed.error.issues }, { status: 422 });
        const result = await orchestrate(parsed.data, "api-key");
        return Response.json(result, { status: result.status === "success" ? 200 : 502, headers: { "x-request-id": result.request_id } });
      },
    },
  },
});
