import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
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

/**
 * Who the outside API runs as.
 * - SUPABASE_SERVICE_ROLE_KEY set (Lovable-hosted): service role, fixed API_OWNER_ID.
 * - Otherwise (self-hosted Docker against Lovable Cloud): signs in as a real app account
 *   (GROUNDED_API_USER_EMAIL / GROUNDED_API_USER_PASSWORD) with the publishable key, so RLS applies.
 */
export async function apiCtx() {
  if (process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return { db: supabaseAdmin, userId: API_OWNER_ID };
  }
  return apiUserCtx();
}

type Ctx = { db: SupabaseClient<Database>; userId: string; expiresAt: number };
let cached: Ctx | null = null;

async function apiUserCtx() {
  if (cached && cached.expiresAt - Date.now() > 60_000) return { db: cached.db, userId: cached.userId };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const email = process.env["GROUNDED_API_USER_EMAIL"], password = process.env["GROUNDED_API_USER_PASSWORD"];
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be set");
  if (!email || !password) throw new Error("Set GROUNDED_API_USER_EMAIL and GROUNDED_API_USER_PASSWORD (or SUPABASE_SERVICE_ROLE_KEY)");
  const db = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`API user sign-in failed: ${error?.message ?? "no session"}`);
  cached = { db, userId: data.user.id, expiresAt: (data.session.expires_at ?? 0) * 1000 };
  return { db, userId: cached.userId };
}

export const unavailable = (e: unknown) => {
  console.error(JSON.stringify({ level: "error", service: "grounded-answers", event: "api.unavailable", error: String(e) }));
  return Response.json({ error: "A dependency is unavailable" }, { status: 503 });
};
