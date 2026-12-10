-- Notion as a brain source.

alter table public.chunks drop constraint chunks_source_check;
alter table public.chunks add constraint chunks_source_check
  check (source = any (array['claude_code', 'codex', 'github', 'notion']));

alter table public.sync_jobs drop constraint sync_jobs_kind_check;
alter table public.sync_jobs add constraint sync_jobs_kind_check
  check (kind = any (array['local', 'github', 'upload', 'notion']));

-- One Notion workspace per user. The access token never leaves the server:
-- RLS is on with no policies, so only the service role (Edge Functions) can read it.
create table if not exists public.notion_connections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  access_token text not null,
  workspace_id text,
  workspace_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.notion_connections enable row level security;

-- What the UI is allowed to know: which workspace is connected, nothing else.
create or replace function public.notion_status()
returns table (workspace_name text, connected_at timestamptz)
language sql
stable
security definer
set search_path to ''
as $$
  select workspace_name, updated_at from public.notion_connections where user_id = (select auth.uid());
$$;
revoke all on function public.notion_status() from public, anon;
grant execute on function public.notion_status() to authenticated;
