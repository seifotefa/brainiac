import OpenAI from "openai";
import { createClient } from "@/lib/supabase/server";
import { SOURCE_LABEL, type Citation } from "@/lib/types";

type Msg = { role: "user" | "assistant"; content: string };
type Row = {
  id: number;
  source: Citation["source"];
  session_id: string | null;
  project: string | null;
  created_at: string | null;
  content: string;
  similarity?: number;
};

/** A readable one-liner from a chunk: prefer what the user asked, strip role labels and markdown noise. */
function snippetOf(content: string) {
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

const BASE = `You are Brainiac, a second brain built from the user's own Claude Code sessions, Codex sessions, GitHub activity and Notion pages.
You speak directly to the user ("you"). Tone: calm, sharp, quietly confident, with dry humor used sparingly. Never gushing.

Rules:
- Answer ONLY from the numbered memories below. Speak as if you remember them: never say "context", "excerpts" or "provided".
- For broad questions (what do I do, habits, summaries), synthesize patterns across the memories: group by project, name what was built, fixed and asked for. Commit to an answer.
- Only if the memories are truly unrelated to the question, say so in one line and suggest what to sync or ask instead.
- Cite excerpts inline with bracketed numbers like [2] or [1][4], right after the claim they support.
- Be specific: name projects, repos, files, errors, libraries and dates that appear in the context.
- Prefer short paragraphs and tight bullet lists. No headings bigger than bold text. No preamble.
- "User:" lines are things the user said; "Assistant:" lines are what their AI tools said back.
- Notion memories are the user's own written pages and notes.`;

const ROAST = `${BASE}

Special mode: ROAST. Deliver a playful-but-accurate roast of the user's coding habits, grounded ONLY in patterns visible in the excerpts
(repeated bugs, vague prompts, abandoned branches, "just make it work" energy, naming crimes, late-night commits, retry loops).
Every jab must be backed by a citation. 4–6 bullets, then one-line verdict in bold. Affectionate, never cruel.`;

const timeHint = (q: string) => {
  const s = q.toLowerCase();
  if (/today|yesterday/.test(s)) return 2;
  if (/last week|this week|past week|7 days/.test(s)) return 7;
  if (/this month|last month|past month|30 days/.test(s)) return 31;
  return 0;
};

const fmtDate = (d: string | null) =>
  d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "undated";

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!process.env.OPENAI_API_KEY) return new Response("OPENAI_API_KEY is not configured.", { status: 500 });

  const body = (await req.json().catch(() => null)) as { messages?: Msg[] } | null;
  const history = (body?.messages ?? []).filter((m) => m.content?.trim()).slice(-8);
  const question = history.at(-1)?.content?.trim();
  if (!question) return new Response("Ask something.", { status: 400 });

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const roast = /\broast\b/i.test(question);

  // Retrieval query: include the previous user turn so follow-ups keep their context.
  const prevUser = history.filter((m) => m.role === "user").slice(-2, -1)[0]?.content ?? "";
  const retrievalText = roast
    ? "bugs errors frustration retry fix again broken why not working just make it work hack quick fix TODO"
    : `${prevUser}\n${question}`.trim();

  const t0 = Date.now();
  const totalPromise = supabase.from("chunks").select("id", { count: "exact", head: true });
  const emb = await openai.embeddings.create({ model: "text-embedding-3-small", input: retrievalText });
  const { data: matches, error } = await supabase.rpc("match_chunks", {
    query_embedding: JSON.stringify(emb.data[0].embedding),
    p_user_id: user.id,
    k: 12,
  });
  if (error) return new Response(error.message, { status: 500 });

  let rows = (matches ?? []) as Row[];
  const days = timeHint(question);
  if (days) {
    const { data: recent } = await supabase.rpc("recent_chunks", {
      p_user_id: user.id,
      since: new Date(Date.now() - days * 86400000).toISOString(),
      k: 10,
    });
    const seen = new Set(rows.map((r) => r.id));
    const fresh = ((recent ?? []) as Row[]).filter((r) => !seen.has(r.id));
    rows = [...fresh, ...rows].slice(0, 16);
  }

  const citations: Citation[] = rows.map((r, i) => ({
    n: i + 1,
    source: r.source,
    date: r.created_at,
    project: r.project,
    snippet: snippetOf(r.content),
    similarity: r.similarity,
  }));
  const meta = {
    type: "meta",
    citations,
    searched: (await totalPromise).count ?? rows.length,
    retrievalMs: Date.now() - t0,
  };

  const context = rows.length
    ? rows
        .map(
          (r, i) =>
            `[${i + 1}] ${SOURCE_LABEL[r.source]} · ${fmtDate(r.created_at)} · ${r.project ?? "unknown project"}\n${r.content.slice(0, 3200)}`,
        )
        .join("\n\n---\n\n")
    : "(no memories found: the user's brain is empty or nothing matched)";

  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const stream = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    stream: true,
    temperature: roast ? 0.8 : 0.3,
    messages: [
      { role: "system", content: `${roast ? ROAST : BASE}\n\nToday is ${today}.` },
      ...history.slice(0, -1).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) })),
      { role: "user", content: `Memories:\n\n${context}\n\n---\n\nQuestion: ${question}` },
    ],
  });

  // NDJSON events: one "meta" line (sources + timing), then "delta" lines with answer text.
  const encoder = new TextEncoder();
  const send = (c: ReadableStreamDefaultController, obj: unknown) => c.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
  const readable = new ReadableStream({
    async start(controller) {
      send(controller, meta);
      try {
        for await (const part of stream) {
          const delta = part.choices[0]?.delta?.content;
          if (delta) send(controller, { type: "delta", text: delta });
        }
      } catch {
        send(controller, { type: "delta", text: "\n\n(My train of thought derailed. Try again.)" });
      }
      controller.close();
    },
  });

  return new Response(readable, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
