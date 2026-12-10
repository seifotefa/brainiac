"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Logo } from "@/components/Logo";
import { FadeUp } from "@/components/FadeUp";
import { createClient } from "@/lib/supabase/client";

function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" width="17" height="17" aria-hidden fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function CallbackError({ hidden }: { hidden: boolean }) {
  const failed = useSearchParams().get("error") === "auth";
  if (!failed || hidden) return null;
  return <p className="font-mono text-xs text-[#e88a68]">GitHub sign-in didn&apos;t finish. Try once more.</p>;
}

export default function Login() {
  const router = useRouter();
  const [busy, setBusy] = useState<"github" | "anon" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const supabase = createClient();

  async function github() {
    setBusy("github");
    setError(null);
    // Let the client finish recovering any old session first: if that fails it clears stored PKCE
    // verifiers, which must not happen after signInWithOAuth has stored this flow's verifier.
    await supabase.auth.getSession();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "github",
      options: { redirectTo: `${window.location.origin}/auth/callback`, scopes: "read:user" },
    });
    if (error) {
      setError(error.message);
      setBusy(null);
    }
  }

  async function anon() {
    setBusy("anon");
    setError(null);
    const { error } = await supabase.auth.signInAnonymously();
    if (error) {
      setError(error.message);
      setBusy(null);
      return;
    }
    router.replace("/app");
    router.refresh();
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-5 text-center">
      <Link href="/" className="label-mono absolute left-5 top-6 transition-colors hover:text-fg sm:left-8">
        ← Brainiac
      </Link>
      <FadeUp immediate>
        <Logo size={64} glow />
      </FadeUp>
      <FadeUp immediate delay={0.06}>
        <h1 className="mt-10 text-4xl font-medium tracking-[-0.03em] sm:text-5xl">Meet your replacement.</h1>
        <p className="mx-auto mt-4 max-w-sm text-fg-2">
          Sign in with GitHub. It&apos;s the last decision you&apos;ll make on your own.
        </p>
      </FadeUp>
      <FadeUp immediate delay={0.12} className="mt-10 flex w-full max-w-xs flex-col items-center gap-5">
        <button onClick={github} disabled={!!busy} className="btn btn-primary w-full">
          <GitHubIcon />
          {busy === "github" ? "Opening GitHub…" : "Continue with GitHub"}
        </button>
        <button
          onClick={anon}
          disabled={!!busy}
          className="text-sm text-fg-3 underline decoration-line-strong underline-offset-4 transition-colors hover:text-fg-2"
        >
          {busy === "anon" ? "Creating a brain…" : "Just let me try it"}
        </button>
        {error && <p className="font-mono text-xs text-[#e88a68]">{error}</p>}
        <Suspense>
          <CallbackError hidden={!!busy || !!error} />
        </Suspense>
      </FadeUp>
      <p className="label-mono absolute bottom-8">Read-only. We never write to your repos.</p>
    </main>
  );
}
