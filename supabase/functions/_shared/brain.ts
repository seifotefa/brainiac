// Shared brain plumbing for Edge Functions: parsing, redaction, chunking, embedding.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export type Source = "claude_code" | "codex" | "github" | "notion" | "notes";

export interface Message {
  role: "user" | "assistant";
  text: string;
  ts: string | null;
}

export interface Session {
  source: Source;
  sessionId: string;
  project: string | null;
  messages: Message[];
}

export interface ChunkRow {
  user_id: string;
  source: Source;
  session_id: string;
  project: string | null;
  created_at: string | null;
  content: string;
  embedding?: string;
}

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export function admin(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

/* ------------------------------------------------------------------ */
/* Secrets                                                             */
/* ------------------------------------------------------------------ */

let cachedKey: string | null = null;
export async function openaiKey(db: SupabaseClient): Promise<string> {
  if (cachedKey) return cachedKey;
  const env = Deno.env.get("OPENAI_API_KEY");
  if (env) return (cachedKey = env);
  const { data, error } = await db.rpc("app_secret", { secret_name: "openai_api_key" });
  if (error || !data) throw new Error("OPENAI_API_KEY is not configured");
  return (cachedKey = data as string);
}

/* ------------------------------------------------------------------ */
/* Redaction                                                           */
/* ------------------------------------------------------------------ */

const R = "[REDACTED]";
const patterns: [RegExp, string | ((m: string, ...a: string[]) => string)][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, R],
  [/\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_\-]{16,}/g, R],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, R],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, R],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, R],
  [/\b(?:sb_secret|sb_publishable|rk_live|sk_live|pk_live|whsec)_[A-Za-z0-9_]{10,}/g, R],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, R],
  [/\b[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]+@/g, (m) => m.replace(/:[^:@/]+@$/, `:${R}@`)],
  [
    /\b(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)(["']?\s*[:=]\s*)(["']?)([^\s"'`,;]{4,})/gi,
    (_m, k, sep, q) => `${k}${sep}${q}${R}`,
  ],
  [/\b[a-f0-9]{40,}\b/gi, R],
];

export function redact(input: string): string {
  let out = input;
  for (const [re, rep] of patterns) out = out.replace(re, rep as never);
  // Long base64-ish blobs that mix cases and digits are almost always secrets.
  out = out.replace(/[A-Za-z0-9+_\-]{40,}={0,2}/g, (m) =>
    /[a-z]/.test(m) && /[A-Z]/.test(m) && /\d/.test(m) ? R : m,
  );
  return out;
}

/* ------------------------------------------------------------------ */
/* Parsing                                                             */
/* ------------------------------------------------------------------ */

const NOISE = [
  /^<(command-|local-command|system-reminder|environment_context|user_instructions|user_shell_command|turn_aborted)/,
  /^Caveat: The messages below/,
  /^# AGENTS\.md instructions/,
  /^\[Request interrupted/,
];

function clean(text: string): string | null {
  const t = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
  if (!t || NOISE.some((re) => re.test(t))) return null;
  return t.length > 6000 ? t.slice(0, 6000) + " …" : t;
}

function textFrom(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((c) => c && typeof c === "object" && ["text", "input_text", "output_text"].includes(c.type))
    .map((c) => c.text ?? "")
    .join("\n");
}

const basename = (p?: string | null) => (p ? p.replace(/\/+$/, "").split("/").pop() || p : null);

export function parseJsonl(raw: string, source: "claude_code" | "codex", fallbackId: string): Session {
  const session: Session = { source, sessionId: fallbackId, project: null, messages: [] };
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let o: Record<string, any>;
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }

    if (source === "claude_code") {
      if (o.sessionId) session.sessionId = o.sessionId;
      if (o.cwd && !session.project) session.project = basename(o.cwd);
      if ((o.type !== "user" && o.type !== "assistant") || o.isSidechain || o.isMeta) continue;
      const text = clean(textFrom(o.message?.content));
      if (text) session.messages.push({ role: o.type, text, ts: o.timestamp ?? null });
    } else {
      const p = o.payload ?? o;
      if (o.type === "session_meta" || (p.id && p.instructions !== undefined)) {
        if (p.id) session.sessionId = p.id;
        if (p.cwd) session.project = basename(p.cwd);
        continue;
      }
      if (p.type === "turn_context" && p.cwd && !session.project) session.project = basename(p.cwd);
      if (p.type !== "message" || (p.role !== "user" && p.role !== "assistant")) continue;
      const text = clean(textFrom(p.content));
      if (text) session.messages.push({ role: p.role, text, ts: o.timestamp ?? p.timestamp ?? null });
    }
  }
  return session;
}

/** Markdown / Obsidian note → plain-ish text: drops frontmatter (keeps title/tags/aliases), comments, embeds. */
export function parseMarkdown(raw: string, path: string): { title: string; text: string } {
  let body = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  let title = path.split("/").pop()!.replace(/\.(md|markdown)$/i, "");
  const meta: string[] = [];
  const fm = body.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fm) {
    body = body.slice(fm[0].length);
    for (const line of fm[1].split("\n")) {
      const m = line.match(/^(\w[\w-]*):\s*(.*)$/);
      if (!m) continue;
      const [, k, v] = m;
      const val = v.replace(/^["']|["']$/g, "").trim();
      if (k === "title" && val) title = val;
      else if (/^(tags|aliases)$/i.test(k) && val) meta.push(`${k}: ${val}`);
    }
  }
  body = body
    .replace(/%%[\s\S]*?%%/g, "") // Obsidian comments
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!\[\[[^\]]*\]\]/g, "") // embeds
    .replace(/!\[[^\]]*\]\((?:data:|[^)]*\.(?:png|jpe?g|gif|svg|webp|pdf))[^)]*\)/gi, "")
    .replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?\|([^\]]*)\]\]/g, "$2") // [[note|alias]] → alias
    .replace(/\[\[([^\]#]*)(?:#([^\]]*))?\]\]/g, (_m, n, h) => n || h || "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const text = [`# ${title}`, meta.join("\n"), body].filter(Boolean).join("\n\n");
  return { title, text };
}

/* ------------------------------------------------------------------ */
/* Chunking (~800 tokens ≈ 3200 chars)                                 */
/* ------------------------------------------------------------------ */

const CHUNK_CHARS = 3200;
export const MAX_CHUNKS_PER_SESSION = 60;

export function chunkSession(s: Session, userId: string): ChunkRow[] {
  const rows: ChunkRow[] = [];
  let buf = "";
  let ts: string | null = null;
  const flush = () => {
    const content = redact(buf.trim());
    if (content.length > 40) {
      rows.push({ user_id: userId, source: s.source, session_id: s.sessionId, project: s.project, created_at: ts, content });
    }
    buf = "";
    ts = null;
  };
  for (const m of s.messages) {
    const piece = `${m.role === "user" ? "User" : "Assistant"}: ${m.text}\n\n`;
    if (buf && buf.length + piece.length > CHUNK_CHARS) flush();
    if (!ts) ts = m.ts;
    if (piece.length > CHUNK_CHARS) {
      for (let i = 0; i < piece.length; i += CHUNK_CHARS) {
        buf = piece.slice(i, i + CHUNK_CHARS);
        if (!ts) ts = m.ts;
        flush();
      }
      continue;
    }
    buf += piece;
  }
  if (buf) flush();
  // Keep the most recent part of very long sessions.
  return rows.slice(-MAX_CHUNKS_PER_SESSION);
}

export function chunkText(text: string, base: Omit<ChunkRow, "content">): ChunkRow[] {
  const rows: ChunkRow[] = [];
  const clean = redact(text.trim());
  for (let i = 0; i < clean.length; i += CHUNK_CHARS) {
    const content = clean.slice(i, i + CHUNK_CHARS).trim();
    if (content.length > 40) rows.push({ ...base, content });
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Embedding + insert                                                  */
/* ------------------------------------------------------------------ */

export async function embed(key: string, inputs: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < inputs.length; i += 96) {
    const batch = inputs.slice(i, i + 96);
    let attempt = 0;
    while (true) {
      const res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "text-embedding-3-small", input: batch }),
      });
      if (res.ok) {
        const data = await res.json();
        out.push(...data.data.map((d: { embedding: number[] }) => d.embedding));
        break;
      }
      if (++attempt > 3 || (res.status !== 429 && res.status < 500)) {
        throw new Error(`OpenAI embeddings failed: ${res.status} ${await res.text()}`);
      }
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  return out;
}

export async function storeChunks(db: SupabaseClient, key: string, rows: ChunkRow[]): Promise<number> {
  if (!rows.length) return 0;
  const vectors = await embed(key, rows.map((r) => `${r.project ?? ""}\n${r.content}`));
  const withVec = rows.map((r, i) => ({ ...r, embedding: JSON.stringify(vectors[i]) }));
  let inserted = 0;
  for (let i = 0; i < withVec.length; i += 200) {
    const { error, count } = await db
      .from("chunks")
      .upsert(withVec.slice(i, i + 200), {
        onConflict: "user_id,source,session_id,content_hash",
        ignoreDuplicates: true,
        count: "exact",
      });
    if (error) throw error;
    inserted += count ?? 0;
  }
  return inserted;
}

export async function bumpJob(db: SupabaseClient, jobId: string, patch: Record<string, unknown>, add?: Record<string, number>) {
  if (add && Object.keys(add).length) {
    await db.rpc("bump_sync_job", { p_job: jobId, p_add: add });
  }
  if (Object.keys(patch).length) {
    await db.from("sync_jobs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", jobId);
  }
}
