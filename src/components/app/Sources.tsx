"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import type { SyncJob } from "@/lib/types";
import { CopyCommand } from "./CopyCommand";
import { ProgressPanel } from "./ProgressPanel";
import { Icons } from "./SourceIcons";
import { useSyncJobs } from "./useSyncJobs";

export type SourceStat = {
  source: "claude_code" | "codex" | "github" | "notion" | "notes";
  sessions: number;
  chunks: number;
  projects: number;
  last_sync: string | null;
};

function ago(d: string | null) {
  if (!d) return "never";
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function Status({ on, label }: { on: boolean; label?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] ${on ? "text-fg-2" : "text-fg-3"}`}>
      <span className={`size-1.5 rounded-full ${on ? "bg-gold shadow-[0_0_6px_rgba(232,196,104,0.6)]" : "bg-fg-3/60"}`} />
      {label ?? (on ? "Connected" : "Not connected")}
    </span>
  );
}

function Card({
  icon,
  title,
  status,
  children,
  dimmed,
  delay = 0,
}: {
  icon: ReactNode;
  title: string;
  status?: ReactNode;
  children?: ReactNode;
  dimmed?: boolean;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
      className={`card flex flex-col p-6 ${dimmed ? "opacity-45" : "card-hover"}`}
    >
      <div className="flex items-start justify-between gap-4">
        <span className="grid size-10 place-items-center rounded-xl border border-line bg-surface-2 text-fg">{icon}</span>
        {status}
      </div>
      <h3 className="mt-6 text-[17px] font-medium tracking-[-0.02em]">{title}</h3>
      {children}
    </motion.div>
  );
}

export function Sources({
  userId,
  command,
  stats,
  initialJobs,
  since,
  githubLogin,
  isAnonymous,
  notionWorkspace,
  notionNotice,
}: {
  userId: string;
  command: string;
  stats: SourceStat[];
  initialJobs: SyncJob[];
  since: string;
  githubLogin: string | null;
  isAnonymous: boolean;
  notionWorkspace: string | null;
  notionNotice: string | null;
}) {
  const router = useRouter();
  const [supabase] = useState(createClient);
  const [reveal, setReveal] = useState<"claude_code" | "codex" | "notes" | null>(null);
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [watchFrom, setWatchFrom] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const jobs = useSyncJobs(userId, initialJobs, since);

  const stat = (s: SourceStat["source"]) => stats.find((x) => x.source === s);
  const watched = watchFrom ? jobs.filter((j) => j.kind === "upload" && j.created_at >= watchFrom) : [];
  const runningLocal = jobs.some((j) => (j.kind === "local" || j.kind === "upload") && j.status === "running");
  const lastStatus = jobs.map((j) => j.status).join();
  const notionJob = [...jobs].reverse().find((j) => j.kind === "notion");
  const notionRunning = notionJob?.status === "running";
  const ghJob = [...jobs].reverse().find((j) => j.kind === "github");
  const ghRunning = ghJob?.status === "running" || ghJob?.status === "pending";
  const [notionError, setNotionError] = useState<string | null>(
    notionNotice === "error"
      ? "Notion said no. Try again."
      : notionNotice === "unconfigured"
        ? "Notion isn't configured on this server yet."
        : null,
  );

  // When a sync finishes, refresh the counts.
  useEffect(() => {
    if (!runningLocal && !notionRunning && !ghRunning) router.refresh();
  }, [runningLocal, notionRunning, ghRunning, lastStatus, router]);

  async function resyncNotion() {
    setNotionError(null);
    const { error } = await supabase.functions.invoke("notion-sync", { body: {} });
    if (error) setNotionError(error.message);
  }

  async function upload(file: File) {
    setUploadError(null);
    if (!file.name.toLowerCase().endsWith(".zip")) return setUploadError("That's not a .zip. Nice try.");
    if (file.size > 50 * 1024 * 1024) return setUploadError("Max 50MB. Your logs are impressive, but no.");
    setUploading(true);
    const started = new Date(Date.now() - 2000).toISOString();
    const path = `${userId}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
    const { error } = await supabase.storage.from("uploads").upload(path, file, { contentType: "application/zip" });
    if (error) {
      setUploading(false);
      return setUploadError(error.message);
    }
    const { error: fnError } = await supabase.functions.invoke("ingest", { body: { action: "upload", path } });
    setUploading(false);
    if (fnError) return setUploadError(fnError.message);
    setWatchFrom(started);
  }

  async function connectGitHub() {
    const redirectTo = `${window.location.origin}/auth/callback`;
    if (isAnonymous) {
      const { error } = await supabase.auth.linkIdentity({ provider: "github", options: { redirectTo } });
      if (!error) return;
    }
    await supabase.auth.signInWithOAuth({ provider: "github", options: { redirectTo, scopes: "read:user" } });
  }

  const local = (key: "claude_code" | "codex" | "notes", name: string, icon: ReactNode, delay: number) => {
    const st = stat(key);
    return (
      <Card
        icon={icon}
        title={name}
        delay={delay}
        status={<Status on={!!st} />}
      >
        <p className="mt-1.5 text-sm text-fg-2">
          {st ? (
            <>
              {key === "notes"
                ? `${st.sessions} notes · ${st.projects} ${st.projects === 1 ? "folder" : "folders"}`
                : `${st.sessions} sessions · ${st.projects} projects`}{" "}
              · synced {ago(st.last_sync)}
            </>
          ) : key === "notes" ? (
            <>Markdown and Obsidian notes. Same command; vaults are found automatically.</>
          ) : (
            <>Run the command and I&apos;ll find your history.</>
          )}
        </p>
        <div className="mt-auto pt-6">
          <AnimatePresence initial={false} mode="wait">
            {reveal === key ? (
              <motion.div key="cmd" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <CopyCommand command={command} terminal />
                {key === "notes" && (
                  <p className="mt-3 text-xs text-fg-3">
                    Other folders: end it with{" "}
                    <code className="font-mono text-[11px] text-fg-2">| sh -s -- ~/notes ~/docs</code>
                  </p>
                )}
              </motion.div>
            ) : (
              <motion.button
                key="btn"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setReveal(key)}
                className="btn btn-secondary btn-sm"
              >
                {st ? "Re-sync" : "Connect"}
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </Card>
    );
  };

  const gh = stat("github");
  const notion = stat("notion");
  const total = stats.reduce((a, s) => a + Number(s.chunks), 0);
  // First landing: GitHub (if signed in with it) is already syncing; the rest needs one step each.
  const liveJobs = jobs.filter((j) => j.kind === "github" || j.kind === "local");
  const needsTerminal = !stat("claude_code") && !stat("codex");
  const showStart = needsTerminal || liveJobs.some((j) => j.kind === "local" && j.status === "running");

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <p className="label-mono">Sources</p>
        <h1 className="mt-4 text-4xl font-medium tracking-[-0.03em] sm:text-5xl">Everything you&apos;ve told me.</h1>
        <p className="mt-4 max-w-lg text-fg-2">
          {total > 0
            ? `${total.toLocaleString()} memories and counting. I remember things you've forgotten you said.`
            : "Nothing yet. I'm a very expensive empty room."}
        </p>
      </motion.div>

      {showStart && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.02 }}
          className="mt-12 grid gap-4 lg:grid-cols-[1.4fr_1fr]"
        >
          <div className="card p-6">
            <p className="label-mono">{needsTerminal ? "Next step" : "Syncing"}</p>
            <h2 className="mt-3 text-xl font-medium tracking-[-0.02em]">
              {ghRunning
                ? "GitHub is pouring in. Now hand over your terminal."
                : needsTerminal
                  ? "Feed me your Claude Code and Codex history."
                  : "Absorbing. Stay close."}
            </h2>
            {needsTerminal && (
              <>
                <p className="mt-2 text-sm text-fg-2">
                  Your coding sessions live on your machine, so a browser can&apos;t reach them. Paste this in a terminal;
                  it also picks up Markdown and Obsidian notes.
                </p>
                <div className="mt-5">
                  <CopyCommand command={command} terminal />
                </div>
                <p className="mt-4 text-xs text-fg-3">
                  {notionWorkspace ? "Notion is connected." : (
                    <>
                      Notion needs its own permission:{" "}
                      <a href="/api/notion/connect" className="text-fg-2 underline decoration-line-strong underline-offset-4 hover:text-fg">
                        connect it
                      </a>
                      .
                    </>
                  )}
                </p>
              </>
            )}
          </div>
          <ProgressPanel jobs={liveJobs} />
        </motion.section>
      )}

      <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {local("claude_code", "Claude Code", <Icons.claude />, 0.04)}
        {local("codex", "Codex", <Icons.codex />, 0.08)}
        {local("notes", "Notes", <Icons.notes />, 0.1)}

        <Card
          icon={<Icons.github />}
          title="GitHub"
          delay={0.12}
          status={
            <Status on={!!gh || ghRunning} label={ghRunning ? "Syncing" : gh ? "Connected" : "Not connected"} />
          }
        >
          <p className="mt-1.5 text-sm text-fg-2">
            {ghRunning && ghJob ? (
              <>
                Reading repos… {ghJob.files_done}/{ghJob.files_total || "?"}
              </>
            ) : gh ? (
              <>
                {gh.projects} repos{githubLogin ? ` · @${githubLogin}` : ""} · synced {ago(gh.last_sync)}
              </>
            ) : isAnonymous ? (
              <>Anonymous brains don&apos;t get GitHub. Sign in to connect.</>
            ) : (
              <>Public repos, READMEs, commits, issues and PRs.</>
            )}
          </p>
          {ghJob?.status === "error" && ghJob.message && (
            <p className="mt-2 font-mono text-xs text-[#e88a68]">{ghJob.message}</p>
          )}
          <div className="mt-auto pt-6">
            <button onClick={connectGitHub} className="btn btn-secondary btn-sm">
              {gh ? "Re-sync" : "Connect GitHub"}
            </button>
          </div>
        </Card>

        <Card
          icon={<Icons.notion />}
          title="Notion"
          delay={0.14}
          status={
            <Status
              on={!!notionWorkspace}
              label={notionRunning ? "Syncing" : notionWorkspace ? "Connected" : "Not connected"}
            />
          }
        >
          <p className="mt-1.5 text-sm text-fg-2">
            {notionRunning && notionJob ? (
              <>
                Reading pages… {notionJob.files_done}/{notionJob.files_total || "?"}
              </>
            ) : notion ? (
              <>
                {notion.sessions} pages{notionWorkspace ? ` · ${notionWorkspace}` : ""} · synced {ago(notion.last_sync)}
              </>
            ) : notionWorkspace ? (
              <>Connected to {notionWorkspace}. Nothing absorbed yet; share some pages with Brainiac.</>
            ) : (
              <>The pages you pick: docs, notes, specs. Most recently edited first.</>
            )}
          </p>
          {notionJob?.status === "error" && notionJob.message && (
            <p className="mt-2 font-mono text-xs text-[#e88a68]">{notionJob.message}</p>
          )}
          {notionError && <p className="mt-2 font-mono text-xs text-[#e88a68]">{notionError}</p>}
          <div className="mt-auto flex gap-2 pt-6">
            {notionWorkspace ? (
              <>
                <button onClick={resyncNotion} disabled={notionRunning} className="btn btn-secondary btn-sm">
                  {notionRunning ? "Syncing…" : "Re-sync"}
                </button>
                <a href="/api/notion/connect" className="btn btn-secondary btn-sm">
                  Pick pages
                </a>
              </>
            ) : (
              <a href="/api/notion/connect" className="btn btn-secondary btn-sm">
                Connect Notion
              </a>
            )}
          </div>
        </Card>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.16 }}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f) upload(f);
          }}
          className={`card flex flex-col border-dashed p-6 sm:col-span-2 lg:col-span-1 ${drag ? "!border-gold/70 bg-gold/[0.03]" : "card-hover"}`}
        >
          <div className="flex items-start justify-between gap-4">
            <span className="grid size-10 place-items-center rounded-xl border border-line bg-surface-2 text-fg">
              <Icons.upload />
            </span>
            <span className="label-mono">.zip · 50MB</span>
          </div>
          <h3 className="mt-6 text-[17px] font-medium tracking-[-0.02em]">Upload logs</h3>
          <p className="mt-1.5 text-sm text-fg-2">
            Drop a .zip of <code className="font-mono text-[12px] text-fg">~/.claude/projects</code> or{" "}
            <code className="font-mono text-[12px] text-fg">~/.codex/sessions</code>. Stored in Supabase, absorbed, then deleted.
          </p>
          <div className="mt-auto pt-6">
            <input
              ref={fileRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload(f);
                e.target.value = "";
              }}
            />
            <button onClick={() => fileRef.current?.click()} disabled={uploading} className="btn btn-secondary btn-sm">
              {uploading ? "Uploading…" : drag ? "Drop it" : "Choose file"}
            </button>
            {uploadError && <p className="mt-3 font-mono text-xs text-[#e88a68]">{uploadError}</p>}
          </div>
        </motion.div>

        {(
          [
            ["Linear", <Icons.linear key="l" />],
            ["Slack", <Icons.slack key="s" />],
          ] as const
        ).map(([name, icon], i) => (
          <Card
            key={name}
            icon={icon}
            title={name}
            dimmed
            delay={0.2 + i * 0.04}
            status={
              <span className="rounded-full border border-gold/60 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-gold">
                Coming soon
              </span>
            }
          >
            <p className="mt-1.5 text-sm text-fg-2">More of you, eventually.</p>
          </Card>
        ))}
      </div>

      <AnimatePresence>
        {watched.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mx-auto mt-10 max-w-xl"
          >
            <ProgressPanel jobs={watched} />
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
