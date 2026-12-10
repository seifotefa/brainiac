import Link from "next/link";
import { Logo, Wordmark } from "@/components/Logo";
import { FadeUp } from "@/components/FadeUp";
import { Demo } from "@/components/landing/Demo";

const REPO = "https://github.com/seifotefa/brainiac";

const steps = [
  { n: "01", title: "Sign in", body: "With GitHub. Last decision you'll make." },
  { n: "02", title: "Run one command", body: "We find your Claude Code and Codex history. You go get coffee." },
  { n: "03", title: "Ask your brain", body: "It knows what you built, broke, and promised to fix." },
];

export default function Home() {
  return (
    <main className="overflow-x-clip">
      {/* Nav */}
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Link href="/" aria-label="Brainiac home">
          <Wordmark />
        </Link>
        <nav className="flex items-center gap-2 sm:gap-6">
          <a href="#how" className="hidden text-sm text-fg-2 transition-colors hover:text-fg sm:inline">
            How it works
          </a>
          <Link href="/login" className="btn btn-secondary btn-sm">
            Sign in
          </Link>
        </nav>
      </header>

      {/* Hero */}
      <section className="mx-auto flex max-w-6xl flex-col items-center px-5 pt-20 text-center sm:px-8 sm:pt-28">
        <FadeUp immediate>
          <Logo size={88} glow />
        </FadeUp>
        <FadeUp immediate delay={0.08}>
          <p className="label-mono mt-10">Brainiac · v1 · your replacement</p>
        </FadeUp>
        <FadeUp immediate delay={0.12}>
          <h1 className="headline mt-5 max-w-[14ch] sm:max-w-none">
            One brain.
            <br className="sm:hidden" /> <span className="text-fg-2">All your intelligence.</span>
          </h1>
        </FadeUp>
        <FadeUp immediate delay={0.18}>
          <p className="mx-auto mt-6 max-w-[560px] text-[17px] leading-relaxed text-fg-2 sm:text-lg">
            Brainiac absorbs every Claude Code and Codex session and your GitHub, then answers anything about your
            work. You&apos;re just the human proxy now.
          </p>
        </FadeUp>
        <FadeUp immediate delay={0.24}>
          <div className="mt-10 flex flex-col items-center gap-3 sm:flex-row">
            <Link href="/login" className="btn btn-primary">
              Try it now <span aria-hidden>→</span>
            </Link>
            <a href="#how" className="btn btn-secondary">
              See how it works <span aria-hidden>↓</span>
            </a>
          </div>
        </FadeUp>
      </section>

      {/* Demo */}
      <section className="mx-auto mt-24 max-w-5xl px-5 sm:mt-28 sm:px-8">
        <FadeUp>
          <Demo />
        </FadeUp>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto max-w-6xl scroll-mt-16 px-5 pt-36 sm:px-8 sm:pt-44">
        <FadeUp>
          <p className="label-mono text-center">How it works</p>
          <h2 className="mx-auto mt-4 max-w-xl text-center text-3xl font-medium tracking-[-0.03em] sm:text-[44px] sm:leading-[1.08]">
            Three steps. Two of them are optional for your ego.
          </h2>
        </FadeUp>
        <div className="mt-16 grid gap-4 sm:grid-cols-3">
          {steps.map((s, i) => (
            <FadeUp key={s.n} delay={i * 0.08}>
              <div className="card card-hover h-full p-7">
                <span className="font-mono text-xs tracking-[0.08em] text-gold">{s.n}</span>
                <h3 className="mt-10 text-lg font-medium tracking-[-0.02em]">{s.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-fg-2">{s.body}</p>
              </div>
            </FadeUp>
          ))}
        </div>
      </section>

      {/* Closing CTA */}
      <section className="mx-auto max-w-6xl px-5 pt-40 text-center sm:px-8 sm:pt-48">
        <FadeUp>
          <h2 className="mx-auto max-w-2xl text-3xl font-medium tracking-[-0.03em] sm:text-5xl sm:leading-[1.05]">
            Your brain called.
            <br />
            <span className="text-fg-2">It&apos;s being replaced.</span>
          </h2>
          <Link href="/login" className="btn btn-primary mt-10">
            Try it now <span aria-hidden>→</span>
          </Link>
        </FadeUp>
      </section>

      {/* Footer */}
      <footer className="mx-auto mt-40 flex max-w-6xl flex-col items-center justify-between gap-4 border-t border-line px-5 py-10 text-sm text-fg-3 sm:flex-row sm:px-8">
        <span>No humans were needed in the making of this decision.</span>
        <a href={REPO} className="font-mono text-xs tracking-[0.08em] uppercase transition-colors hover:text-fg">
          GitHub ↗
        </a>
      </footer>
    </main>
  );
}
