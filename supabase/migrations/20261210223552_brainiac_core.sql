-- Core schema: sync tokens, sync jobs, the chunks table (pgvector), search functions, uploads bucket.

create extension if not exists vector with schema extensions;

-- One-hour tokens that authorize the curl | sh sync script
create table public.sync_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  expires_at timestamptz not null default now() + interval '1 hour',
  created_at timestamptz not null default now()
);
create index sync_tokens_user_idx on public.sync_tokens(user_id);

-- Progress rows that drive the Realtime UI
create table public.sync_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'local' check (kind in ('local','github','upload')),
  status text not null default 'pending' check (status in ('pending','running','done','error')),
  stage text,
  claude_sessions int not null default 0,
  codex_sessions int not null default 0,
  github_repos int not null default 0,
  files_total int not null default 0,
  files_done int not null default 0,
  chunks int not null default 0,
  message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sync_jobs_user_idx on public.sync_jobs(user_id, created_at desc);
alter table public.sync_jobs replica identity full;
alter publication supabase_realtime add table public.sync_jobs;

-- The brain
create table public.chunks (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null check (source in ('claude_code','codex','github')),
  session_id text,
  project text,
  created_at timestamptz,
  content text not null,
  embedding extensions.vector(1536),
  inserted_at timestamptz not null default now()
);
create index chunks_user_idx on public.chunks(user_id, source);
create index chunks_embedding_idx on public.chunks using hnsw (embedding extensions.vector_cosine_ops);
create unique index chunks_dedupe_idx on public.chunks(user_id, source, session_id, md5(content));

-- RLS everywhere
alter table public.sync_tokens enable row level security;
alter table public.sync_jobs enable row level security;
alter table public.chunks enable row level security;

create policy "own tokens read" on public.sync_tokens for select to authenticated using (user_id = (select auth.uid()));
create policy "own tokens insert" on public.sync_tokens for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own jobs read" on public.sync_jobs for select to authenticated using (user_id = (select auth.uid()));
create policy "own chunks read" on public.chunks for select to authenticated using (user_id = (select auth.uid()));
create policy "own chunks delete" on public.chunks for delete to authenticated using (user_id = (select auth.uid()));

-- Vector search, scoped to the caller
create or replace function public.match_chunks(query_embedding extensions.vector(1536), p_user_id uuid, k int default 12)
returns table (id bigint, source text, session_id text, project text, created_at timestamptz, content text, similarity float)
language sql stable security invoker set search_path = public, extensions
as $$
  select c.id, c.source, c.session_id, c.project, c.created_at, c.content,
         1 - (c.embedding <=> query_embedding) as similarity
  from public.chunks c
  where c.user_id = p_user_id and c.user_id = (select auth.uid())
  order by c.embedding <=> query_embedding
  limit k;
$$;

-- Recent chunks (for "summarize my last week" style questions)
create or replace function public.recent_chunks(p_user_id uuid, since timestamptz, k int default 12)
returns table (id bigint, source text, session_id text, project text, created_at timestamptz, content text)
language sql stable security invoker set search_path = public
as $$
  select c.id, c.source, c.session_id, c.project, c.created_at, c.content
  from public.chunks c
  where c.user_id = p_user_id and c.user_id = (select auth.uid()) and c.created_at >= since
  order by c.created_at desc
  limit k;
$$;

-- Per-source stats for the profile page
create or replace function public.source_stats()
returns table (source text, sessions bigint, chunks bigint, projects bigint, last_sync timestamptz)
language sql stable security invoker set search_path = public
as $$
  select source, count(distinct session_id), count(*), count(distinct project), max(inserted_at)
  from public.chunks where user_id = (select auth.uid())
  group by source;
$$;

-- Uploads bucket: users write only into their own folder
insert into storage.buckets (id, name, public, file_size_limit)
values ('uploads', 'uploads', false, 52428800) on conflict (id) do nothing;

create policy "own uploads insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own uploads read" on storage.objects for select to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text);
