"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";

export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
    } catch {
      const t = document.createElement("textarea");
      t.value = command;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="group flex items-center gap-3 rounded-xl border border-line bg-bg py-2 pl-4 pr-2 text-left transition-colors hover:border-line-strong">
      <span className="select-none font-mono text-sm text-gold">$</span>
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap py-1.5 font-mono text-[13px] text-fg [scrollbar-width:none]">
        {command}
      </code>
      <button
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy command"}
        className="relative grid size-9 shrink-0 place-items-center rounded-lg border border-line text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
      >
        <AnimatePresence mode="wait" initial={false}>
          {copied ? (
            <motion.svg
              key="check"
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
              transition={{ duration: 0.18 }}
              viewBox="0 0 16 16"
              width="15"
              height="15"
              fill="none"
              stroke="#E8C468"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 8.5l3.2 3L13 4.5" />
            </motion.svg>
          ) : (
            <motion.svg
              key="copy"
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
              transition={{ duration: 0.18 }}
              viewBox="0 0 16 16"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <rect x="5" y="5" width="8.5" height="8.5" rx="2" />
              <path d="M10.5 3.2V3a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.3" />
            </motion.svg>
          )}
        </AnimatePresence>
      </button>
    </div>
  );
}
