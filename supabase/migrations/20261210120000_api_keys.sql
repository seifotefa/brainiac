-- API keys so agents (via the MCP endpoint) can query a user's brain without a browser session.
-- Only the SHA-256 of a key is stored. The raw key is shown once, at creation.
-- The /api/mcp route uses the anon key, so the brain is reached only through the
-- security-definer api_* functions below, which resolve the key to its owner.

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null default 'Agent',
  prefix text not null,
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists api_keys_user_id_idx on public.api_keys (user_id);
alter table public.api_keys enable row level security;

-- Owners can list and revoke their keys; inserts go through create_api_key().
create policy "own keys: select" on public.api_keys
  for select to authenticated using (user_id = (select auth.uid()));
create policy "own keys: update" on public.api_keys
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own keys: delete" on public.api_keys
  for delete to authenticated using (user_id = (select auth.uid()));
-- Column grants: owners never read key_hash and can only rename or revoke.
revoke all on public.api_keys from anon, authenticated;
grant select (id, user_id, name, prefix, created_at, last_used_at, revoked_at) on public.api_keys to authenticated;
grant update (revoked_at, name) on public.api_keys to authenticated;
grant delete on public.api_keys to authenticated;

-- Mint a key: returns the raw key once. Max 10 live keys per user.
create or replace function public.create_api_key(p_name text default 'Agent')
returns text
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  uid uuid := (select auth.uid());
  raw text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if (select count(*) from public.api_keys where user_id = uid and revoked_at is null) >= 10 then
    raise exception 'too many keys: revoke one first';
  end if;
  raw := 'brn_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.api_keys (user_id, name, prefix, key_hash)
  values (uid, coalesce(nullif(trim(p_name), ''), 'Agent'), left(raw, 12),
          encode(extensions.digest(raw, 'sha256'), 'hex'));
  return raw;
end;
$$;
revoke all on function public.create_api_key(text) from public, anon;
grant execute on function public.create_api_key(text) to authenticated;

-- Internal: raw key → owner (or null). Not callable from the API.
create or replace function public.api_key_owner(p_key text)
returns uuid
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  uid uuid;
begin
  update public.api_keys
     set last_used_at = now()
   where key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex')
     and revoked_at is null
  returning user_id into uid;
  return uid;
end;
$$;
revoke all on function public.api_key_owner(text) from public, anon, authenticated;

create or replace function public.api_match_chunks(p_key text, query_embedding extensions.vector, k integer default 12, p_source text default null)
returns table (id bigint, source text, session_id text, project text, created_at timestamptz, content text, similarity double precision)
language plpgsql
volatile
security definer
set search_path to 'public', 'extensions'
as $$
declare
  uid uuid := public.api_key_owner(p_key);
begin
  if uid is null then raise exception 'invalid api key' using errcode = '28000'; end if;
  return query
    select c.id, c.source, c.session_id, c.project, c.created_at, c.content,
           1 - (c.embedding <=> query_embedding) as similarity
    from public.chunks c
    where c.user_id = uid and (p_source is null or c.source = p_source)
    order by c.embedding <=> query_embedding
    limit least(greatest(k, 1), 50);
end;
$$;

create or replace function public.api_recent_chunks(p_key text, since timestamptz, k integer default 12, p_source text default null)
returns table (id bigint, source text, session_id text, project text, created_at timestamptz, content text)
language plpgsql
volatile
security definer
set search_path to 'public'
as $$
declare
  uid uuid := public.api_key_owner(p_key);
begin
  if uid is null then raise exception 'invalid api key' using errcode = '28000'; end if;
  return query
    select c.id, c.source, c.session_id, c.project, c.created_at, c.content
    from public.chunks c
    where c.user_id = uid and c.created_at >= since and (p_source is null or c.source = p_source)
    order by c.created_at desc
    limit least(greatest(k, 1), 50);
end;
$$;

create or replace function public.api_source_stats(p_key text)
returns table (source text, sessions bigint, chunks bigint, projects bigint, last_sync timestamptz)
language plpgsql
volatile
security definer
set search_path to 'public'
as $$
declare
  uid uuid := public.api_key_owner(p_key);
begin
  if uid is null then raise exception 'invalid api key' using errcode = '28000'; end if;
  return query
    select c.source, count(distinct c.session_id), count(*), count(distinct c.project), max(c.inserted_at)
    from public.chunks c where c.user_id = uid
    group by c.source;
end;
$$;

revoke all on function public.api_match_chunks(text, extensions.vector, integer, text) from public;
revoke all on function public.api_recent_chunks(text, timestamptz, integer, text) from public;
revoke all on function public.api_source_stats(text) from public;
grant execute on function public.api_match_chunks(text, extensions.vector, integer, text) to anon, authenticated;
grant execute on function public.api_recent_chunks(text, timestamptz, integer, text) to anon, authenticated;
grant execute on function public.api_source_stats(text) to anon, authenticated;
