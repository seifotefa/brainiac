// GET /api/notion/connect → Notion's OAuth consent screen. The user picks which pages Brainiac may read.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { origin } = new URL(request.url);
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(`${origin}/login`);

  const clientId = process.env.NOTION_CLIENT_ID;
  if (!clientId || !process.env.NOTION_CLIENT_SECRET) {
    return NextResponse.redirect(`${origin}/app/profile?notion=unconfigured`);
  }

  const state = crypto.randomUUID();
  const url = new URL("https://api.notion.com/v1/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("owner", "user");
  url.searchParams.set("redirect_uri", `${origin}/api/notion/callback`);
  url.searchParams.set("state", state);

  const res = NextResponse.redirect(url);
  res.cookies.set("notion_oauth_state", state, {
    httpOnly: true,
    secure: origin.startsWith("https://"),
    sameSite: "lax",
    path: "/api/notion",
    maxAge: 600,
  });
  return res;
}
