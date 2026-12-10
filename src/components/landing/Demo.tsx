"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

// Autoplaying product preview: a question types in, Brainiac searches, then streams a sourced answer. Loops.
// Every scenario is laid out in the same grid cell from the first render, and unrevealed text is only
// made transparent, so the window never changes size (no layout shift) and the server HTML is never blank.

type Seg = { t: string; em?: "fg" | "mono" };
type Scenario = { q: string; searched: string; answer: Seg[][]; sources: string[] };

const SCENARIOS: Scenario[] = [
  {
    q: "Why did we drop Stripe webhook retries, and did I promise to fix anything?",
    searched: "Searched 3,412 memories · 3 matches · 182 ms",
    answer: [
      [
        { t: "You removed the retry queue on Nov 18", em: "fg" },
        { t: " after duplicate charges showed up in staging. The reasoning is in a Claude Code session in checkout-api, and the change landed in " },
        { t: "4f2c9e1", em: "mono" },
        { t: "." },
      ],
      [
        { t: "The next day you told Codex you'd add idempotency keys before re-enabling retries. " },
        { t: "That's still open.", em: "fg" },
      ],
    ],
    sources: ["Claude Code · checkout-api · Nov 18", "Commit 4f2c9e1", "Codex run · Nov 19"],
  },
  {
    q: "What did I actually ship last week?",
    searched: "Searched 3,412 memories · 5 matches · 164 ms",
    answer: [
      [
        { t: "Three things made it to main:", em: "fg" },
        { t: " the new onboarding flow in web-app (" },
        { t: "a91d03b", em: "mono" },
        { t: "), rate limiting on the public API, and a fix for the flaky auth test you'd been fighting since Tuesday." },
      ],
      [
        { t: "The search reindex you spent two Claude Code sessions on " },
        { t: "never got merged.", em: "fg" },
        { t: " It's sitting on a branch." },
      ],
    ],
    sources: ["Commit a91d03b", "Claude Code · api · Dec 2", "Codex run · Dec 3", "PR #214"],
  },
];

// Timeline (ms) per scenario.
const TYPE_MS = 22; // per character
const SEARCH_MS = 650;
const WORD_MS = 38;
const HOLD_MS = 2600;
const FADE_MS = 350;
const TICK = 30;

function words(s: Scenario) {
  return s.answer.flat().reduce((n, seg) => n + seg.t.split(/(?<=\s)/).length, 0);
}
function timeline(s: Scenario, first: boolean) {
  const typed = first ? 0 : s.q.length * TYPE_MS; // first run starts with the question already in place
  const searchEnd = typed + SEARCH_MS;
  const answerEnd = searchEnd + words(s) * WORD_MS;
  const end = answerEnd + HOLD_MS + FADE_MS;
  return { typed, searchEnd, answerEnd, end };
}

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribeReduced(cb: () => void) {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const getReduced = () => window.matchMedia(REDUCED).matches;

export function Demo() {
  const [idx, setIdx] = useState(0);
  const [t, setT] = useState(0);
  const [first, setFirst] = useState(true);
  const still = useSyncExternalStore(subscribeReduced, getReduced, () => false);

  useEffect(() => {
    if (still) return;
    let origin = performance.now();
    let i = 0;
    let isFirst = true;
    const id = window.setInterval(() => {
      const now = performance.now();
      const elapsed = now - origin;
      if (elapsed >= timeline(SCENARIOS[i], isFirst).end) {
        i = (i + 1) % SCENARIOS.length;
        isFirst = false;
        origin = now;
        setIdx(i);
        setFirst(false);
        setT(0);
      } else {
        setT(elapsed);
      }
    }, TICK);
    return () => window.clearInterval(id);
  }, [still]);

  return (
    <div className="relative">
      <div className="glow-gold absolute -bottom-20 left-1/2 h-56 w-[85%] -translate-x-1/2 rounded-full" aria-hidden />
      <div className="card relative overflow-hidden text-left">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <span className="size-2.5 rounded-full bg-white/10" />
          <span className="size-2.5 rounded-full bg-white/10" />
          <span className="size-2.5 rounded-full bg-white/10" />
          <span className="ml-3 font-mono text-xs text-fg-3">brainiac</span>
        </div>
        <div className="grid p-5 sm:p-8">
          {SCENARIOS.map((s, i) => (
            <Frame
              key={i}
              s={s}
              active={i === idx}
              t={still ? Infinity : t}
              tl={timeline(s, first && i === 0)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function Frame({
  s,
  active,
  t,
  tl,
}: {
  s: Scenario;
  active: boolean;
  t: number;
  tl: ReturnType<typeof timeline>;
}) {
  const chars = tl.typed === 0 ? s.q.length : Math.min(s.q.length, Math.floor(t / TYPE_MS));
  const searching = t >= tl.typed && t < tl.searchEnd;
  const shownWords = t < tl.searchEnd ? 0 : Math.floor((t - tl.searchEnd) / WORD_MS);
  const done = t >= tl.answerEnd;
  const fading = Number.isFinite(t) && t >= tl.end - FADE_MS;
  let w = 0;

  return (
    <div
      className={`space-y-8 [grid-area:1/1] transition-opacity duration-300 ${active && !fading ? "opacity-100" : "opacity-0"} ${active ? "" : "invisible"}`}
      aria-hidden={!active}
    >
      <div className="ml-auto w-fit max-w-[85%] rounded-[10px] border border-line bg-surface-2 px-4 py-2.5 text-[15px] text-fg">
        {s.q.slice(0, chars)}
        <span className="text-transparent">{s.q.slice(chars)}</span>
      </div>
      <div className="max-w-[62ch] space-y-4 text-[15px] leading-relaxed text-fg-2">
        <div
          className={`flex items-center gap-2 font-mono text-xs text-fg-3 transition-opacity duration-300 ${t >= tl.typed ? "opacity-100" : "opacity-0"}`}
        >
          <span className={`inline-block size-1.5 rounded-full bg-gold ${searching ? "animate-pulse" : ""}`} />
          {searching ? "Searching your brain…" : s.searched}
        </div>
        {s.answer.map((para, pi) => (
          <p key={pi}>
            {para.flatMap((seg, si) =>
              seg.t.split(/(?<=\s)/).map((word, wi) => {
                const visible = w++ < shownWords;
                const cls =
                  seg.em === "fg" ? "text-fg" : seg.em === "mono" ? "font-mono text-[13px] text-fg" : undefined;
                return (
                  <span
                    key={`${si}-${wi}`}
                    className={`${cls ?? ""} transition-opacity duration-200 ${visible ? "opacity-100" : "opacity-0"}`}
                  >
                    {word}
                  </span>
                );
              }),
            )}
          </p>
        ))}
        <div className="flex flex-wrap gap-2 pt-2">
          {s.sources.map((src, i) => (
            <span
              key={src}
              className={`rounded-md border border-line px-2.5 py-1 font-mono text-xs text-fg-3 transition-all duration-300 ${done ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"}`}
              style={{ transitionDelay: done ? `${i * 80}ms` : "0ms" }}
            >
              {src}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
