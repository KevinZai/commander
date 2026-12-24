/* eslint-disable test-quality/no-unscoped-service-test --
 * This test scans SQL files on disk. It mocks no service client and has no tenant concept.
 */
'use strict';

// CC-2203: public.creators holds email, ls_affiliate_id and commission totals. RLS filters rows, not columns, so
// any policy or grant for anon/authenticated on this table can expose them. Only the service role needs it.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SQL_DIRS = ['supabase', 'apps/mcp-server-cloud/src/db'];
const TABLE = String.raw`(?:"?public"?\s*\.\s*)?"?creators"?(?![\w"])`;
const OPENERS = [
  new RegExp(String.raw`\b(?:create|alter)\s+policy\s*(?:"[^"]+"|\w+)\s*on\s*${TABLE}`, 'i'),
  new RegExp(String.raw`\bgrant\b[^;]*\bon\s+(?:table\s+)?${TABLE}[^;]*\bto\b[^;]*\b(?:anon|authenticated|public)\b`, 'i'),
  /\bgrant\b[^;]*\bon\s+all\s+tables\s+in\s+schema\s+"?public"?[^;]*\bto\b[^;]*\b(?:anon|authenticated|public)\b/i,
  new RegExp(String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${TABLE}[^;]*\bdisable\s+row\s+level\s+security`, 'i'),
];

const code = (sql) => sql.replace(/--.*|\/\*[\s\S]*?\*\//g, ' ');
const opens = (sql) => OPENERS.some((pattern) => pattern.test(code(sql)));

function sqlFiles(dir) {
  return fs.readdirSync(dir, { recursive: true })
    .filter((file) => String(file).endsWith('.sql'))
    .map((file) => path.join(dir, String(file)));
}

test('no SQL in the repo opens public.creators to anon or authenticated', () => {
  const files = SQL_DIRS.flatMap((dir) => sqlFiles(path.join(ROOT, dir)));
  assert.ok(files.some((file) => file.endsWith('creators-schema.sql')), 'the creators schema was scanned');
  assert.deepEqual(files.filter((file) => opens(fs.readFileSync(file, 'utf8'))), []);
});

test('the creators schema closes a database that ran the earlier version', () => {
  const sql = code(fs.readFileSync(path.join(ROOT, 'apps/mcp-server-cloud/src/db/creators-schema.sql'), 'utf8'));
  assert.match(sql, /drop policy if exists creators_public_read on public\.creators;/);
  assert.match(sql, /revoke all on table public\.creators from public, anon, authenticated;/);
  assert.match(sql, /alter table public\.creators\s+enable row level security;/);
});

test('the scan catches statements that open the table and leaves others alone', () => {
  for (const sql of [
    'create policy creators_public_read on public.creators for select using (true);',
    'CREATE POLICY "p" ON "public"."creators" FOR SELECT USING (true);',
    'grant select on public.creators to anon;',
    'grant select (slug, email) on table creators to authenticated;',
    'grant select on all tables in schema public to anon;',
    'alter table public.creators disable row level security;',
  ]) assert.equal(opens(sql), true, sql);
  for (const sql of [
    '-- create policy p on public.creators for select using (true);',
    'create policy p on public.creators_public for select using (true);',
    'grant select on public.creators to service_role;',
    'grant execute on function public.increment_creator_clicks(text) to anon;',
  ]) assert.equal(opens(sql), false, sql);
});
