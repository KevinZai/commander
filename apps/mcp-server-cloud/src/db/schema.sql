-- CC Commander hosted MCP — Supabase schema
--
-- Apply via Supabase SQL Editor (or `supabase db push` if using the CLI).
-- Service-role client (src/db/client.ts) bypasses RLS, so RLS is enabled but
-- only the included policies allow access. Never use anon key against this DB.
--
-- Tables: users, usage_counters
-- RPCs:   get_effective_cap(p_user_id), increment_usage(p_user_id, p_month)
-- Tier rules (free):
--   baseline             = 1000 calls/mo
--   surveys_answered >=2 → +1000  (2000 cap)
--   survey_skip_streak >=3 → -500 (500 cap)
-- Tiers 'pro' and 'founders': 100000 calls/mo flat.
--
-- This file is the FRESH-INSTALL end-state. Existing databases upgrade via
-- migrations/002_paywall_tiers.sql (tier domain + stripe columns + founders
-- cap parity). Migrations 003 and 004 are not applied and not included here.
-- The armed 100-call/mo free cap is app-side (lib/paywall.ts),
-- gated by env CCC_PAYWALL_ARMED — no schema dependency.

create extension if not exists "pgcrypto";

-- ─── users ──────────────────────────────────────────────────────────────────
create table if not exists public.users (
  user_id                 uuid primary key default gen_random_uuid(),
  email                   text unique,
  created_at              timestamptz not null default now(),
  tier                    text not null default 'free' check (tier in ('free','pro','founders')),
  license_key             text unique,
  -- Raise to revoke every key issued so far (migration 005).
  key_version             integer not null default 1 check (key_version >= 1),
  survey_skip_streak      integer not null default 0 check (survey_skip_streak >= 0),
  surveys_answered        integer not null default 0 check (surveys_answered >= 0),
  last_seen_at            timestamptz,
  -- Dark paywall plumbing (migration 002) — set by POST /webhooks/stripe.
  stripe_customer_id      text unique,
  stripe_subscription_id  text
);

create index if not exists users_license_key_idx on public.users (license_key) where license_key is not null;
create index if not exists users_tier_idx on public.users (tier);
create index if not exists users_stripe_customer_idx on public.users (stripe_customer_id) where stripe_customer_id is not null;

-- ─── usage_counters ─────────────────────────────────────────────────────────
create table if not exists public.usage_counters (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users(user_id) on delete cascade,
  month         text not null check (month ~ '^\d{4}-\d{2}$'),
  calls_used    integer not null default 0 check (calls_used >= 0),
  last_call_at  timestamptz,
  unique (user_id, month)
);

create index if not exists usage_counters_user_month_idx on public.usage_counters (user_id, month);

-- ─── RPC: get_effective_cap ─────────────────────────────────────────────────
create or replace function public.get_effective_cap(p_user_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  u public.users%rowtype;
  cap integer;
begin
  select * into u from public.users where user_id = p_user_id;

  if not found then
    return 1000;
  end if;

  if u.tier in ('pro', 'founders') then
    return 100000;
  end if;

  cap := 1000;
  if u.surveys_answered >= 2 then
    cap := cap + 1000;
  end if;
  if u.survey_skip_streak >= 3 then
    cap := greatest(cap - 500, 0);
  end if;

  return cap;
end;
$$;

-- ─── RPC: increment_usage ───────────────────────────────────────────────────
create or replace function public.increment_usage(p_user_id uuid, p_month text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.usage_counters (user_id, month, calls_used, last_call_at)
  values (p_user_id, p_month, 1, now())
  on conflict (user_id, month)
  do update set
    calls_used   = public.usage_counters.calls_used + 1,
    last_call_at = now();
end;
$$;

-- ─── RLS ────────────────────────────────────────────────────────────────────
-- Service-role bypasses RLS; we still enable it as defense-in-depth.
alter table public.users          enable row level security;
alter table public.usage_counters enable row level security;

-- No policies for anon/authenticated — only service-role can read/write.
-- (Add user-scoped SELECT policies later if/when an OAuth user-facing UI ships.)

-- ─── grants ─────────────────────────────────────────────────────────────────
-- Postgres lets everyone run a new function, and Supabase grants anon and
-- authenticated too. These run as their owner, so only the server may call them.
revoke execute on function public.get_effective_cap(uuid)     from public, anon, authenticated;
revoke execute on function public.increment_usage(uuid, text) from public, anon, authenticated;
grant execute on function public.get_effective_cap(uuid)        to service_role;
grant execute on function public.increment_usage(uuid, text)    to service_role;
