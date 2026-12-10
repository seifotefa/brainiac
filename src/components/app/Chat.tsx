"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Logo } from "@/components/Logo";
import type { ChatMeta, Citation } from "@/lib/types";
import { ChatSteps, CitedSources } from "./ChatSources";
import { Markdown } from "./Markdown";

type Turn = { id: string; role: "user" | "assistant"; content: string; meta?: ChatMeta; streaming?: boolean };

const STARTERS = [
  "What do I actually do all day?",
  "Roast my coding habits",
  "What did I promise to fix and never did?",
  "Summarize my last week",
];

/** Sources in the order the answer first cites them; falls back to the top matches. */
function usedCitations(t: Turn): Citation[] {
  const all = t.meta?.citations ?? [];
  if (!all.length) return [];
  const order: number[] = [];
  for (const m of t.content.matchAll(/\[([\d,\s]+)\]/g)) {
    for (const n of m[1].split(",").map((x) => Number(x.trim()))) if (n && !order.includes(n)) order.push(n);
  }
  const picked = order.length ? order.map((n) => all.find((c) => c.n === n)).filter((c): c is Citation => !!c) : all.slice(0, 4);
  return picked.slice(0, 10);
}

export function Chat() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [input]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    const user: Turn = { id: crypto.randomUUID(), role: "user", content: q };
    const reply: Turn = { id: crypto.randomUUID(), role: "assistant", content: "", streaming: true };
    const history = [...turns, user].map(({ role, content }) => ({ role, content }));
    setTurns((t) => [...t, user, reply]);

    const patch = (fn: (t: Turn) => Turn) => setTurns((all) => all.map((t) => (t.id === reply.id ? fn(t) : t)));

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
      });
      if (!res.ok || !res.body) throw new Error((await res.text()) || "The brain is offline.");

      // NDJSON: {"type":"meta",...} then {"type":"delta","text":"..."} lines.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        let text = "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.type === "meta") {
            const meta: ChatMeta = { citations: ev.citations, searched: ev.searched, retrievalMs: ev.retrievalMs };
            patch((t) => ({ ...t, meta }));
          } else if (ev.type === "delta") text += ev.text;
        }
        if (text) patch((t) => ({ ...t, content: t.content + text }));
      }
    } catch (e) {
      patch((t) => ({ ...t, content: `Something short-circuited: ${(e as Error).message}` }));
    } finally {
      patch((t) => ({ ...t, streaming: false }));
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    ask(input);
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      ask(input);
    }
  }

  const empty = turns.length === 0;

  return (
    <div className="relative mx-auto flex w-full max-w-3xl flex-1 flex-col px-5 sm:px-8">
      <div className="flex-1 pb-40">
        {empty ? (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="flex min-h-[60dvh] flex-col items-center justify-center text-center"
          >
            <Logo size={52} glow />
            <h1 className="mt-8 text-3xl font-medium tracking-[-0.03em] sm:text-[40px]">Ask your brain.</h1>
            <p className="mt-3 max-w-md text-fg-2">It knows what you built, broke, and promised to fix.</p>
            <div className="mt-10 flex max-w-xl flex-wrap justify-center gap-2">
              {STARTERS.map((s, i) => (
                <motion.button
                  key={s}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.1 + i * 0.05 }}
                  onClick={() => ask(s)}
                  className="rounded-full border border-line bg-surface px-4 py-2 text-sm text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
                >
                  {s}
                </motion.button>
              ))}
            </div>
          </motion.div>
        ) : (
          <div className="space-y-10 pt-10">
            <AnimatePresence initial={false}>
              {turns.map((t) =>
                t.role === "user" ? (
                  <motion.div
                    key={t.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3 }}
                    className="flex justify-end"
                  >
                    <div className="max-w-[85%] rounded-2xl rounded-br-md border border-line bg-surface-2 px-4 py-2.5 text-[15px] leading-relaxed text-fg">
                      {t.content}
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key={t.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3 }}
                    className="flex gap-4"
                  >
                    <div className="pt-1">
                      <Logo size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <ChatSteps meta={t.meta} answering={!!t.streaming && !!t.meta && !t.content} />
                      {t.content && (
                        <div className="space-y-4 text-[15px] leading-[1.75] text-fg-2 sm:text-base">
                          <Markdown text={t.content} citations={t.meta?.citations} />
                          {t.streaming && <span className="caret ml-0.5" />}
                        </div>
                      )}
                      {!t.streaming && <CitedSources cites={usedCitations(t)} />}
                    </div>
                  </motion.div>
                ),
              )}
            </AnimatePresence>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-bg via-bg/95 to-transparent pb-5 pt-10">
        <form onSubmit={onSubmit} className="pointer-events-auto mx-auto w-full max-w-3xl px-5 sm:px-8">
          <div className="flex items-end gap-2 rounded-2xl border border-line bg-surface p-2 pl-4 transition-colors focus-within:border-line-strong">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKey}
              placeholder="Ask me anything. I'm the smart one now."
              className="max-h-[200px] min-h-[24px] flex-1 resize-none bg-transparent py-2 text-[15px] leading-6 text-fg outline-none placeholder:text-fg-3 focus-visible:outline-none"
              autoFocus
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label="Send"
              className="btn btn-primary size-10 shrink-0 !p-0"
            >
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" />
              </svg>
            </button>
          </div>
          <p className="mt-2 text-center font-mono text-[10px] uppercase tracking-[0.08em] text-fg-3">
            Answers come only from your own history
          </p>
        </form>
      </div>
    </div>
  );
}
