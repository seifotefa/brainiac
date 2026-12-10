// POST /api/mcp: a stateless MCP server (Streamable HTTP transport, JSON responses) over the user's brain.
// Auth: `Authorization: Bearer brn_…`, a key minted on /app/profile. Keys are resolved to their owner
// inside Postgres (api_* security-definer functions), so this route only ever holds the anon key.
// Limits live in Postgres too (see the api_rate_limit migration): every tool call first gets a ticket
// from api_start_call, which allows 1 call per 30s per user, 500/hour overall, and locks out IPs
// that keep sending bad keys. The data functions only accept a ticket, never a raw key.
import OpenAI from "openai";
import { createClient } from "@supabase/supabase-js";
import { SOURCE_LABEL } from "@/lib/types";
import {
  ROAST_QUERY,
  daysAgo,
  fmtDate,
  memoriesBlock,
  retrieve,
  systemPrompt,
  timeHint,
  toCitations,
  type Brain,
  type Row,
  type Source,
} from "@/lib/brain";

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SOURCES = ["claude_code", "codex", "github", "notion", "notes"] as const;

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };
type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

class AuthError extends Error {}
class LimitError extends Error {
  constructor(
    message: string,
    readonly retryAfter: number,
  ) {
    super(message);
  }
}

const RATE_NOTE = " Rate limit: 1 tool call per 30 seconds, so prefer one well-phrased call over several small ones.";
const MAX_QUERY = 1000;

const sourceArg = {
  type: "string",
  enum: SOURCES,
  description: "Only search one source: claude_code, codex, github, notion or notes. Omit for all.",
};

const TOOLS = [
  {
    name: "search_memories",
    title: "Search memories",
    description:
      "Semantic search over the user's synced Claude Code sessions, Codex sessions, GitHub activity, Notion pages and Markdown/Obsidian notes. " +
      "Returns the raw matching excerpts with source, project, date and similarity. Use this to recall past decisions, " +
      "bugs, fixes, conventions or anything the user worked on before." + RATE_NOTE,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: MAX_QUERY, description: "What to look for, in natural language." },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10, description: "Max excerpts to return." },
        source: sourceArg,
        days: {
          type: "integer",
          minimum: 1,
          description: "Also mix in the most recent excerpts from the last N days (useful for 'what did I do this week').",
        },
      },
      required: ["query"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "recent_activity",
    title: "Recent activity",
    description: "The user's most recent excerpts in chronological order (newest first), no query needed." + RATE_NOTE,
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", minimum: 1, default: 7, description: "Look back this many days." },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 15 },
        source: sourceArg,
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "ask_brain",
    title: "Ask Brainiac",
    description:
      "Ask Brainiac a question and get a synthesized answer, written from the user's memories with numbered citations. " +
      "Prefer search_memories when you want the raw material to reason over yourself." + RATE_NOTE,
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", maxLength: MAX_QUERY, description: "The question, phrased as the user would ask it." },
      },
      required: ["question"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "list_sources",
    title: "List sources",
    description: "What is in the brain: per source, how many sessions, excerpts and projects, and when it last synced." + RATE_NOTE,
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

function supabaseAnon() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type DbError = { code?: string; message: string; details?: string | null };

/** Maps Postgres errors: PT429 rate limited, PT503 global cap, anything else is a plain Error. */
function check<T>(res: { data: T | null; error: DbError | null }) {
  const e = res.error;
  if (!e) return res.data as T;
  const wait = parseInt(e.details ?? "", 10) || 30;
  if (e.code === "PT429") {
    throw new LimitError(
      e.message === "rate limited"
        ? `Rate limited: Brainiac allows 1 tool call per 30 seconds. Try again in ${wait}s.`
        : `Too many failed attempts from this address. Try again in ${wait}s.`,
      wait,
    );
  }
  if (e.code === "PT503") throw new LimitError("Brainiac is at capacity right now. Try again in a few minutes.", wait);
  throw new Error(e.message);
}

/** Count one tool call against the limits; returns the ticket the data functions accept. */
async function startCall(key: string, tool: string, ip: string) {
  const ticket = check(await supabaseAnon().rpc("api_start_call", { p_key: key, p_tool: tool, p_ip: ip })) as string | null;
  if (!ticket) throw new AuthError("Invalid or revoked API key.");
  return ticket;
}

function ticketBrain(ticket: string, source?: Source): Brain {
  const supabase = supabaseAnon();
  return {
    async match(embedding, k) {
      return check(
        await supabase.rpc("api_match_chunks", {
          p_ticket: ticket,
          query_embedding: JSON.stringify(embedding),
          k,
          p_source: source ?? null,
        }),
      ) as Row[];
    },
    async recent(since, k) {
      return check(await supabase.rpc("api_recent_chunks", { p_ticket: ticket, since, k, p_source: source ?? null })) as Row[];
    },
  };
}

async function embed(text: string) {
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const res = await openai.embeddings.create({ model: "text-embedding-3-small", input: text });
  return res.data[0].embedding;
}

const int = (v: unknown, fallback: number, min: number, max: number) => {
  const n = typeof v === "number" ? Math.floor(v) : typeof v === "string" ? parseInt(v, 10) : NaN;
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
};
const sourceOf = (v: unknown) => (SOURCES as readonly unknown[]).includes(v) ? (v as Source) : undefined;

/** Excerpts as plain text an agent can read: header line, then the content. */
function formatRows(rows: Row[]) {
  if (!rows.length) return "No memories matched. The brain may be empty: sync at /app.";
  return rows
    .map((r, i) => {
      const sim = r.similarity != null ? ` · similarity ${r.similarity.toFixed(2)}` : "";
      const session = r.session_id ? ` · session ${r.session_id}` : "";
      return `[${i + 1}] ${SOURCE_LABEL[r.source]} · ${fmtDate(r.created_at)} · ${r.project ?? "unknown project"}${session}${sim}\n${r.content.slice(0, 2400)}`;
    })
    .join("\n\n---\n\n");
}

const text = (t: string, isError = false): ToolResult => ({ content: [{ type: "text", text: t }], ...(isError && { isError }) });

async function callTool(key: string, ip: string, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  if (!TOOLS.some((t) => t.name === name)) return text(`Unknown tool: ${name}`, true);
  const needsOpenAI = name === "search_memories" || name === "ask_brain";
  if (needsOpenAI && !process.env.OPENAI_API_KEY) return text("OPENAI_API_KEY is not configured on the server.", true);

  // Validate before counting the call, so a malformed request doesn't burn the user's 30s window.
  const query = String(args.query ?? args.question ?? "").trim();
  if (needsOpenAI && !query) return text(`\`${name === "ask_brain" ? "question" : "query"}\` is required.`, true);
  if (query.length > MAX_QUERY) return text(`Keep it under ${MAX_QUERY} characters.`, true);

  const ticket = await startCall(key, name, ip);

  switch (name) {
    case "search_memories": {
      const brain = ticketBrain(ticket, sourceOf(args.source));
      const days = args.days == null ? 0 : int(args.days, 0, 1, 3650);
      const rows = await retrieve(brain, await embed(query), { k: int(args.limit, 10, 1, 50), days });
      return text(formatRows(rows));
    }
    case "recent_activity": {
      const brain = ticketBrain(ticket, sourceOf(args.source));
      const rows = await brain.recent(daysAgo(int(args.days, 7, 1, 3650)), int(args.limit, 15, 1, 50));
      return text(formatRows(rows));
    }
    case "ask_brain": {
      const question = query;
      const roast = /\broast\b/i.test(question);
      const rows = await retrieve(ticketBrain(ticket), await embed(roast ? ROAST_QUERY : question), {
        k: 12,
        days: timeHint(question),
      });
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const completion = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        temperature: roast ? 0.8 : 0.3,
        messages: [
          { role: "system", content: systemPrompt(roast) },
          { role: "user", content: `Memories:\n\n${memoriesBlock(rows)}\n\n---\n\nQuestion: ${question}` },
        ],
      });
      const answer = completion.choices[0]?.message?.content?.trim() || "(no answer)";
      const sources = toCitations(rows)
        .map((c) => `[${c.n}] ${SOURCE_LABEL[c.source]} · ${fmtDate(c.date)} · ${c.project ?? "unknown project"}: ${c.snippet}`)
        .join("\n");
      return text(rows.length ? `${answer}\n\nSources:\n${sources}` : answer);
    }
    case "list_sources": {
      const stats = check(await supabaseAnon().rpc("api_source_stats", { p_ticket: ticket })) as {
        source: Source;
        sessions: number;
        chunks: number;
        projects: number;
        last_sync: string | null;
      }[];
      if (!stats.length) return text("The brain is empty. Sync sources at /app.");
      return text(
        stats
          .map(
            (s) =>
              `${SOURCE_LABEL[s.source] ?? s.source}: ${s.sessions} sessions, ${s.chunks} excerpts, ${s.projects} projects, last synced ${fmtDate(s.last_sync)}`,
          )
          .join("\n"),
      );
    }
    default:
      return text(`Unknown tool: ${name}`, true);
  }
}

const ok = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id, result });
const fail = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Handle one message. Returns null for notifications (no response body). */
async function handle(key: string, ip: string, msg: Rpc) {
  const isNotification = msg.id === undefined;
  switch (msg.method) {
    case "initialize": {
      // Fail fast on a bad key so misconfiguration shows up when the client connects.
      const valid = check(await supabaseAnon().rpc("api_check_key", { p_key: key, p_ip: ip })) as boolean;
      if (!valid) throw new AuthError("Invalid or revoked API key.");
      const requested = String(msg.params?.protocolVersion ?? "");
      return ok(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "brainiac", title: "Brainiac", version: "1.0.0" },
        instructions:
          "Brainiac is the user's second brain: their past Claude Code and Codex sessions, GitHub activity, Notion pages and Markdown/Obsidian notes. " +
          "Call search_memories whenever past context would help: earlier decisions, how something was fixed before, " +
          "project conventions, or what the user was working on.",
      });
    }
    case "ping":
      return isNotification ? null : ok(msg.id, {});
    case "tools/list":
      return ok(msg.id, { tools: TOOLS });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        return ok(msg.id, await callTool(key, ip, name, args));
      } catch (e) {
        if (e instanceof AuthError) throw e;
        if (e instanceof LimitError) return ok(msg.id, text(e.message, true));
        return ok(msg.id, text(`Brainiac hit an error: ${(e as Error).message}`, true));
      }
    }
    default:
      return isNotification ? null : fail(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Client IP. On Vercel, x-real-ip / x-forwarded-for are set by the platform, not the caller. */
const clientIp = (req: Request) =>
  req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

export async function POST(req: Request) {
  const key = req.headers.get("authorization")?.match(/^Bearer\s+(brn_[a-f0-9]{48})\s*$/i)?.[1];
  if (!key) {
    return json(fail(null, -32001, "Missing or malformed API key. Send `Authorization: Bearer brn_…` (create one at /app/profile)."), 401, {
      "WWW-Authenticate": 'Bearer realm="brainiac"',
    });
  }

  const body = (await req.json().catch(() => undefined)) as Rpc | Rpc[] | undefined;
  if (!body || typeof body !== "object") return json(fail(null, -32700, "Parse error"), 400);

  // One message per request: batching would let a client fan out tool calls in a single POST.
  if (Array.isArray(body)) return json(fail(null, -32600, "Batch requests are not supported."), 400);
  const ip = clientIp(req);
  try {
    const responses = [await handle(key, ip, body)].filter(Boolean);
    if (!responses.length) return new Response(null, { status: 202 });
    return json(responses[0]);
  } catch (e) {
    if (e instanceof AuthError) return json(fail(null, -32001, e.message), 401, { "WWW-Authenticate": 'Bearer realm="brainiac"' });
    if (e instanceof LimitError)
      return json(fail(body.id, -32029, e.message), 429, { "Retry-After": String(e.retryAfter) });
    return json(fail(body.id, -32603, "Internal error"), 500);
  }
}

// Stateless server: no server-initiated SSE stream and no sessions to end.
export function GET() {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
}
export function DELETE() {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
}
