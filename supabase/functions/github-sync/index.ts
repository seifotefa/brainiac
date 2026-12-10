// github-sync: called from the auth callback with the user's GitHub provider_token.
// Reads public repos (top 30 by recent push): README, last 30 commits, recent issues/PRs.
import { admin, bumpJob, chunkText, cors, json, openaiKey, storeChunks, type ChunkRow } from "../_shared/brain.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const db = admin();

type Repo = { name: string; full_name: string; pushed_at: string; description: string | null; language: string | null; fork: boolean; visibility?: string; private: boolean; stargazers_count: number };

async function gh<T>(token: string, path: string, raw = false): Promise<T | null> {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "brainiac-sync",
    },
  });
  if (!res.ok) return null;
  return (raw ? await res.text() : await res.json()) as T;
}

const day = (d: string) => d.slice(0, 10);

async function syncRepo(userId: string, token: string, repo: Repo): Promise<ChunkRow[]> {
  const rows: ChunkRow[] = [];
  const base = { user_id: userId, source: "github" as const, project: repo.name };

  const [readme, commits, issues] = await Promise.all([
    gh<string>(token, `/repos/${repo.full_name}/readme`, true),
    gh<{ sha: string; commit: { message: string; author: { date: string } | null } }[]>(
      token,
      `/repos/${repo.full_name}/commits?per_page=30`,
    ),
    gh<{ number: number; title: string; body: string | null; state: string; created_at: string; pull_request?: unknown }[]>(
      token,
      `/repos/${repo.full_name}/issues?state=all&per_page=20&sort=updated`,
    ),
  ]);

  const header = `Repository ${repo.full_name}${repo.language ? ` (${repo.language})` : ""}${repo.description ? `: ${repo.description}` : ""}`;

  if (readme) {
    rows.push(
      ...chunkText(`${header}\n\nREADME:\n${readme.slice(0, 12000)}`, {
        ...base,
        session_id: `${repo.full_name}#readme`,
        created_at: repo.pushed_at,
      }).slice(0, 4),
    );
  }

  if (commits?.length) {
    const lines = commits.map((c) => `- ${c.commit.author?.date ? day(c.commit.author.date) : "?"} ${c.sha.slice(0, 7)} ${c.commit.message.split("\n")[0]}`);
    rows.push(
      ...chunkText(`${header}\n\nRecent commits (newest first):\n${lines.join("\n")}`, {
        ...base,
        session_id: `${repo.full_name}#commits`,
        created_at: commits[0].commit.author?.date ?? repo.pushed_at,
      }),
    );
  }

  if (issues?.length) {
    const text = issues
      .map((i) => `${i.pull_request ? "PR" : "Issue"} #${i.number} [${i.state}] ${day(i.created_at)}: ${i.title}${i.body ? `\n${i.body.slice(0, 600)}` : ""}`)
      .join("\n\n");
    rows.push(
      ...chunkText(`${header}\n\nRecent issues and pull requests:\n${text}`, {
        ...base,
        session_id: `${repo.full_name}#issues`,
        created_at: issues[0].created_at,
      }).slice(0, 4),
    );
  }

  return rows;
}

async function run(userId: string, jobId: string, token: string) {
  try {
    const repos = (await gh<Repo[]>(token, "/user/repos?visibility=public&affiliation=owner&sort=pushed&per_page=30")) ?? [];
    const publicRepos = repos.filter((r) => !r.private).slice(0, 30);
    await bumpJob(db, jobId, { files_total: publicRepos.length, stage: "github" });
    const key = await openaiKey(db);

    // Small concurrency to stay friendly with both GitHub and OpenAI.
    for (let i = 0; i < publicRepos.length; i += 4) {
      const batch = publicRepos.slice(i, i + 4);
      const results = await Promise.all(
        batch.map(async (r) => {
          try {
            return await storeChunks(db, key, await syncRepo(userId, token, r));
          } catch (e) {
            console.error("repo failed", r.full_name, e);
            return 0;
          }
        }),
      );
      await bumpJob(db, jobId, {}, {
        github_repos: batch.length,
        files_done: batch.length,
        chunks: results.reduce((a, b) => a + b, 0),
      });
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
  if (!userId || auth.user?.is_anonymous) return json({ error: "unauthorized" }, 401);

  const { provider_token } = await req.json().catch(() => ({}));
  if (!provider_token) return json({ error: "missing provider_token" }, 400);

  // One GitHub sync at a time per user.
  const { data: running } = await db
    .from("sync_jobs")
    .select("id")
    .eq("user_id", userId)
    .eq("kind", "github")
    .eq("status", "running")
    .gt("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString())
    .maybeSingle();
  if (running) return json({ job: running.id, already: true }, 202);

  const { data: job, error } = await db
    .from("sync_jobs")
    .insert({ user_id: userId, kind: "github", status: "running", stage: "github" })
    .select("id")
    .single();
  if (error) return json({ error: error.message }, 500);

  EdgeRuntime.waitUntil(run(userId, job.id, provider_token));
  return json({ job: job.id }, 202);
});
