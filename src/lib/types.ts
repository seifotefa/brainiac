export type SyncJob = {
  id: string;
  user_id: string;
  kind: "local" | "github" | "upload" | "notion";
  status: "pending" | "running" | "done" | "error";
  stage: string | null;
  claude_sessions: number;
  codex_sessions: number;
  github_repos: number;
  notes_files: number;
  files_total: number;
  files_done: number;
  chunks: number;
  message: string | null;
  created_at: string;
  updated_at: string;
};

export type Citation = {
  n: number;
  source: "claude_code" | "codex" | "github" | "notion" | "notes";
  date: string | null;
  project: string | null;
  snippet?: string;
  similarity?: number;
};

/** Retrieval summary sent before the answer streams. */
export type ChatMeta = {
  citations: Citation[];
  searched: number;
  retrievalMs: number;
};

export const SOURCE_LABEL: Record<Citation["source"], string> = {
  claude_code: "Claude Code",
  codex: "Codex",
  github: "GitHub",
  notion: "Notion",
  notes: "Notes",
};
