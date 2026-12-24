-- Migration 004 — OAuth identity links for /mcp (CC-2205).
--
-- *** NOT APPLIED. Merging or deploying does not run this file. ***
-- Apply it by hand in the Supabase SQL Editor before setting OAUTH_ISSUER_URL. Until then /mcp refuses every OAuth
-- token; license keys are not affected. Safe to re-run.
-- Undo: drop table if exists public.oauth_identities;   (removes every link)
--
-- An OAuth token reaches an account only through a row here, keyed by the token's issuer and subject. No code writes
-- these rows yet: an operator adds one after confirming that the person owns both the identity and the account.

create table if not exists public.oauth_identities (
  issuer      text not null,
  subject     text not null,
  created_at  timestamptz not null default now(),
  primary key (issuer, subject)
);

-- user_id takes the type of users.user_id: uuid in schema.sql, text in supabase/migrations/20260417000000_beta_v4.sql.
do $do$
begin
  execute format(
    'alter table public.oauth_identities add column if not exists user_id %s not null references public.users(user_id) on delete cascade',
    (select format_type(atttypid, atttypmod) from pg_attribute
      where attrelid = 'public.users'::regclass and attname = 'user_id' and not attisdropped)
  );
end
$do$;

create index if not exists oauth_identities_user_idx on public.oauth_identities (user_id);

alter table public.oauth_identities enable row level security;
revoke all on table public.oauth_identities from public, anon, authenticated;
grant select, insert, update, delete on table public.oauth_identities to service_role;
