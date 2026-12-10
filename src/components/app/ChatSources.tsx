"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState, type ReactNode } from "react";
import { formatChipDate } from "@/components/CitationChip";
import { SOURCE_LABEL, type ChatMeta, type Citation } from "@/lib/types";
import { Icons } from "./SourceIcons";

const SOURCE_ICON: Record<Citation["source"], () => ReactNode> = {
  claude_code: Icons.claude,
  codex: Icons.codex,
  github: Icons.github,
  notion: Icons.notion,
  notes: Icons.notes,
};

/** 2×2 gold dots that pulse while a step is running. */
function Working() {
  return (
    <span className="grid size-4 grid-cols-2 place-items-center gap-[3px]" aria-hidden>
      {[0, 1, 3, 2].map((d) => (
        <span
          key={d}
          className="size-[5px] animate-pulse rounded-full bg-gold"
          style={{ animationDelay: `${d * 180}ms`, animationDuration: "900ms" }}
        />
      ))}
    </span>
  );
}

function Done() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="#E8C468" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 8.5l3.2 3L13 4.5" />
    </svg>
  );
}

function StepRow({
  running,
  verb,
  rest,
  meta,
  onClick,
  open,
  icons,
}: {
  running: boolean;
  verb: string;
  rest?: string;
  meta?: string;
  onClick?: () => void;
  open?: boolean;
  icons?: Citation["source"][];
}) {
  const Comp = onClick ? "button" : "div";
  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <Comp
        onClick={onClick}
        className={`group flex w-full items-center gap-3 rounded-lg py-1.5 text-left text-[14px] ${onClick ? "cursor-pointer" : ""}`}
      >
        <span className="grid w-4 place-items-center">{running ? <Working /> : <Done />}</span>
        <span className="min-w-0 truncate">
          <span className="text-fg">{verb}</span>
          {rest && <span className="text-fg-3"> {rest}</span>}
        </span>
        {icons && icons.length > 0 && (
          <span className="flex shrink-0 -space-x-1">
            {icons.map((src) => {
              const Icon = SOURCE_ICON[src];
              return (
                <span
                  key={src}
                  title={SOURCE_LABEL[src]}
                  className="grid size-5 place-items-center rounded-md border border-line bg-surface-2 text-fg-2 [&_svg]:size-3"
                >
                  <Icon />
                </span>
              );
            })}
          </span>
        )}
        {meta && <span className="shrink-0 font-mono text-[11px] text-fg-3">{meta}</span>}
        {onClick && (
          <motion.svg
            animate={{ rotate: open ? 90 : 0 }}
            transition={{ duration: 0.2 }}
            viewBox="0 0 16 16"
            width="12"
            height="12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="shrink-0 text-fg-3 transition-colors group-hover:text-fg-2"
            aria-hidden
          >
            <path d="M6 3.5L10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" />
          </motion.svg>
        )}
      </Comp>
    </motion.div>
  );
}

export function SourceCard({ c, index = 0 }: { c: Citation; index?: number }) {
  const Icon = SOURCE_ICON[c.source];
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index, 8) * 0.03 }}
      className="card card-hover flex h-full min-w-0 flex-col gap-2.5 !rounded-xl p-3.5"
    >
      <div className="flex items-center gap-2 text-fg-2">
        <span className="grid size-6 shrink-0 place-items-center rounded-md border border-line bg-surface-2 [&_svg]:size-3.5">
          <Icon />
        </span>
        <span className="truncate font-mono text-[11px] text-fg-3" title={SOURCE_LABEL[c.source]}>
          {formatChipDate(c.date)}
        </span>
        <span className="ml-auto grid h-[18px] min-w-[18px] place-items-center rounded-md border border-line px-1 font-mono text-[10px] text-fg-2">
          {c.n}
        </span>
      </div>
      <p className="truncate text-[13px] font-medium text-fg">{c.project ?? "Unknown project"}</p>
      {c.snippet && <p className="line-clamp-2 text-[12.5px] leading-relaxed text-fg-3">{c.snippet}</p>}
    </motion.div>
  );
}

function summarize(cites: Citation[]) {
  const sources = Array.from(new Set(cites.map((c) => SOURCE_LABEL[c.source])));
  const projects = new Set(cites.map((c) => c.project).filter(Boolean)).size;
  return `${sources.join(", ")} · ${projects} project${projects === 1 ? "" : "s"}`;
}

/** Claude-style activity rows above an answer: searching → read N memories (expandable). */
export function ChatSteps({ meta, answering }: { meta?: ChatMeta; answering: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-5 space-y-0.5">
      {!meta ? (
        <StepRow running verb="Searching" rest="your brain…" />
      ) : (
        <>
          <StepRow running={false} verb="Searched" rest={`${meta.searched.toLocaleString()} memories`} meta={`${meta.retrievalMs}ms`} />
          {meta.citations.length > 0 ? (
            <StepRow
              running={false}
              verb={`Read ${meta.citations.length} memories`}
              rest={summarize(meta.citations)}
              icons={Array.from(new Set(meta.citations.map((c) => c.source)))}
              onClick={() => setOpen((o) => !o)}
              open={open}
            />
          ) : (
            <StepRow running={false} verb="Found nothing" rest="relevant. Awkward." />
          )}
          {answering && <StepRow running verb="Thinking" rest="with your past self…" />}
        </>
      )}
      <AnimatePresence initial={false}>
        {open && meta && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="grid gap-2 pb-2 pt-3 sm:grid-cols-2 lg:grid-cols-3">
              {meta.citations.map((c, i) => (
                <SourceCard key={c.n} c={c} index={i} />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Cards for the sources an answer actually cited, shown under it. */
export function CitedSources({ cites }: { cites: Citation[] }) {
  if (!cites.length) return null;
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }} className="mt-7">
      <p className="label-mono mb-3">Sources</p>
      <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-2 [mask-image:linear-gradient(to_right,#000_88%,transparent)] [scrollbar-width:none]">
        {cites.map((c, i) => (
          <div key={c.n} className="w-[240px] shrink-0 snap-start">
            <SourceCard c={c} index={i} />
          </div>
        ))}
      </div>
    </motion.div>
  );
}
