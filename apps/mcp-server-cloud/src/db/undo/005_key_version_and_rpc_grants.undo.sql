-- Undo of migration 005 (../migrations/005_key_version_and_rpc_grants.sql).
--
-- *** WARNING: this makes the database less safe. ***
--   * It REOPENS get_effective_cap and increment_usage: anyone with the project's public key can again read any user's
--     cap and use up any user's monthly calls.
--   * It makes REVOKED LICENSE KEYS WORK AGAIN. The stored key_version numbers are lost, and running 005 again starts
--     every user at 1. Keys issued with a `kv` above 1 stop working.
--
-- You rarely need both parts. Each one also works alone:
--   * Grants only (keeps revoked keys revoked): run just PART 1.
--   * Column only (keeps the two functions closed): run just PART 2.
--
-- Nothing runs this file by itself. It is kept out of migrations/ so that it is never applied as the next migration.
-- Apply it by hand in the Supabase SQL Editor. Safe to re-run. It restores the state of a database where everyone could
-- run both functions before 005. service_role keeps its access, and search_path stays pinned to public.
-- Tested by scripts/check-migration-005.sh.

begin;
set local lock_timeout = '5s';

-- PART 1: grants. Reopens the two functions.
do $do$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in ('get_effective_cap', 'increment_usage')
  loop
    execute format('grant execute on function %s to public, anon, authenticated', fn);
  end loop;
end
$do$;

-- PART 2: column and its check. Makes revoked keys work again.
alter table public.users drop constraint if exists users_key_version_check;
alter table public.users drop column if exists key_version;

commit;
