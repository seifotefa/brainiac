# Brainiac

**An MCP for Your Second Brain.**

Brainiac syncs your Claude Code and Codex sessions, GitHub, Notion and Markdown/Obsidian notes into one memory. Chat with it in the app, or query it from any agent over MCP.

Live: https://brainiac-nine-neon.vercel.app

## How it works

1. **Sign in** with GitHub (or anonymously). GitHub sign-in triggers the `github-sync` Edge Function with the one-time `provider_token`: top 30 public repos, READMEs, last 30 commits each, recent issues/PRs.
2. **Run one command.** `/app` mints a one-hour token in `sync_tokens` and shows `curl -fsSL <site>/s/<token> | sh`. The script (POSIX sh + curl) finds the newest 200 `~/.claude/projects/**/*.jsonl` and `~/.codex/sessions/**/*.jsonl` files under 2MB and uploads them in batches to the `ingest` Edge Function. The same run picks up the newest 300 Markdown notes (<1MB) from every Obsidian vault listed in `obsidian.json` plus any folders you name (`curl … | sh -s -- ~/notes ~/docs`, or `BRAINIAC_NOTES=~/a:~/b`), skipping hidden folders and `node_modules`. Notes are keyed by `<folder>/<path>` and only re-embedded when their mtime changes.
3. **Connect Notion** (optional). `/api/notion/connect` runs Notion's OAuth; the user picks which pages to share. `/api/notion/callback` swaps the code for a token and hands it to the `notion-sync` Edge Function, which stores it in `notion_connections` (service-role only) and absorbs the 80 most recently edited pages. Re-syncs skip pages that haven't changed.
4. **Ask your brain.** `/api/chat` embeds the question, calls `match_chunks` (pgvector, RLS-scoped), and streams a `gpt-4o-mini` answer grounded only in those chunks, with citation chips.

`ingest` keeps only user/assistant message text (for notes: strips frontmatter, `%%comments%%`, embeds and resolves `[[wikilinks]]`), redacts secrets (`sk-…`, `ghp_…`, `AKIA…`, JWTs, long hex/base64, `password=…`), chunks to ~800 tokens, embeds with `text-embedding-3-small`, and updates `sync_jobs`, which drives the live progress UI over Supabase Realtime. Zip uploads go to the private `uploads` Storage bucket and through the same pipeline.

## Use it from any agent (MCP)

1. Open **/app/profile → API keys** and create a key. It starts with `brn_` and is shown once; only its hash is stored.
2. Point any MCP client (Claude Code, Cursor, Codex…) at the streamable-HTTP endpoint `<site>/api/mcp` with `Authorization: Bearer brn_…`. For Claude Code:

```bash
claude mcp add --transport http brainiac https://brainiac-nine-neon.vercel.app/api/mcp --header "Authorization: Bearer brn_…"
```

Tools: `search_memories` (semantic search), `recent_activity` (latest work), `ask_brain` (synthesized answer with sources), `list_sources` (what's in the brain).

Limits are enforced in Postgres: 1 tool call per 30 seconds per key, plus a global cap. Each call trades the key for a 2-minute, 3-read ticket, so the data functions never see the key itself. Repeated bad keys from one IP are throttled.

## Supabase

| Feature | Used for |
| --- | --- |
| Auth | GitHub OAuth + anonymous sign-in |
| Database + pgvector | `chunks` (1536-dim HNSW), `sync_jobs`, `sync_tokens`, `notion_connections`, `api_keys`, `api_calls`, RLS on all tables. Full schema in `supabase/migrations` |
| Edge Functions | `ingest`, `github-sync`, `notion-sync` |
| Storage | `uploads` bucket for .zip log uploads |
| Realtime | live `sync_jobs` progress |

Edge Functions read `OPENAI_API_KEY` from their env, falling back to Supabase Vault (`openai_api_key`).

Notion needs a **public** integration at notion.so/profile/integrations (read content capability only) with redirect URI `<site>/api/notion/callback`. Put its `NOTION_CLIENT_ID` and `NOTION_CLIENT_SECRET` in the Next.js env (local and Vercel).

## Local dev

```bash
cp .env.example .env.local   # fill in values
npm install
npm run dev
```

Stack: Next.js (App Router) · TypeScript · Tailwind · Framer Motion · Geist · Supabase · OpenAI.

_No humans were needed in the making of this decision._
