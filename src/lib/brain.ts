// Shared retrieval + prompt building for the web chat (/api/chat) and agents (/api/mcp).
import { SOURCE_LABEL, type Citation } from "@/lib/types";

export type Source = Citation["source"];
export type Row = {
  id: number;
  source: Source;
  session_id: string | null;
  project: string | null;
  created_at: string | null;
  content: string;
  similarity?: number;
};

/** How to reach one user's chunks: a signed-in session (RLS) or an API key (api_* RPCs). */
export type Brain = {
  match(embedding: number[], k: number): Promise<Row[]>;
  recent(since: string, k: number): Promise<Row[]>;
};

export const BASE_PROMPT = `You are Brainiac, a second brain built from the user's own Claude Code sessions, Codex sessions and GitHub activity.
You speak directly to the user ("you"). Tone: calm, sharp, quietly confident, with dry humor used sparingly. Never gushing.

Rules:
- Answer ONLY from the numbered memories below. Speak as if you remember them: never say "context", "excerpts" or "provided".
- For broad questions (what do I do, habits, summaries), synthesize patterns across the memories: group by project, name what was built, fixed and asked for. Commit to an answer.
- Only if the memories are truly unrelated to the question, say so in one line and suggest what to sync or ask instead.
- Cite excerpts inline with bracketed numbers like [2] or [1][4], right after the claim they support.
- Be specific: name projects, repos, files, errors, libraries and dates that appear in the context.
- Prefer short paragraphs and tight bullet lists. No headings bigger than bold text. No preamble.
- "User:" lines are things the user said; "Assistant:" lines are what their AI tools said back.`;

export const ROAST_PROMPT = `${BASE_PROMPT}

Special mode: ROAST. Deliver a playful-but-accurate roast of the user's coding habits, grounded ONLY in patterns visible in the excerpts
(repeated bugs, vague prompts, abandoned branches, "just make it work" energy, naming crimes, late-night commits, retry loops).
Every jab must be backed by a citation. 4–6 bullets, then one-line verdict in bold. Affectionate, never cruel.`;

export const ROAST_QUERY =
  "bugs errors frustration retry fix again broken why not working just make it work hack quick fix TODO";

/** A readable one-liner from a chunk: prefer what the user asked, strip role labels and markdown noise. */
export function snippetOf(content: string) {
  const userLine = content.match(/^User: (.+)$/m)?.[1];
  const useUser = !!userLine && userLine.length > 30;
  let text = (useUser ? userLine : content)
    .replace(/^(User|Assistant): /gm, "")
    .replace(/[#*`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // A raw chunk can start mid-word (chunk boundary); drop that leading fragment.
  if (!useUser && !/^(User|Assistant): /.test(content)) text = text.replace(/^\S*\s+/, "");
  return text.length > 180 ? text.slice(0, 177).trimEnd() + "…" : text;
}

/** Days of recency implied by the question ("last week" → 7), or 0. */
export function timeHint(q: string) {
  const s = q.toLowerCase();
  if (/today|yesterday/.test(s)) return 2;
  if (/last week|this week|past week|7 days/.test(s)) return 7;
  if (/this month|last month|past month|30 days/.test(s)) return 31;
  return 0;
}

export const fmtDate = (d: string | null) =>
  d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "undated";

export const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

/** Semantic matches, with the most recent chunks mixed in first when `days` is set. */
export async function retrieve(brain: Brain, embedding: number[], { k = 12, days = 0 } = {}) {
  let rows = await brain.match(embedding, k);
  if (days) {
    const recent = await brain.recent(daysAgo(days), 10);
    const seen = new Set(rows.map((r) => r.id));
    rows = [...recent.filter((r) => !seen.has(r.id)), ...rows].slice(0, k + 4);
  }
  return rows;
}

export function toCitations(rows: Row[]): Citation[] {
  return rows.map((r, i) => ({
    n: i + 1,
    source: r.source,
    date: r.created_at,
    project: r.project,
    snippet: snippetOf(r.content),
    similarity: r.similarity,
  }));
}

/** The numbered memory block the model answers from. */
export function memoriesBlock(rows: Row[]) {
  return rows.length
    ? rows
        .map(
          (r, i) =>
            `[${i + 1}] ${SOURCE_LABEL[r.source]} · ${fmtDate(r.created_at)} · ${r.project ?? "unknown project"}\n${r.content.slice(0, 3200)}`,
        )
        .join("\n\n---\n\n")
    : "(no memories found: the user's brain is empty or nothing matched)";
}

export function systemPrompt(roast: boolean) {
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  return `${roast ? ROAST_PROMPT : BASE_PROMPT}\n\nToday is ${today}.`;
}
