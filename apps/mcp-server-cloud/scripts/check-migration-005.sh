#!/usr/bin/env bash
# Proves migration 005 and its undo on a THROWAWAY local Postgres. Never point it at a real database.
#
# Run it with the example under "Test it first" in ../README.md. That starts a private server and runs everything in a
# clean environment, so that no command can reach a database you use elsewhere.
#
# Connection settings come from the standard PG* variables. PGDATABASE is required and must be an empty database; the
# user must be a superuser. Only localhost, 127.0.0.1, ::1 or a unix socket is accepted. The script fills the database
# and leaves it filled, creates the cluster-wide roles anon, authenticated and service_role when missing, and leaves
# its catalog snapshots in a temp folder that it names. Needs psql and the pgcrypto extension. Tested with
# Postgres 16 only. Exit 0 only when every check passed.
#
# The starting state comes from src/db/schema.sql and creators-schema.sql without the parts 005 adds, under Supabase's
# default grants, plus a small stand-in for the surveys table.
set -euo pipefail

DB_DIR="$(cd "$(dirname "$0")/../src/db" && pwd)"
MIGRATION="$DB_DIR/migrations/005_key_version_and_rpc_grants.sql"
UNDO="$DB_DIR/undo/005_key_version_and_rpc_grants.undo.sql"

refuse() { echo "REFUSED: $1" >&2; exit 2; }
fail() { echo "FAIL  $1" >&2; exit 1; }
pass() { echo "ok    $1"; }

# ─── Refuse anything but a local database, before the first connection ───────
case "${PGHOST:-}" in
  *,*) refuse "PGHOST lists several hosts" ;;
  ''|localhost|127.0.0.1|::1|/*) ;;
  *) refuse "PGHOST is not localhost or a unix socket directory" ;;
esac
# libpq connects to PGHOSTADDR instead of PGHOST, and a service file can name any host.
case "${PGHOSTADDR:-}" in ''|127.0.0.1|::1) ;; *) refuse "PGHOSTADDR is not a loopback address" ;; esac
[ -z "${PGSERVICE:-}" ] || refuse "PGSERVICE is set; use PGHOST, PGPORT, PGUSER and PGDATABASE"
case "${PGDATABASE:-}" in
  '') refuse "set PGDATABASE to an empty throwaway database" ;;
  *=*|*://*) refuse "PGDATABASE must be a plain database name" ;;
esac

q() { psql -X -q -At -w -v ON_ERROR_STOP=1 "$@"; }

# A local port can be a tunnel to a real database, so the run also stops when the database already holds a schema besides
# the built-in ones or an object that belongs to a schema or an extension. Other objects, such as standalone large
# objects, are not counted. Postgres gives user-made objects ids from 16384 up, and pg_depend lists what belongs where.
objects="$(q -c "select (select count(*) from pg_namespace where oid >= 16384)
  + (select count(*) from pg_depend where objid >= 16384)")"
[ "$objects" = 0 ] || refuse "this database already holds a schema or other objects; create a new one for this check"
[ "$(q -c "select rolsuper from pg_roles where rolname = current_user")" = t ] || refuse "the user is not a superuser"

WORK="$(mktemp -d)"
echo "catalog snapshots: $WORK"
trap 'status=$?; [ "$status" -eq 0 ] || echo "migration 005 check FAILED (exit $status)" >&2' EXIT

# ─── Helpers ─────────────────────────────────────────────────────────────────
FREE=00000000-0000-4000-8000-000000000001
PRO=00000000-0000-4000-8000-000000000002
CAP="select public.get_effective_cap('$FREE')"
INC="select public.increment_usage('$FREE', '2026-12')"

is() { # is <what> <expected> <sql>
  local got
  got="$(q -c "$3")"
  [ "$got" = "$2" ] || fail "$1: expected '$2', got '$got'"
  pass "$1"
}

calls_used() { q -c "select coalesce(max(calls_used), 0) from public.usage_counters where user_id = '$FREE'"; }

can_call_both() { # can_call_both <role> <when>
  local before after cap
  before="$(calls_used)"
  cap="$(q -c "set role $1" -c "$CAP")" || fail "$2: $1 could not call get_effective_cap"
  [ "$cap" = 1000 ] || fail "$2: get_effective_cap gave $1 '$cap', not 1000"
  q -c "set role $1" -c "$INC" >/dev/null || fail "$2: $1 could not call increment_usage"
  after="$(calls_used)"
  [ "$after" -eq $((before + 1)) ] || fail "$2: the counter went from $before to $after when $1 called increment_usage"
  pass "$2: $1 can call both functions, and the counter goes up"
}

refused() { # refused <role> <function> <sql> <when>
  local out
  if out="$(q -v VERBOSITY=verbose -c "set role $1" -c "$3" 2>&1)"; then fail "$4: $1 can still call $2"; fi
  # 42501 is insufficient_privilege. The function name rules out a refusal on some other object.
  grep -Eq "42501:.*$2" <<<"$out" || fail "$4: $1 calling $2 failed for another reason: $out"
}

refused_both() { # refused_both <role> <when>
  local before
  before="$(calls_used)"
  refused "$1" get_effective_cap "$CAP" "$2"
  refused "$1" increment_usage "$INC" "$2"
  [ "$(calls_used)" = "$before" ] || fail "$2: a refused call by $1 still changed the counter"
  pass "$2: $1 is refused with a permission error on both functions"
}

# Everything 005 could touch in schema public, one line per fact. Grants are listed one by one and sorted, because
# Postgres keeps them in the order they were given. A dropped column leaves an invisible slot, which is not listed.
snapshot() { # snapshot <file>
  q -o "$1" <<'SQL'
select line from (
  select format('column %s.%s %s notnull=%s default=%s', a.attrelid::regclass, a.attname,
    format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(d.adbin, d.adrelid)) as line
  from pg_attribute a join pg_class c on c.oid = a.attrelid
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
  union all
  select format('constraint %s %s %s', conrelid::regclass, conname, pg_get_constraintdef(oid))
  from pg_constraint where connamespace = 'public'::regnamespace
  union all
  select 'index ' || pg_get_indexdef(i.indexrelid)
  from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = 'public'::regnamespace
  union all
  select 'trigger ' || pg_get_triggerdef(t.oid)
  from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where c.relnamespace = 'public'::regnamespace and not t.tgisinternal
  union all
  select format('policy %s %s %s %s %s %s', tablename, policyname, cmd, roles, qual, with_check)
  from pg_policies where schemaname = 'public'
  union all
  select format('relation %s kind=%s owner=%s rls=%s', oid::regclass, relkind, relowner::regrole, relrowsecurity)
  from pg_class where relnamespace = 'public'::regnamespace
  union all
  select format('relation grant %s to %s: %s grantable=%s', c.oid::regclass,
    case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type, x.is_grantable)
  from pg_class c cross join lateral aclexplode(c.relacl) x where c.relnamespace = 'public'::regnamespace
  union all
  select format('function %s owner=%s %s', oid::regprocedure, proowner::regrole, to_json(pg_get_functiondef(oid)))
  from pg_proc where pronamespace = 'public'::regnamespace
  union all
  select format('function grant %s to %s: %s grantable=%s', p.oid::regprocedure,
    case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type, x.is_grantable)
  from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
  where p.pronamespace = 'public'::regnamespace
) facts order by line collate "C";
SQL
  [ -s "$1" ] || fail "the catalog snapshot is empty"
}

same() { # same <file> <file> <what>
  diff "$1" "$2" >&2 || fail "$3"
  pass "$3"
}

# The form the README tells people to paste: one transaction that gives up if it cannot get the lock.
apply_005() { q -c "begin" -c "set local lock_timeout = '5s'" -f "$MIGRATION" -c "commit" || fail "$1"; }
others() { grep -E '^function (grant )?(set_updated_at|increment_creator_clicks)\(' "$1"; }

# ─── The state before 005 ────────────────────────────────────────────────────
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
q <<'SQL'
do $do$
begin
  if to_regrole('anon') is null then create role anon nologin; end if;
  if to_regrole('authenticated') is null then create role authenticated nologin; end if;
  if to_regrole('service_role') is null then create role service_role nologin bypassrls; end if;
end
$do$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
SQL
sed -e '/^  key_version /d' -e '/^revoke execute on function /d' "$DB_DIR/schema.sql" >"$WORK/schema.sql"
q -f "$WORK/schema.sql" -f "$DB_DIR/creators-schema.sql"
q <<SQL
create table public.surveys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(user_id) on delete cascade,
  answered_at timestamptz not null default now()
);
alter table public.surveys enable row level security;
insert into public.users (user_id, tier) values ('$FREE', 'free'), ('$PRO', 'pro');
insert into public.creators (github_id, github_username, email, display_name, ls_affiliate_id, ls_referral_code, slug)
values ('1', 'octo', 'octo@example.com', 'Octo', 'a', 'r', 'octo');
SQL

OURS="p.pronamespace = 'public'::regnamespace
  and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')"
is "before 005: the four functions exist, and anon and authenticated can run all of them" \
  "get_effective_cap(uuid) increment_creator_clicks(text) increment_usage(uuid,text) set_updated_at()" \
  "select string_agg(p.oid::regprocedure::text, ' ' order by p.proname) from pg_proc p where $OURS
   and has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute')"
is "before 005: the three security definer functions have search_path=public" 3 \
  "select count(*) from pg_proc p where $OURS and p.prosecdef and p.proconfig = array['search_path=public']"
is "before 005: users.key_version does not exist" 0 "select count(*) from pg_attribute
  where attrelid = 'public.users'::regclass and attname = 'key_version' and not attisdropped"
can_call_both anon "before 005"
can_call_both authenticated "before 005"
snapshot "$WORK/before"

# ─── 005 ─────────────────────────────────────────────────────────────────────
apply_005 "005 did not apply"
snapshot "$WORK/after"
refused_both anon "after 005"
refused_both authenticated "after 005"
can_call_both service_role "after 005"
is "after 005: key_version is 1 for both existing users" "2 1 1" \
  "select concat_ws(' ', count(*), min(key_version), max(key_version)) from public.users"
others "$WORK/before" >"$WORK/others-before"
others "$WORK/after" >"$WORK/others-after"
same "$WORK/others-before" "$WORK/others-after" "after 005: set_updated_at and increment_creator_clicks are unchanged"
q -c "set role anon" -c "select public.increment_creator_clicks('octo')" >/dev/null
is "after 005: anon can still count a creator click" 1 "select total_clicks from public.creators"

# ─── 005 a second time ───────────────────────────────────────────────────────
q -c "update public.users set key_version = 3 where user_id = '$PRO'"
apply_005 "005 did not apply a second time"
snapshot "$WORK/again"
same "$WORK/after" "$WORK/again" "a second run of 005 changes nothing in the catalog"
is "a second run of 005 keeps a revoked user's key_version" 3 \
  "select key_version from public.users where user_id = '$PRO'"

# ─── Undo, then 005 once more ────────────────────────────────────────────────
q -f "$UNDO"
snapshot "$WORK/undone"
same "$WORK/before" "$WORK/undone" "the undo gives a catalog snapshot byte-identical to the one before 005"
can_call_both anon "after the undo"
can_call_both authenticated "after the undo"

apply_005 "005 did not apply after the undo"
snapshot "$WORK/reapplied"
same "$WORK/after" "$WORK/reapplied" "005 applies again after the undo, with the same result"
refused_both anon "after 005 again"
refused_both authenticated "after 005 again"
can_call_both service_role "after 005 again"

echo "migration 005 check: all checks passed on $(q -c "select 'Postgres ' || current_setting('server_version')")"
