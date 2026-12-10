import Link from "next/link";
import { LogoMark } from "@/components/Logo";
import { FadeUp } from "@/components/FadeUp";
import { Demo } from "@/components/landing/Demo";

const REPO = "https://github.com/seifotefa/brainiac";


export default function Home() {
  return (
    <main className="landing overflow-x-clip">
      <div className="relative">
        <div className="hero-grid" aria-hidden />

        {/* Nav */}
        <header className="relative mx-auto flex h-20 max-w-6xl items-center justify-between px-6 sm:px-8">
          <Link href="/" aria-label="Brainiac home" className="inline-flex items-center gap-2.5">
            <LogoMark size={28} />
            <span className="text-[15px] font-medium tracking-[-0.02em] text-fg">Brainiac</span>
          </Link>
          <nav className="flex items-center gap-2 sm:gap-8">
            <Link href="/login" className="btn btn-secondary btn-sm">
              Sign in
            </Link>
          </nav>
        </header>

        {/* Hero */}
        <section className="relative mx-auto flex max-w-6xl flex-col items-center px-6 pt-10 text-center sm:px-8 sm:pt-16">
          <FadeUp immediate>
            <LogoMark size={120} preload className="size-24 sm:size-[120px]" />
          </FadeUp>
          <FadeUp immediate delay={0.06}>
            <h1 className="headline mt-8">
              An MCP for Your <span className="headline-mark">Second Brain</span>.
            </h1>
          </FadeUp>
          <FadeUp immediate delay={0.12}>
            <p className="mx-auto mt-5 max-w-[34ch] text-[17px] leading-relaxed text-fg-2 sm:max-w-none">
              Your Claude Code and Codex sessions, commits, Notion pages and notes in one memory. Any agent can query it.
            </p>
          </FadeUp>
          <FadeUp immediate delay={0.18}>
            <div className="mt-8 flex items-center gap-2">
              <Link href="/login" className="btn btn-primary">
                Try it now <span aria-hidden>→</span>
              </Link>
            </div>
          </FadeUp>
        </section>

        {/* Demo: peeks into the first viewport */}
        <section className="relative mx-auto mt-14 max-w-5xl px-6 sm:mt-16 sm:px-8">
          <FadeUp immediate delay={0.24}>
            <Demo />
          </FadeUp>
        </section>
      </div>

      {/* Closing CTA */}
      <section className="mx-auto max-w-6xl px-6 pt-40 text-center sm:px-8 sm:pt-48">
        <FadeUp>
          <h2 className="mx-auto max-w-2xl text-3xl font-medium tracking-[-0.04em] text-fg sm:text-5xl sm:leading-[1.05]">
            Stop re-explaining your work to every agent.
          </h2>
          <Link href="/login" className="btn btn-primary mt-8">
            Try it now <span aria-hidden>→</span>
          </Link>
        </FadeUp>
      </section>

      {/* Footer */}
      <footer className="mx-auto mt-40 flex max-w-6xl flex-col items-center justify-between gap-4 border-t border-line px-6 py-10 text-sm text-fg-3 sm:flex-row sm:px-8">
        <span>No humans were needed in the making of this decision.</span>
        <a href={REPO} className="font-mono text-xs tracking-[0.08em] uppercase transition-colors hover:text-fg">
          GitHub ↗
        </a>
      </footer>
    </main>
  );
}
