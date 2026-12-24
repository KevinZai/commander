-- Migration 005 — revocable license keys, and server-only functions (CC-2199).
--
-- *** NOT APPLIED. Merging or deploying does not run this file. ***
-- Apply it by hand in the Supabase SQL Editor. Safe to re-run, and it does not depend on 003 or 004.
-- The server works without it, but then no key can be revoked and the functions below stay callable by anyone.
-- Undo: alter table public.users drop column if exists key_version;
--       Revoked keys then work again, and keys issued with a `kv` above 1 stop working. Function access stays closed.
--
-- 1. users.key_version: raise it to refuse every key issued before (src/middleware/auth.ts).
-- 2. get_effective_cap and increment_usage run as their owner and take any user id. Postgres lets everyone run a new
--    function and Supabase grants anon and authenticated too, so anyone with the public key could read a user's cap or
--    use up a user's monthly calls. Only the server's service role needs them.

alter table public.users add column if not exists key_version integer not null default 1;
alter table public.users drop constraint if exists users_key_version_check;
alter table public.users add constraint users_key_version_check check (key_version >= 1);

-- By name, because the user id is uuid in schema.sql and text in supabase/migrations/20260417000000_beta_v4.sql.
do $do$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in ('get_effective_cap', 'increment_usage')
  loop
    execute format('alter function %s set search_path = public', fn);
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end
$do$;
