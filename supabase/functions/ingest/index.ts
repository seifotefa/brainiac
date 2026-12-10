// ingest: receives Claude Code / Codex JSONL and Markdown notes from the curl|sh script (token auth)
// or a .zip from Storage (user JWT), then parses, redacts, chunks, embeds and stores.
import JSZip from "npm:jszip@3";
import {
  admin,
  bumpJob,
  chunkSession,
  chunkText,
  cors,
  json,
  openaiKey,
  parseJsonl,
  parseMarkdown,
  storeChunks,
  type Source,
} from "../_shared/brain.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const db = admin();

async function userFromToken(token: string | null): Promise<string | null> {
  if (!token) return null;
  const { data } = await db
    .from("sync_tokens")
    .select("user_id")
    .eq("token", token)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  return data?.user_id ?? null;
}

async function ownsJob(userId: string, jobId: string | null) {
  if (!jobId) return false;
  const { data } = await db.from("sync_jobs").select("id").eq("id", jobId).eq("user_id", userId).maybeSingle();
  return !!data;
}

async function ingestFile(userId: string, source: "claude_code" | "codex", name: string, raw: string) {
  const fallbackId = name.split("/").pop()!.replace(/\.jsonl$/, "");
  const session = parseJsonl(raw, source, fallbackId);
  if (!session.messages.length) return 0;
  const rows = chunkSession(session, userId);
  return await storeChunks(db, await openaiKey(db), rows);
}

const MAX_NOTE_CHUNKS = 20;

/**
 * Notes arrive with parallel `path` (`vault/rel/path.md`) and `mtime` (unix seconds) fields.
 * A note is re-embedded only when its mtime changed since the last sync.
 */
async function ingestNotes(userId: string, files: File[], paths: string[], mtimes: string[]) {
  const notes = files.map((f, i) => {
    const s = Number(mtimes[i]);
    const id = (paths[i] || f.name).replace(/^\/+/, "").slice(0, 500);
    return { file: f, id, at: new Date(s > 0 ? s * 1000 : Date.now()).toISOString() };
  });
  const { data: existing } = await db
    .from("chunks")
    .select("session_id, created_at")
    .eq("user_id", userId)
    .eq("source", "notes")
    .in("session_id", notes.map((n) => n.id));
  const seen = new Map<string, number>();
  for (const r of existing ?? []) if (r.created_at) seen.set(r.session_id, Date.parse(r.created_at));

  let chunks = 0;
  for (const n of notes) {
    if (n.file.size > 1024 * 1024) continue;
    const prev = seen.get(n.id);
    if (prev !== undefined && prev === Date.parse(n.at)) continue;
    try {
      const { text } = parseMarkdown(await n.file.text(), n.id);
      const vault = n.id.includes("/") ? n.id.split("/")[0] : "Notes";
      const rows = chunkText(text, { user_id: userId, source: "notes", session_id: n.id, project: vault, created_at: n.at })
        .slice(0, MAX_NOTE_CHUNKS);
      if (prev !== undefined) await db.from("chunks").delete().eq("user_id", userId).eq("source", "notes").eq("session_id", n.id);
      chunks += await storeChunks(db, await openaiKey(db), rows);
    } catch (e) {
      console.error("note failed", n.id, e);
      if (String(e).includes("OPENAI_API_KEY")) throw e;
    }
  }
  return chunks;
}

async function processZip(userId: string, jobId: string, path: string) {
  try {
    const { data: blob, error } = await db.storage.from("uploads").download(path);
    if (error || !blob) throw error ?? new Error("Upload not found");
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const entries = Object.values(zip.files).filter(
      (f) => !f.dir && f.name.endsWith(".jsonl") && !f.name.includes("__MACOSX"),
    );
    const sourceOf = (n: string): "claude_code" | "codex" =>
      /codex|rollout-/i.test(n) ? "codex" : "claude_code";
    const claude = entries.filter((e) => sourceOf(e.name) === "claude_code").length;
    const codex = entries.length - claude;
    await bumpJob(db, jobId, {
      files_total: entries.length,
      claude_sessions: claude,
      codex_sessions: codex,
      stage: claude ? "claude" : "codex",
    });

    // Claude first, then Codex, so the progress UI reads top to bottom.
    const ordered = [...entries].sort((a, b) => sourceOf(a.name).localeCompare(sourceOf(b.name)));
    for (const entry of ordered.slice(0, 300)) {
      const src = sourceOf(entry.name);
      const raw = await entry.async("string");
      let n = 0;
      if (raw.length <= 4 * 1024 * 1024) {
        try {
          n = await ingestFile(userId, src, entry.name, raw);
        } catch (e) {
          console.error("file failed", entry.name, e);
        }
      }
      await bumpJob(db, jobId, { stage: src === "codex" ? "codex" : "claude" }, { files_done: 1, chunks: n });
    }
    await bumpJob(db, jobId, { stage: "embedding" });
    await new Promise((r) => setTimeout(r, 600));
    await bumpJob(db, jobId, { stage: "done", status: "done" });
    await db.storage.from("uploads").remove([path]);
  } catch (e) {
    console.error(e);
    await bumpJob(db, jobId, { status: "error", message: String((e as Error)?.message ?? e) });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const type = req.headers.get("content-type") ?? "";

  /* ---------- Multipart batch of JSONL files from the script ---------- */
  if (type.includes("multipart/form-data")) {
    const form = await req.formData();
    const userId = await userFromToken(form.get("token") as string | null);
    if (!userId) return json({ error: "invalid or expired token" }, 401);
    const jobId = form.get("job") as string | null;
    if (!(await ownsJob(userId, jobId))) return json({ error: "unknown job" }, 404);
    const rawSource = form.get("source") as string;

    if (rawSource === "notes") {
      await bumpJob(db, jobId!, { stage: "notes" });
      const files = form.getAll("file").filter((v): v is File => v instanceof File);
      try {
        const chunks = await ingestNotes(userId, files, form.getAll("path").map(String), form.getAll("mtime").map(String));
        await bumpJob(db, jobId!, {}, { files_done: files.length, chunks });
        return json({ ok: true, files: files.length, chunks });
      } catch (e) {
        return json({ error: String(e) }, 500);
      }
    }

    const source = rawSource === "codex" ? "codex" : "claude_code";

    await bumpJob(db, jobId!, { stage: source === "codex" ? "codex" : "claude" });
    let chunks = 0;
    let files = 0;
    for (const value of form.getAll("file")) {
      if (!(value instanceof File)) continue;
      files++;
      if (value.size > 2 * 1024 * 1024) continue;
      try {
        chunks += await ingestFile(userId, source, value.name, await value.text());
      } catch (e) {
        console.error("file failed", value.name, e);
        if (String(e).includes("OPENAI_API_KEY")) return json({ error: String(e) }, 500);
      }
    }
    await bumpJob(db, jobId!, {}, { files_done: files, chunks });
    return json({ ok: true, files, chunks });
  }

  /* ---------- JSON control messages ---------- */
  const body = await req.json().catch(() => ({}));
  const action = body.action as string;

  if (action === "start" || action === "finish") {
    const userId = await userFromToken(body.token);
    if (!userId) return json({ error: "invalid or expired token" }, 401);

    if (action === "start") {
      const claude = Math.max(0, Number(body.claude) || 0);
      const codex = Math.max(0, Number(body.codex) || 0);
      const notes = Math.max(0, Number(body.notes) || 0);
      const { data, error } = await db
        .from("sync_jobs")
        .insert({
          user_id: userId,
          kind: "local",
          status: "running",
          stage: claude ? "claude" : codex ? "codex" : "notes",
          claude_sessions: claude,
          codex_sessions: codex,
          notes_files: notes,
          files_total: claude + codex + notes,
        })
        .select("id")
        .single();
      if (error) return json({ error: error.message }, 500);
      return json({ job: data.id });
    }

    if (!(await ownsJob(userId, body.job))) return json({ error: "unknown job" }, 404);
    await bumpJob(db, body.job, { stage: "embedding" });
    const { count } = await db.from("chunks").select("id", { count: "exact", head: true }).eq("user_id", userId);
    await new Promise((r) => setTimeout(r, 900));
    await bumpJob(db, body.job, { stage: "done", status: "done" });
    return json({ ok: true, chunks: count ?? 0 });
  }

  if (action === "upload") {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: auth } = await db.auth.getUser(jwt);
    const userId = auth.user?.id;
    if (!userId) return json({ error: "unauthorized" }, 401);
    const path = String(body.path ?? "");
    if (!path.startsWith(`${userId}/`)) return json({ error: "forbidden" }, 403);

    const { data: job, error } = await db
      .from("sync_jobs")
      .insert({ user_id: userId, kind: "upload", status: "running", stage: "unzipping" })
      .select("id")
      .single();
    if (error) return json({ error: error.message }, 500);
    EdgeRuntime.waitUntil(processZip(userId, job.id, path));
    return json({ job: job.id }, 202);
  }

  return json({ error: "unknown action" }, 400);
});

export type { Source };
