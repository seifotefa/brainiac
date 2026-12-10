"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import type { SyncJob } from "@/lib/types";
import { CopyCommand } from "./CopyCommand";
import { ProgressPanel } from "./ProgressPanel";
import { useSyncJobs } from "./useSyncJobs";
import { Chat } from "./Chat";

export function AppClient({
  userId,
  command,
  initialJobs,
  hasData,
  since,
}: {
  userId: string;
  command: string;
  initialJobs: SyncJob[];
  hasData: boolean;
  since: string;
}) {
  const [mode, setMode] = useState<"onboarding" | "chat">(hasData ? "chat" : "onboarding");
  const jobs = useSyncJobs(userId, initialJobs, since);
  const local = [...jobs].reverse().find((j) => j.kind === "local" || j.kind === "upload");
  const github = [...jobs].reverse().find((j) => j.kind === "github");
  const githubReady = github?.status === "done" && github.chunks > 0;

  useEffect(() => {
    if (mode === "onboarding" && local?.status === "done") {
      const t = setTimeout(() => setMode("chat"), 1600);
      return () => clearTimeout(t);
    }
  }, [mode, local?.status]);

  return (
    <AnimatePresence mode="wait">
      {mode === "onboarding" ? (
        <motion.main
          key="onboarding"
          exit={{ opacity: 0, y: -12, filter: "blur(4px)" }}
          transition={{ duration: 0.45 }}
          className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 py-16 text-center sm:px-8"
        >
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
            <p className="label-mono">Step 02 · Feed it</p>
            <h1 className="mt-4 text-4xl font-medium tracking-[-0.03em] sm:text-5xl">Feed your new brain.</h1>
            <p className="mx-auto mt-4 max-w-md text-fg-2">
              Paste this in your terminal. It finds your Claude Code and Codex history and ships it here. You go get
              coffee.
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.08 }}
            className="card mt-10 p-3 sm:p-4"
          >
            <CopyCommand command={command} terminal />
            <p className="mt-3 px-1 text-left font-mono text-[11px] text-fg-3">
              Personal link · expires in 1 hour · secrets are redacted before anything is stored
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.16 }}
            className="mt-4"
          >
            <ProgressPanel jobs={jobs} />
          </motion.div>

          {githubReady && local?.status !== "running" && (
            <motion.button
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              onClick={() => setMode("chat")}
              className="mx-auto mt-6 text-sm text-fg-3 underline decoration-line-strong underline-offset-4 transition-colors hover:text-fg-2"
            >
              Skip. Chat with what GitHub already told me →
            </motion.button>
          )}
        </motion.main>
      ) : (
        <motion.div
          key="chat"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="flex flex-1 flex-col"
        >
          <Chat />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
