-- Rate limiting and abuse guards for the agent API, enforced in Postgres so they hold
-- whether a key is used through /api/mcp or straight against PostgREST with the public anon key.
--
--   * 1 tool call per 30 seconds per user (across all of that user's keys), race-safe.
--   * Global circuit breaker: 500 tool calls per hour across everyone, to cap OpenAI spend.
--   * 10 failed key checks per minute per IP, then that IP is locked out for the minute.
--   * Anonymous users can't mint keys; 5 new keys per user per day, 10 live at most.
--
-- A tool call starts with api_start_call(key), which applies the limits and returns a one-off
-- ticket. The data functions take that ticket (valid 2 minutes, 3 reads) instead of the key,
-- so data can only be read through a call that was counted.
--
-- api_start_call returns null for a bad key. Errors: SQLSTATE 28000 = bad ticket; PT429 = rate limited (DETAIL = seconds to wait);
-- PT503 = global cap reached. PostgREST turns PTxxx into that HTTP status.

drop function if exists public.api_match_chunks(text, extensions.vector, integer, text);
drop function if exists public.api_recent_chunks(text, timestamptz, integer, text);
drop function if exists public.api_source_stats(text);
drop function if exists public.api_key_owner(text);

create table if not exists public.api_calls (
  ticket uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  key_id uuid not null references public.api_keys (id) on delete cascade,
  tool text not null,
  ip text,
  uses integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists api_calls_user_created_idx on public.api_calls (user_id, created_at desc);
create index if not exists api_calls_created_idx on public.api_calls (created_at);
create index if not exists api_calls_key_id_idx on public.api_calls (key_id);
alter table public.api_calls enable row level security;
revoke all on public.api_calls from anon, authenticated;

create table if not exists public.api_auth_failures (
  id bigint generated always as identity primary key,
  ip text not null,
  created_at timestamptz not null default now()
);
create index if not exists api_auth_failures_ip_created_idx on public.api_auth_failures (ip, created_at desc);
alter table public.api_auth_failures enable row level security;
revoke all on public.api_auth_failures from anon, authenticated;

-- Internal: lock out an IP that keeps presenting bad keys.
create or replace function public.api_guard_ip(p_ip text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if (select count(*) from public.api_auth_failures
       where ip = coalesce(p_ip, 'unknown') and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'too many failed attempts' using errcode = 'PT429', detail = '60';
  end if;
end;
$$;

-- Internal: key → (key id, owner), recording a failure for a bad key.
create or replace function public.api_resolve_key(p_key text, p_ip text, out key_id uuid, out user_id uuid)
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.api_guard_ip(p_ip);
  select k.id, k.user_id into key_id, user_id
    from public.api_keys k
   where k.key_hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex')
     and k.revoked_at is null;
  if user_id is null then
    insert into public.api_auth_failures (ip) values (coalesce(p_ip, 'unknown'));
  end if;
end;
$$;

-- Is this key valid? Used at MCP initialize. Doesn't count against the call limit.
create or replace function public.api_check_key(p_key text, p_ip text default null)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  r record;
begin
  select * into r from public.api_resolve_key(p_key, p_ip);
  return r.user_id is not null;
end;
$$;

-- Count one tool call against the limits and return its ticket.
create or replace function public.api_start_call(p_key text, p_tool text, p_ip text default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  r record;
  last_call timestamptz;
  wait_s integer;
  t uuid;
begin
  select * into r from public.api_resolve_key(p_key, p_ip);
  -- Return (not raise) so the failure row recorded above is committed and counts toward the IP lockout.
  if r.user_id is null then return null; end if;

  -- Serialize this user's calls so two concurrent requests can't both slip through.
  perform pg_advisory_xact_lock(hashtextextended('api_calls:' || r.user_id::text, 0));

  select max(c.created_at) into last_call from public.api_calls c where c.user_id = r.user_id;
  if last_call is not null and last_call > now() - interval '30 seconds' then
    wait_s := greatest(1, ceil(30 - extract(epoch from now() - last_call))::integer);
    raise exception 'rate limited' using errcode = 'PT429', detail = wait_s::text;
  end if;

  if (select count(*) from public.api_calls c where c.created_at > now() - interval '1 hour') >= 500 then
    raise exception 'brainiac is busy' using errcode = 'PT503', detail = '300';
  end if;

  -- Housekeeping, cheap thanks to the created_at indexes.
  delete from public.api_calls c where c.created_at < now() - interval '2 days';
  delete from public.api_auth_failures f where f.created_at < now() - interval '1 day';

  update public.api_keys set last_used_at = now() where id = r.key_id;
  insert into public.api_calls (user_id, key_id, tool, ip)
  values (r.user_id, r.key_id, left(coalesce(p_tool, '?'), 64), left(p_ip, 64))
  returning ticket into t;
  return t;
end;
$$;

-- Internal: redeem a ticket for one read. Valid for 2 minutes and 3 reads.
create or replace function public.api_ticket_owner(p_ticket uuid)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  uid uuid;
begin
  update public.api_calls
     set uses = uses + 1
   where ticket = p_ticket and created_at > now() - interval '2 minutes' and uses < 3
  returning user_id into uid;
  if uid is null then raise exception 'invalid or expired call ticket' using errcode = '28000'; end if;
  return uid;
end;
$$;

create or replace function public.api_match_chunks(p_ticket uuid, query_embedding extensions.vector, k integer default 12, p_source text default null)
returns table (id bigint, source text, session_id text, project text, created_at timestamptz, content text, similarity double precision)
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  uid uuid := public.api_ticket_owner(p_ticket);
begin
  return query
    select c.id, c.source, c.session_id, c.project, c.created_at, c.content,
           1 - (c.embedding <=> query_embedding) as similarity
    from public.chunks c
    where c.user_id = uid and (p_source is null or c.source = p_source)
    order by c.embedding <=> query_embedding
    limit least(greatest(k, 1), 50);
end;
$$;

create or replace function public.api_recent_chunks(p_ticket uuid, since timestamptz, k integer default 12, p_source text default null)
returns table (id bigint, source text, session_id text, project text, created_at timestamptz, content text)
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := public.api_ticket_owner(p_ticket);
begin
  return query
    select c.id, c.source, c.session_id, c.project, c.created_at, c.content
    from public.chunks c
    where c.user_id = uid and c.created_at >= since and (p_source is null or c.source = p_source)
    order by c.created_at desc
    limit least(greatest(k, 1), 50);
end;
$$;

create or replace function public.api_source_stats(p_ticket uuid)
returns table (source text, sessions bigint, chunks bigint, projects bigint, last_sync timestamptz)
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := public.api_ticket_owner(p_ticket);
begin
  return query
    select c.source, count(distinct c.session_id), count(*), count(distinct c.project), max(c.inserted_at)
    from public.chunks c where c.user_id = uid
    group by c.source;
end;
$$;

-- Key minting: no anonymous users, 5 per day, 10 live.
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
  if coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'sign in with GitHub to create API keys';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('api_keys:' || uid::text, 0));
  if (select count(*) from public.api_keys where user_id = uid and created_at > now() - interval '1 day') >= 5 then
    raise exception 'key limit reached: 5 new keys per day';
  end if;
  if (select count(*) from public.api_keys where user_id = uid and revoked_at is null) >= 10 then
    raise exception 'too many keys: revoke one first';
  end if;
  raw := 'brn_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.api_keys (user_id, name, prefix, key_hash)
  values (uid, left(coalesce(nullif(trim(p_name), ''), 'Agent'), 40), left(raw, 12),
          encode(extensions.digest(raw, 'sha256'), 'hex'));
  return raw;
end;
$$;

-- Internal helpers: not callable from the API.
revoke all on function public.api_guard_ip(text) from public, anon, authenticated;
revoke all on function public.api_resolve_key(text, text) from public, anon, authenticated;
revoke all on function public.api_ticket_owner(uuid) from public, anon, authenticated;

-- Public entry points: gated by key or ticket.
revoke all on function public.api_check_key(text, text) from public;
revoke all on function public.api_start_call(text, text, text) from public;
revoke all on function public.api_match_chunks(uuid, extensions.vector, integer, text) from public;
revoke all on function public.api_recent_chunks(uuid, timestamptz, integer, text) from public;
revoke all on function public.api_source_stats(uuid) from public;
grant execute on function public.api_check_key(text, text) to anon, authenticated;
grant execute on function public.api_start_call(text, text, text) to anon, authenticated;
grant execute on function public.api_match_chunks(uuid, extensions.vector, integer, text) to anon, authenticated;
grant execute on function public.api_recent_chunks(uuid, timestamptz, integer, text) to anon, authenticated;
grant execute on function public.api_source_stats(uuid) to anon, authenticated;

revoke all on function public.create_api_key(text) from public, anon;
grant execute on function public.create_api_key(text) to authenticated;
