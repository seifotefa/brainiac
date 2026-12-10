import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
        },
      },
    },
  );

  const { data } = await supabase.auth.getClaims();
  const signedIn = !!data?.claims;
  const path = request.nextUrl.pathname;

  if (path.startsWith("/app") && !signedIn) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (path === "/login" && signedIn) {
    return NextResponse.redirect(new URL("/app", request.url));
  }
  return response;
}

export const config = {
  // Not /auth/*: refreshing a stale session there would delete the PKCE verifier the OAuth
  // callback needs (supabase-js clears verifiers when it drops a session).
  matcher: ["/app/:path*", "/login"],
};
