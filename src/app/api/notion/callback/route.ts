// GET /api/notion/callback → swap the OAuth code for a token, hand it to the notion-sync Edge Function.
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const back = (status: string) => {
    const res = NextResponse.redirect(`${origin}/app/profile?notion=${status}`);
    res.cookies.delete({ name: "notion_oauth_state", path: "/api/notion" });
    return res;
  };

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  if (searchParams.get("error") || !code) return back("cancelled");
  if (!state || state !== request.cookies.get("notion_oauth_state")?.value) return back("error");

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getSession();
  const session = auth.session;
  if (!session) return NextResponse.redirect(`${origin}/login`);

  const basic = Buffer.from(`${process.env.NOTION_CLIENT_ID}:${process.env.NOTION_CLIENT_SECRET}`).toString("base64");
  const tokenRes = await fetch("https://api.notion.com/v1/oauth/token", {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/json", "Notion-Version": "2022-06-28" },
    body: JSON.stringify({ grant_type: "authorization_code", code, redirect_uri: `${origin}/api/notion/callback` }),
  });
  if (!tokenRes.ok) return back("error");
  const token = (await tokenRes.json()) as { access_token: string; workspace_id?: string; workspace_name?: string };

  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/notion-sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
        apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      },
      body: JSON.stringify({
        access_token: token.access_token,
        workspace_id: token.workspace_id ?? null,
        workspace_name: token.workspace_name ?? null,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return back("error");
  } catch {
    return back("error");
  }

  return back("connected");
}
