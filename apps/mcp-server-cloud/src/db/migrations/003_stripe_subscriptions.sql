-- Migration 003 — Stripe subscription state (CC-2200).
--
-- *** NOT APPLIED. Merging or deploying does not run this file. ***
-- Apply it by hand in the Supabase SQL Editor, after 002 and before setting CCC_STRIPE_WEBHOOK_SECRET. Until then the
-- webhook answers 500 to subscription events and writes nothing. Safe to re-run.
-- Undo: drop table if exists public.stripe_subscriptions;   (loses the state; users.tier is not touched)
--
-- One row per Stripe subscription. src/routes/stripe-webhook.ts keeps the newest state of each and derives the user's
-- tier from all of them, so a replayed or late event cannot revive or cancel a plan.

create table if not exists public.stripe_subscriptions (
  subscription_id  text primary key,
  state            text not null check (state in ('inactive', 'active', 'ended')),
  ever_active      boolean not null default false,
  event_created    bigint not null default 0,
  updated_at       timestamptz not null default now()
);

-- user_id takes the type of users.user_id: uuid in schema.sql, text in supabase/migrations/20260417000000_beta_v4.sql.
do $do$
begin
  execute format(
    'alter table public.stripe_subscriptions add column if not exists user_id %s not null references public.users(user_id) on delete cascade',
    (select format_type(atttypid, atttypmod) from pg_attribute
      where attrelid = 'public.users'::regclass and attname = 'user_id' and not attisdropped)
  );
end
$do$;

create index if not exists stripe_subscriptions_user_idx on public.stripe_subscriptions (user_id);

alter table public.stripe_subscriptions enable row level security;
revoke all on table public.stripe_subscriptions from public, anon, authenticated;
grant select, insert, update on table public.stripe_subscriptions to service_role;
