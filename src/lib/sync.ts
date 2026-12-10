import type { SupabaseClient } from "@supabase/supabase-js";

function randomToken(len = 20) {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

/** Reuse a token with >15 min left, otherwise mint a fresh one-hour token. */
export async function getOrCreateSyncToken(supabase: SupabaseClient, userId: string) {
  const soon = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const { data: existing } = await supabase
    .from("sync_tokens")
    .select("token, expires_at")
    .eq("user_id", userId)
    .gt("expires_at", soon)
    .order("expires_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing) return existing.token as string;

  const token = randomToken();
  const { error } = await supabase.from("sync_tokens").insert({ user_id: userId, token });
  if (error) throw error;
  return token;
}

/**
 * Public origin of the app. On Vercel a localhost value (e.g. copied from .env.local) is ignored in
 * favour of the deployment's own production domain, so links never point at the developer's machine.
 */
export function siteUrl() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  const onVercel = !!process.env.VERCEL_ENV;
  if (configured && !(onVercel && /\/\/(localhost|127\.0\.0\.1)(:|$)/.test(configured))) return configured;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return onVercel ? "https://brainiac.vercel.app" : "http://localhost:3000";
}

/** ISO timestamp `hours` ago; used to scope which sync jobs the progress UI shows. */
export function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}
