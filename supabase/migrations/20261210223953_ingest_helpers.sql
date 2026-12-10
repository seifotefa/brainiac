-- Ingest helpers: stored content hash for dedupe, atomic job counters, Vault secret lookup.

drop index if exists public.chunks_dedupe_idx;
alter table public.chunks add column content_hash text generated always as (md5(content)) stored;
create unique index chunks_dedupe_idx on public.chunks(user_id, source, session_id, content_hash);

-- Atomic counter bumps for concurrent ingest batches
create or replace function public.bump_sync_job(p_job uuid, p_add jsonb)
returns void language sql security definer set search_path = public as $$
  update public.sync_jobs set
    claude_sessions = claude_sessions + coalesce((p_add->>'claude_sessions')::int, 0),
    codex_sessions  = codex_sessions  + coalesce((p_add->>'codex_sessions')::int, 0),
    github_repos    = github_repos    + coalesce((p_add->>'github_repos')::int, 0),
    files_done      = files_done      + coalesce((p_add->>'files_done')::int, 0),
    chunks          = chunks          + coalesce((p_add->>'chunks')::int, 0),
    updated_at = now()
  where id = p_job;
$$;
revoke execute on function public.bump_sync_job(uuid, jsonb) from public, anon, authenticated;

-- Server-only secret lookup from Vault
create or replace function public.app_secret(secret_name text)
returns text language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = secret_name limit 1;
$$;
revoke execute on function public.app_secret(text) from public, anon, authenticated;
grant execute on function public.app_secret(text) to service_role;
grant execute on function public.bump_sync_job(uuid, jsonb) to service_role;
