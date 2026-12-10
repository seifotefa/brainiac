import OpenAI from "openai";
import { createClient } from "@/lib/supabase/server";
import { ROAST_QUERY, memoriesBlock, retrieve, systemPrompt, timeHint, toCitations, type Brain, type Row } from "@/lib/brain";

type Msg = { role: "user" | "assistant"; content: string };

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
    ? ROAST_QUERY
    : `${prevUser}\n${question}`.trim();

  const t0 = Date.now();
  const totalPromise = supabase.from("chunks").select("id", { count: "exact", head: true });
  const brain: Brain = {
    async match(embedding, k) {
      const { data, error } = await supabase.rpc("match_chunks", {
        query_embedding: JSON.stringify(embedding),
        p_user_id: user.id,
        k,
      });
      if (error) throw error;
      return (data ?? []) as Row[];
    },
    async recent(since, k) {
      const { data } = await supabase.rpc("recent_chunks", { p_user_id: user.id, since, k });
      return (data ?? []) as Row[];
    },
  };
  const emb = await openai.embeddings.create({ model: "text-embedding-3-small", input: retrievalText });
  let rows: Row[];
  try {
    rows = await retrieve(brain, emb.data[0].embedding, { k: 12, days: timeHint(question) });
  } catch (e) {
    return new Response((e as Error).message, { status: 500 });
  }

  const meta = {
    type: "meta",
    citations: toCitations(rows),
    searched: (await totalPromise).count ?? rows.length,
    retrievalMs: Date.now() - t0,
  };
  const context = memoriesBlock(rows);

  const stream = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    stream: true,
    temperature: roast ? 0.8 : 0.3,
    messages: [
      { role: "system", content: systemPrompt(roast) },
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
