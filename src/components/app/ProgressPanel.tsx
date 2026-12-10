"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { SyncJob } from "@/lib/types";

type LineState = "pending" | "active" | "done";
type Line = { key: string; text: string; state: LineState };

const ORDER = ["unzipping", "claude", "codex", "notes", "embedding", "done"];
const past = (stage: string | null, s: string) => ORDER.indexOf(stage ?? "") > ORDER.indexOf(s);

export function buildLines(jobs: SyncJob[]): Line[] {
  const local = [...jobs].reverse().find((j) => j.kind === "local" || j.kind === "upload");
  const github = [...jobs].reverse().find((j) => j.kind === "github");
  const lines: Line[] = [];

  if (!local && !github) {
    return [{ key: "wait", text: "Waiting for your terminal…", state: "active" }];
  }

  if (github) {
    lines.push({
      key: "gh",
      text:
        github.status === "done"
          ? `Read ${github.github_repos} GitHub repos.`
          : `Reading ${github.github_repos || ""} GitHub repos…`.replace("  ", " "),
      state: github.status === "done" || github.status === "error" ? "done" : "active",
    });
  }

  if (!local) {
    lines.push({ key: "wait", text: "Waiting for your terminal…", state: "active" });
    return lines;
  }

  if (local.kind === "upload" && local.stage === "unzipping") {
    lines.push({ key: "zip", text: "Unzipping your confessions…", state: "active" });
  }
  if (local.claude_sessions > 0 || (local.codex_sessions === 0 && !local.notes_files)) {
    lines.push({
      key: "claude",
      text: `Absorbing ${local.claude_sessions} Claude sessions…`,
      state: local.stage === "claude" ? "active" : past(local.stage, "claude") ? "done" : "pending",
    });
  }
  if (local.codex_sessions > 0) {
    lines.push({
      key: "codex",
      text: `Absorbing ${local.codex_sessions} Codex sessions…`,
      state: local.stage === "codex" ? "active" : past(local.stage, "codex") ? "done" : "pending",
    });
  }
  if (local.notes_files > 0) {
    lines.push({
      key: "notes",
      text: `Absorbing ${local.notes_files} notes…`,
      state: local.stage === "notes" ? "active" : past(local.stage, "notes") ? "done" : "pending",
    });
  }
  lines.push({
    key: "embed",
    text: "Embedding your entire personality…",
    state: local.stage === "embedding" ? "active" : local.stage === "done" ? "done" : "pending",
  });
  if (local.status === "done") lines.push({ key: "done", text: "Done. You are now optional.", state: "done" });
  if (local.status === "error") lines.push({ key: "err", text: local.message ?? "Something broke. Probably you.", state: "done" });
  return lines.filter((l) => l.state !== "pending" || l.key === "embed");
}

function Mark({ state }: { state: LineState }) {
  if (state === "done") {
    return (
      <motion.svg
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.25 }}
        viewBox="0 0 16 16"
        width="14"
        height="14"
        fill="none"
        stroke="#E8C468"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 8.5l3.2 3L13 4.5" />
      </motion.svg>
    );
  }
  if (state === "active") {
    return (
      <span className="relative grid size-3.5 place-items-center">
        <span className="absolute size-2 animate-ping rounded-full bg-gold/40" />
        <span className="size-1.5 rounded-full bg-gold" />
      </span>
    );
  }
  return <span className="size-1.5 rounded-full bg-fg-3/50" />;
}

export function ProgressPanel({ jobs }: { jobs: SyncJob[] }) {
  const lines = buildLines(jobs);
  const local = [...jobs].reverse().find((j) => j.kind === "local" || j.kind === "upload");
  const pct = local && local.files_total ? Math.min(100, Math.round((local.files_done / local.files_total) * 100)) : 0;

  return (
    <div className="card overflow-hidden text-left">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <span className="label-mono">Live progress</span>
        <span className="flex items-center gap-2 font-mono text-[11px] text-fg-3">
          <span className="size-1.5 rounded-full bg-gold/80" /> realtime
        </span>
      </div>
      <ul className="space-y-3 px-5 py-5 font-mono text-[13px]">
        <AnimatePresence initial={false}>
          {lines.map((l) => (
            <motion.li
              key={l.key}
              layout
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className={`flex items-center gap-3 ${l.state === "pending" ? "text-fg-3" : l.state === "active" ? "text-fg" : "text-fg-2"}`}
            >
              <span className="grid w-4 place-items-center">
                <Mark state={l.state} />
              </span>
              {l.text}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {local && local.status === "running" && local.files_total > 0 && (
        <div className="px-5 pb-5">
          <div className="h-px w-full bg-line">
            <motion.div className="h-px bg-gold" animate={{ width: `${pct}%` }} transition={{ duration: 0.5 }} />
          </div>
          <p className="mt-2 font-mono text-[11px] text-fg-3">
            {local.files_done}/{local.files_total} files · {local.chunks} memories
          </p>
        </div>
      )}
    </div>
  );
}
