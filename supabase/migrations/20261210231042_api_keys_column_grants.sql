-- Owners never read key_hash and can only rename or revoke their keys.
revoke all on public.api_keys from anon, authenticated;
grant select (id, user_id, name, prefix, created_at, last_used_at, revoked_at) on public.api_keys to authenticated;
grant update (revoked_at, name) on public.api_keys to authenticated;
grant delete on public.api_keys to authenticated;
