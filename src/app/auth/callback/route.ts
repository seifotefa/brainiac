import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

// A leftover session from an earlier sign-in (expired, revoked, or its user deleted). If the auth
// client loads it and the refresh fails, supabase-js tears the session down and deletes every PKCE
// code verifier with it, so the exchange below fails and the user is bounced back to /login.
const SESSION_COOKIE = /-auth-token(\.\d+)?$/;

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  if (!code) return NextResponse.redirect(`${origin}/login`);

  const cookieStore = await cookies();
  // Clear the stale session so the new one fully replaces it (including old chunk cookies).
  for (const c of cookieStore.getAll()) if (SESSION_COOKIE.test(c.name)) cookieStore.delete(c.name);

  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      // Only the PKCE verifier cookies matter here; never hand the client the old session.
      getAll: () => cookieStore.getAll().filter((c) => !SESSION_COOKIE.test(c.name)),
      setAll: (toSet) => toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options)),
    },
  });
  const flowId = searchParams.get("sb_flow_id") ?? undefined;
  const { data, error } = await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
  if (error || !data.session) return NextResponse.redirect(`${origin}/login?error=auth`);

  // provider_token only exists right now, straight after the GitHub handshake. github-sync creates
  // its sync_jobs row before replying (the work runs in the background), so the profile page's
  // live progress picks it up on first render.
  const providerToken = data.session.provider_token;
  if (providerToken) {
    try {
      await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/github-sync`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${data.session.access_token}`,
          apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        },
        body: JSON.stringify({ provider_token: providerToken }),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      // GitHub sync is best-effort; the user can still feed the brain locally.
    }
  }

  return NextResponse.redirect(`${origin}/app/profile`);
}
