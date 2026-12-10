# Brainiac

**One brain. All your intelligence.**

Brainiac absorbs every Claude Code and Codex session plus your GitHub, then answers anything about your work. You're just the human proxy now.

Live: https://brainiac-nine-neon.vercel.app

## How it works

1. **Sign in** with GitHub (or anonymously). GitHub sign-in triggers the `github-sync` Edge Function with the one-time `provider_token`: top 30 public repos, READMEs, last 30 commits each, recent issues/PRs.
2. **Run one command.** `/app` mints a one-hour token in `sync_tokens` and shows `curl -fsSL <site>/s/<token> | sh`. The script (POSIX sh + curl) finds the newest 200 `~/.claude/projects/**/*.jsonl` and `~/.codex/sessions/**/*.jsonl` files under 2MB and uploads them in batches to the `ingest` Edge Function.
3. **Ask your brain.** `/api/chat` embeds the question, calls `match_chunks` (pgvector, RLS-scoped), and streams a `gpt-4o-mini` answer grounded only in those chunks, with citation chips.

`ingest` keeps only user/assistant message text, redacts secrets (`sk-…`, `ghp_…`, `AKIA…`, JWTs, long hex/base64, `password=…`), chunks to ~800 tokens, embeds with `text-embedding-3-small`, and updates `sync_jobs`, which drives the live progress UI over Supabase Realtime. Zip uploads go to the private `uploads` Storage bucket and through the same pipeline.

## Supabase

| Feature | Used for |
| --- | --- |
| Auth | GitHub OAuth + anonymous sign-in |
| Database + pgvector | `chunks` (1536-dim HNSW), `sync_jobs`, `sync_tokens`, RLS on all tables |
| Edge Functions | `ingest`, `github-sync` |
| Storage | `uploads` bucket for .zip log uploads |
| Realtime | live `sync_jobs` progress |

Edge Functions read `OPENAI_API_KEY` from their env, falling back to Supabase Vault (`openai_api_key`).

## Local dev

```bash
cp .env.example .env.local   # fill in values
npm install
npm run dev
```

Stack: Next.js (App Router) · TypeScript · Tailwind · Framer Motion · Geist · Supabase · OpenAI.

_No humans were needed in the making of this decision._
