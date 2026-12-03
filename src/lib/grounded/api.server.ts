import { timingSafeEqual } from "crypto";

/** Owner id for everything uploaded/asked through the outside API (separate from web accounts). */
export const API_OWNER_ID = "00000000-0000-0000-0000-0000000000a1";

export function checkApiKey(request: Request): Response | null {
  const expected = process.env["GROUNDED_API_KEY"];
  if (!expected) return Response.json({ error: "API key not configured" }, { status: 503 });
  const got = Buffer.from(request.headers.get("x-api-key") ?? "");
  const exp = Buffer.from(expected);
  if (got.length !== exp.length || !timingSafeEqual(got, exp)) return Response.json({ error: "Invalid or missing X-API-Key" }, { status: 401 });
  return null;
}

export async function apiCtx() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { db: supabaseAdmin, userId: API_OWNER_ID };
}

export const unavailable = (e: unknown) => {
  console.error(JSON.stringify({ level: "error", service: "grounded-answers", event: "api.unavailable", error: String(e) }));
  return Response.json({ error: "A dependency is unavailable" }, { status: 503 });
};
