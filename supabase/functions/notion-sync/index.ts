// notion-sync: reads the pages a user shared with Brainiac via Notion OAuth and absorbs them.
// POST { access_token, workspace_id?, workspace_name? } → store the connection, then sync.
// POST {}                                               → re-sync with the stored token.
import { admin, bumpJob, chunkText, cors, json, openaiKey, storeChunks } from "../_shared/brain.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const db = admin();

const MAX_PAGES = 80;
const MAX_BLOCK_CALLS_PER_PAGE = 6;
const MAX_PAGE_CHARS = 24000;

type RichText = { plain_text: string };
type Block = { id: string; type: string; has_children: boolean; [k: string]: any };
type Page = {
  id: string;
  url: string;
  last_edited_time: string;
  archived?: boolean;
  in_trash?: boolean;
  properties: Record<string, { type: string; title?: RichText[] }>;
};

/* ------------------------------------------------------------------ */
/* Notion API (≈3 req/s per integration, so we pace ourselves)        */
/* ------------------------------------------------------------------ */

let last = 0;
async function notion<T>(token: string, path: string, body?: unknown): Promise<T | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = last + 350 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await fetch(`https://api.notion.com/v1${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": "2022-06-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return (await res.json()) as T;
    if (res.status === 401) throw new Error("Notion access was revoked. Connect Notion again.");
    if (res.status !== 429 && res.status < 500) return null;
    const retry = Number(res.headers.get("retry-after")) || attempt + 1;
    await new Promise((r) => setTimeout(r, retry * 1000));
  }
  return null;
}

const plain = (rt?: RichText[]) => (rt ?? []).map((t) => t.plain_text).join("");

function titleOf(p: Page) {
  const prop = Object.values(p.properties ?? {}).find((v) => v.type === "title");
  return plain(prop?.title).trim() || "Untitled";
}

function blockText(b: Block): string {
  const d = b[b.type] ?? {};
  const t = plain(d.rich_text);
  switch (b.type) {
    case "heading_1":
      return `# ${t}`;
    case "heading_2":
      return `## ${t}`;
    case "heading_3":
      return `### ${t}`;
    case "bulleted_list_item":
    case "toggle":
      return `- ${t}`;
    case "numbered_list_item":
      return `1. ${t}`;
    case "to_do":
      return `- [${d.checked ? "x" : " "}] ${t}`;
    case "quote":
    case "callout":
      return `> ${t}`;
    case "code":
      return "```" + (d.language ?? "") + "\n" + t + "\n```";
    case "child_page":
      return `(sub-page: ${d.title ?? ""})`;
    case "child_database":
      return `(database: ${d.title ?? ""})`;
    case "bookmark":
    case "embed":
    case "link_preview":
      return d.url ? `(link: ${d.url})` : "";
    case "equation":
      return d.expression ?? "";
    case "table_row":
      return (d.cells ?? []).map((c: RichText[]) => plain(c)).join(" | ");
    default:
      return t;
  }
}

/** Page body as markdown-ish text: breadth-first over blocks, with a hard cap on API calls. */
async function pageText(token: string, pageId: string): Promise<string> {
  const lines: string[] = [];
  const queue: { id: string; depth: number }[] = [{ id: pageId, depth: 0 }];
  let calls = 0;
  while (queue.length && calls < MAX_BLOCK_CALLS_PER_PAGE) {
    const { id, depth } = queue.shift()!;
    let cursor: string | undefined;
    do {
      calls++;
      const res = await notion<{ results: Block[]; has_more: boolean; next_cursor: string | null }>(
        token,
        `/blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`,
      );
      if (!res) break;
      for (const b of res.results) {
        const text = blockText(b);
        if (text.trim()) lines.push("  ".repeat(depth) + text);
        // Don't descend into sub-pages: search returns them as pages of their own.
        if (b.has_children && depth < 2 && b.type !== "child_page" && b.type !== "child_database") {
          queue.push({ id: b.id, depth: depth + 1 });
        }
      }
      cursor = res.has_more ? res.next_cursor ?? undefined : undefined;
    } while (cursor && calls < MAX_BLOCK_CALLS_PER_PAGE);
    if (lines.join("\n").length > MAX_PAGE_CHARS) break;
  }
  return lines.join("\n").slice(0, MAX_PAGE_CHARS);
}

/* ------------------------------------------------------------------ */
/* Sync                                                                */
/* ------------------------------------------------------------------ */

async function run(userId: string, jobId: string, token: string, workspace: string | null) {
  try {
    // Most recently edited pages first.
    const pages: Page[] = [];
    let cursor: string | undefined;
    do {
      const res = await notion<{ results: Page[]; has_more: boolean; next_cursor: string | null }>(token, "/search", {
        filter: { property: "object", value: "page" },
        sort: { direction: "descending", timestamp: "last_edited_time" },
        page_size: 100,
        ...(cursor ? { start_cursor: cursor } : {}),
      });
      if (!res) break;
      pages.push(...res.results.filter((p) => !p.archived && !p.in_trash));
      cursor = res.has_more ? res.next_cursor ?? undefined : undefined;
    } while (cursor && pages.length < MAX_PAGES);
    const todo = pages.slice(0, MAX_PAGES);

    // Skip pages that haven't changed since we last absorbed them.
    const { data: existing } = await db
      .from("chunks")
      .select("session_id, created_at")
      .eq("user_id", userId)
      .eq("source", "notion");
    const seen = new Map<string, string>();
    for (const r of existing ?? []) if (r.created_at) seen.set(r.session_id, r.created_at);

    await bumpJob(db, jobId, { files_total: todo.length, stage: "notion" });
    const key = await openaiKey(db);

    for (const page of todo) {
      let added = 0;
      try {
        const prev = seen.get(page.id);
        if (!prev || new Date(prev) < new Date(page.last_edited_time)) {
          const title = titleOf(page);
          const body = await pageText(token, page.id);
          const rows = chunkText(
            `Notion page "${title}"${workspace ? ` in ${workspace}` : ""} (last edited ${page.last_edited_time.slice(0, 10)})\n${page.url}\n\n${body}`,
            { user_id: userId, source: "notion", session_id: page.id, project: title, created_at: page.last_edited_time },
          );
          if (prev) await db.from("chunks").delete().eq("user_id", userId).eq("source", "notion").eq("session_id", page.id);
          added = await storeChunks(db, key, rows);
        }
      } catch (e) {
        if (String((e as Error)?.message).includes("revoked")) throw e;
        console.error("page failed", page.id, e);
      }
      await bumpJob(db, jobId, {}, { files_done: 1, chunks: added });
    }
    await bumpJob(db, jobId, { status: "done", stage: "done" });
  } catch (e) {
    console.error(e);
    await bumpJob(db, jobId, { status: "error", message: String((e as Error)?.message ?? e) });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await db.auth.getUser(jwt);
  const userId = auth.user?.id;
  if (!userId) return json({ error: "unauthorized" }, 401);

  const body = (await req.json().catch(() => ({}))) as {
    access_token?: string;
    workspace_id?: string | null;
    workspace_name?: string | null;
  };

  let token = body.access_token;
  let workspace = body.workspace_name ?? null;
  if (token) {
    const { error } = await db.from("notion_connections").upsert({
      user_id: userId,
      access_token: token,
      workspace_id: body.workspace_id ?? null,
      workspace_name: workspace,
      updated_at: new Date().toISOString(),
    });
    if (error) return json({ error: error.message }, 500);
  } else {
    const { data } = await db.from("notion_connections").select("access_token, workspace_name").eq("user_id", userId).maybeSingle();
    if (!data) return json({ error: "Notion is not connected" }, 400);
    token = data.access_token as string;
    workspace = data.workspace_name as string | null;
  }

  // One Notion sync at a time per user.
  const { data: running } = await db
    .from("sync_jobs")
    .select("id")
    .eq("user_id", userId)
    .eq("kind", "notion")
    .eq("status", "running")
    .gt("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString())
    .maybeSingle();
  if (running) return json({ job: running.id, already: true }, 202);

  const { data: job, error } = await db
    .from("sync_jobs")
    .insert({ user_id: userId, kind: "notion", status: "running", stage: "notion" })
    .select("id")
    .single();
  if (error) return json({ error: error.message }, 500);

  EdgeRuntime.waitUntil(run(userId, job.id, token, workspace));
  return json({ job: job.id }, 202);
});
