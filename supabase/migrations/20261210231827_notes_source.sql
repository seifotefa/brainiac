-- Markdown / Obsidian notes as a brain source, shipped by the same curl | sh script.

alter table public.chunks drop constraint chunks_source_check;
alter table public.chunks add constraint chunks_source_check
  check (source = any (array['claude_code', 'codex', 'github', 'notion', 'notes']));

alter table public.sync_jobs add column if not exists notes_files integer not null default 0;

create or replace function public.bump_sync_job(p_job uuid, p_add jsonb)
returns void
language sql
security definer
set search_path to 'public'
as $$
  update public.sync_jobs set
    claude_sessions = claude_sessions + coalesce((p_add->>'claude_sessions')::int, 0),
    codex_sessions  = codex_sessions  + coalesce((p_add->>'codex_sessions')::int, 0),
    github_repos    = github_repos    + coalesce((p_add->>'github_repos')::int, 0),
    notes_files     = notes_files     + coalesce((p_add->>'notes_files')::int, 0),
    files_done      = files_done      + coalesce((p_add->>'files_done')::int, 0),
    chunks          = chunks          + coalesce((p_add->>'chunks')::int, 0),
    updated_at = now()
  where id = p_job;
$$;
