# CC Commander MCP Server (Cloud)

Hosted MCP server for CC Commander v4.0 Beta. Serves MCP tools with auth, rate limiting, and feedback gate.

## Endpoints

- `GET /health` — Health check (no auth)
- `GET /v1` — MCP server capabilities
- `POST|GET /mcp` — MCP Streamable HTTP transport, the endpoint MCP clients should use (requires a Bearer token; a `401` carries an RFC 9728 `resource_metadata` challenge)
- `GET /.well-known/oauth-protected-resource` (and `/mcp` suffix) — RFC 9728 protected-resource metadata (no auth). It lists `authorization_servers` only when `OAUTH_ISSUER_URL` is set
- `GET /v1/sse` — legacy SSE transport (requires Bearer token)
- `POST /v1/call` — Tool call (requires Bearer token)
- `POST /v1/events` — opt-in plugin/CLI telemetry (no auth; see below)
- `GET /metrics` — Prometheus counters (Bearer `METRICS_AUTH_TOKEN` when set)

Request bodies are capped before they are read or parsed: 64 KB on `/v1/events`, 1 MB on `/v1/call`, `/mcp` and `/webhooks/stripe`. A larger body gets `413` with `{"error": "Payload exceeds <n> byte limit"}`.

### Telemetry (`POST /v1/events`)

The plugin and CLI post here only when the user opts in (`CCC_TELEMETRY=1` or `"telemetry": true`). The server validates each batch (event-name allowlist, max 50 events, 50 KB, 100 batches/hour per anon device ID), scrubs sensitive property keys, then acknowledges and **discards** the events. There is no telemetry table and nothing is forwarded to a third party; the server has no analytics SDK. Only two process-lifetime counters survive, `commander_telemetry_batches_total` and `commander_telemetry_events_discarded_total` on `/metrics`, plus one log line per batch with those counts (no device ID, no properties). The rate limiter holds the anon device ID in memory for up to one hour.

## Tools

| Tool | Description |
|------|-------------|
| `commander_list_skills` | Browse the Commander skill catalog with pagination and filters. |
| `commander_get_skill` | Fetch full `SKILL.md` content for one skill. |
| `commander_search` | Search Commander skills by natural language query. |
| `commander_suggest_for` | Suggest the best skills for a task description. |
| `commander_invoke_skill` | Return skill instructions with caller-provided context. |
| `commander_list_agents` | List available Commander agents. |
| `commander_get_agent` | Fetch one agent definition. |
| `commander_invoke_agent` | Return agent instructions with a task context. |
| `commander_status` | Report server health, license tier, and usage. |
| `commander_update` | Check for Commander updates. |
| `commander_init` | Generate a project `CLAUDE.md` template. |
| `commander_notes_pin` | Pin a note to Commander's session knowledge store. |
| `commander_tasks_push` | Draft a task to create by hand. Saves nothing; Linear is not connected. |
| `commander_plan_integrate` | Import an existing plan into session context. |
| `commander_install_skill` | Generate an idempotent shell command to install a skill into Claude, Codex, or Cursor. |
| `commander_compatibility_check` | Check a skill's tools, hooks, and MCP requirements against a target environment. |
| `commander_session_diagnose` | Say how to run `/ccc-doctor` on your own machine. The hosted server cannot see your setup and runs no checks; from a repo checkout it runs them. |
| `commander_compose_plan` | Generate a structured `/ccc-plan`-style implementation plan from a feature description. |

## New Tool Examples

Install a skill into Codex CLI:

```json
{
  "tool": "commander_install_skill",
  "args": {
    "skill_name": "ccc-plan",
    "target_env": "codex-cli",
    "dry_run": true
  }
}
```

Check compatibility for a skill:

```json
{
  "tool": "commander_compatibility_check",
  "args": {
    "skill_name": "guard",
    "target_env": "codex-cli"
  }
}
```

Run selected diagnostics (only when the server runs from a repo checkout; the hosted server answers with the local command):

```json
{
  "tool": "commander_session_diagnose",
  "args": {
    "categories": ["hook-chain", "critical-files"]
  }
}
```

Compose a plan:

```json
{
  "tool": "commander_compose_plan",
  "args": {
    "feature_description": "Build a billing dashboard with Stripe subscription status and regression tests.",
    "project_context": {
      "stack": "Next.js, Postgres, Stripe",
      "repo_root": "/workspace/app",
      "recent_commits": ["feat: add account settings"]
    }
  }
}
```

## Auth

All `/v1` routes require: `Authorization: Bearer <license-key>`

There is no public sign-up page, and no code in this repo issues keys. A key is
an HS256 JWT signed with `JWT_SECRET`; `sub` is the `user_id` in `public.users`.

**Revoke a user's keys:** raise `key_version` on the row. Every key issued before
that is refused. A new key must carry the new number in its `kv` claim; a key
without the claim counts as version 1. The column comes from migration
`005_key_version_and_rpc_grants.sql`, which must be applied by hand. Until then
no key can be revoked.

### How to run it (migration 005)

Nothing applies this migration for you: not a merge, not a deploy. Run it once, by hand, in the Supabase SQL Editor.
The server needs no restart or new deploy.

**1. Check before.** This query only reads. Save its result:

```sql
select p.oid::regprocedure as function,
       p.prosecdef as security_definer,
       p.proconfig as settings,
       p.proacl as raw_acl,
       exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
               where x.grantee = 0 and x.privilege_type = 'EXECUTE') as public_can_run,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
       has_function_privilege('service_role', p.oid, 'execute') as service_role,
       exists (select 1 from pg_attribute
               where attrelid = 'public.users'::regclass
                 and attname = 'key_version' and not attisdropped) as has_key_version
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('get_effective_cap', 'increment_usage', 'increment_creator_clicks', 'set_updated_at')
order by p.proname, 1;
```

How to read `raw_acl`: each entry is `role=X/owner`, where `X` means "may run". An entry with no role before the `=`
is PUBLIC, which is everyone. A null `raw_acl` is the Postgres default: the owner and PUBLIC may run it. The `anon`,
`authenticated` and `service_role` columns are true for a direct grant and also for access through PUBLIC, so only
`raw_acl` shows which one it is.

Expected before, exactly four rows:

| Function | `security_definer` | `settings` | `raw_acl` | `public_can_run`, `anon`, `authenticated`, `service_role` | `has_key_version` |
|---|---|---|---|---|---|
| `get_effective_cap(uuid)` | true | `{search_path=public}` | all five | all true | false |
| `increment_creator_clicks(text)` | true | `{search_path=public}` | all five | all true | false |
| `increment_usage(uuid,text)` | true | `{search_path=public}` | all five | all true | false |
| `set_updated_at()` | false | null | all five | all true | false |

"All five" means these entries, in any order:
`{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}`

**Stop if anything differs,** a null `raw_acl` included, and do not run the migration. The undo always grants to PUBLIC,
`anon` and `authenticated` and drops the column, so from any other starting point it would restore something else.

**2. Paste and run,** with the whole of `src/db/migrations/005_key_version_and_rpc_grants.sql` in the middle:

```sql
begin;
set local lock_timeout = '5s';
-- paste the whole file here
commit;
```

If it stops with a lock timeout, nothing has changed. Run `rollback;`, then try again later.

**3. Check after.** Run the query from step 1 again. Expected, exactly four rows:

| Function | `raw_acl` | `public_can_run`, `anon`, `authenticated` | `service_role` | `has_key_version` |
|---|---|---|---|---|
| `get_effective_cap(uuid)` | `{postgres=X/postgres,service_role=X/postgres}` | all false | true | true |
| `increment_creator_clicks(text)` | same as before | all true | true | true |
| `increment_usage(uuid,text)` | `{postgres=X/postgres,service_role=X/postgres}` | all false | true | true |
| `set_updated_at()` | same as before | all true | true | true |

`security_definer` and `settings` are the same as before on all four rows.

Then make one tool call with a valid license key and see that the usage count in `commander_status` still goes up.

**How long it locks `users`:** not known for the hosted database, because it was not measured there. On a local
Postgres 16, the whole migration took about 0.1 seconds with one million rows. While the lock is held, nothing else can
read or write `users`. The new column does not rewrite the table, but its check reads every row, so more rows or a
slower machine take longer.

`lock_timeout` limits only the wait to get a lock, to 5 seconds for each one. It does not limit how long the migration
then holds the lock. During that wait, new queries on `users`, sign-ins included, queue behind it.

**Undo:** paste `src/db/undo/005_key_version_and_rpc_grants.undo.sql`. It opens the two functions to everyone again and
makes revoked keys work again. Its two parts, grants and column, can also be run separately; read the top of the file
first.

**Test it first** on a private throwaway Postgres. Run this from `apps/mcp-server-cloud`, not as root, with the Postgres
programs `initdb`, `pg_ctl`, `createdb` and `psql` on your `PATH`. It was tested with Postgres 16 only:

```bash
dir="$(mktemp -d /tmp/ccc005.XXXXXX)" &&
env -i PATH="$PATH" HOME="$dir" LC_ALL=C \
  PGHOST="$dir" PGPORT=5432 PGUSER=postgres PGDATABASE=ccc_check_005 \
  PGPASSFILE="$dir/no-password-file" \
  bash -c '
    set -eu
    initdb -D "$HOME/data" -U postgres -A trust >"$HOME/initdb.log"
    pg_ctl -D "$HOME/data" -l "$HOME/server.log" -o "-p 5432 -k $HOME -c listen_addresses=" -w start
    trap "pg_ctl -D \"$HOME/data\" -m fast -w stop; echo \"left behind: $HOME\"" EXIT
    createdb -h "$HOME" -p 5432 -U postgres ccc_check_005
    bash scripts/check-migration-005.sh
  '
```

`env -i` starts everything with an empty environment and passes on only the values listed, so no `PG*` setting or service
file of yours is used. `PGPASSFILE` names a file that does not exist, so your `~/.pgpass` is not read. The new server
listens only on a unix socket in its own folder, not on the network, and stops at the end. The folder stays in `/tmp`;
there is no database to drop.

## Rate Limits

- Burst: 60 requests/minute
- Monthly: 1,000 calls (free tier), 2,000 if 2+ surveys answered, 500 if 3+ skips
- Survey gate: off. It refuses every 20th call until a survey is answered, and works only with both
  `SURVEY_GATE_ENABLED=1` and `SURVEY_URL`. There is no survey page yet, and nothing here records an answer.

## Local Dev

```bash
cp .env.example .env.local
# Fill in real values from 1Password vault
npm install
npm run dev
```

## Testing

```bash
npm test
npm run test:e2e
bash scripts/test-against-prod.sh --target=https://commander-mcp.fly.dev
```

- `npm test` runs the unit and integration suite.
- `npm run test:e2e` starts a local HTTP server, waits for `/health`, and runs the 18-tool smoke battery from `tests/fixtures/sample-inputs.json`. Tool calls are skipped unless `MCP_E2E_AUTH_TOKEN` or `COMMANDER_TOKEN` plus the required auth backend env vars are present.
- `bash scripts/test-against-prod.sh --target=https://commander-mcp.fly.dev --auth-token=$TOKEN` runs the same 18-tool battery against an explicit target. Use `--skip-auth-required` for unauthenticated health and discovery probing only.

## Deploy

Production deploys run on Fly.io app `commander-mcp` in `iad` from `.github/workflows/deploy-mcp.yml`.

Prereqs:

- Fly CLI: `brew install flyctl`
- Access to the `commander-mcp` Fly app
- `FLY_API_TOKEN` configured as a GitHub Actions secret
- Runtime secrets set with `fly secrets set`

First-time app setup:

```bash
fly auth login
fly launch --no-deploy --name commander-mcp --region iad
```

Set or update runtime secrets:

```bash
fly secrets set \
  SUPABASE_URL="$(op read op://<vault>/cc-commander-supabase/url)" \
  SUPABASE_SERVICE_ROLE_KEY="$(op read op://<vault>/cc-commander-supabase/service-role-key)" \
  UPSTASH_REDIS_REST_URL="$(op read op://<vault>/cc-commander-upstash/url)" \
  UPSTASH_REDIS_REST_TOKEN="$(op read op://<vault>/cc-commander-upstash/token)" \
  JWT_SECRET="$(op read op://<vault>/cc-commander-jwt/secret)" \
  --app commander-mcp
```

Check deployed secret names without printing values:

```bash
fly secrets list --app commander-mcp
```

Deploy:

```bash
fly deploy --app commander-mcp --vm-size shared-cpu-1x
```

Smoke test locally or against production:

```bash
SMOKE_TARGET=http://localhost:8080 \
SMOKE_AUTH_TOKEN="$COMMANDER_TOKEN" \
  bash apps/mcp-server-cloud/scripts/smoke-test.sh

SMOKE_TARGET=https://commander-mcp.fly.dev \
SMOKE_AUTH_TOKEN="$COMMANDER_TOKEN" \
  bash apps/mcp-server-cloud/scripts/smoke-test.sh
```

Rollback:

```bash
fly releases --app commander-mcp
fly releases rollback <version> --app commander-mcp
```

## 1Password Vault Items (Kevin: populate these in Alfred vault — CC-311)

| OP Path | What It Is |
|---------|-----------|
| `op://<vault>/cc-commander-supabase/url` | Supabase project URL |
| `op://<vault>/cc-commander-supabase/service-role-key` | Supabase service role key |
| `op://<vault>/cc-commander-upstash/url` | Upstash Redis REST URL |
| `op://<vault>/cc-commander-upstash/token` | Upstash Redis REST token |
| `op://<vault>/cc-commander-jwt/secret` | JWT signing secret (min 32 chars) |
| `op://<vault>/cc-commander-fly/api-token` | Fly.io deploy token |
