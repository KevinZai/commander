'use strict';

// CC-2204: an UPDATE (or ALL) policy on public.users lets a signed-in user write their own tier and license_key.
// The hosted server writes users with the service role, which bypasses RLS, so no such policy is ever needed. The
// scan is strict on purpose: it also flags harmless ones (service-role only, restrictive, dropped again later).
// It does not cover views, SECURITY DEFINER functions, or a table name joined into dynamic SQL with ||.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SQL_DIRS = ['supabase', 'apps/mcp-server-cloud/src/db'];

function sqlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sqlFiles(full);
    return entry.name.endsWith('.sql') ? [full] : [];
  });
}

const NAME = String.raw`(?:"(?:[^"]|"")+"|%(?:\d+\$)?[Is]|\w+)`;
const USERS = String.raw`(?:(?:"?public"?|%(?:\d+\$)?[Is])\s*\.\s*)?(?:"users"|users\b|%(?:\d+\$)?[Is])`;
const POLICY = new RegExp(String.raw`\b(create|alter)\s+policy\s*(${NAME})\s*on\s*${USERS}([^;]*)`, 'gi');
const RLS_OFF = new RegExp(
  String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${USERS}[^;]*\bdisable\s+row\s+level\s+security`, 'i');
const SERVICE_ONLY = /^\s*for\s+insert\s+with\s+check\s*\(\s*auth\.role\(\)\s*=\s*'service_role'\s*\)\s*'?\)?\s*$/i;

/** Drops comments, but keeps a `--` that is inside a quoted name or string. */
function stripComments(sql) {
  return sql.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|--.*|\/\*[\s\S]*?\*\//g, (token) => (/^(--|\/\*)/.test(token) ? ' ' : token));
}

/** Statements that could let a signed-in user write public.users. A policy with no FOR clause applies to ALL. */
function userWriteRules(sql) {
  const code = stripComments(sql);
  const found = [...code.matchAll(POLICY)]
    .filter(([, verb, , rest]) => {
      if (/alter/i.test(verb)) return true;
      const cmd = ((rest.match(/\bfor\s+(select|insert|update|delete|all)\b/i) || [])[1] || 'all').toLowerCase();
      if (cmd === 'insert') return !SERVICE_ONLY.test(rest.replace(/''/g, "'"));
      return cmd === 'update' || cmd === 'all';
    })
    .map(([, , name]) => name);
  return RLS_OFF.test(code) ? [...found, 'row level security disabled'] : found;
}

test('no SQL in the repo adds a policy that lets users write public.users', () => {
  const files = SQL_DIRS.flatMap((dir) => sqlFiles(path.join(ROOT, dir)));
  assert.ok(files.some((file) => file.endsWith('20260417000000_beta_v4.sql')), 'the base migration was scanned');
  const found = files.flatMap((file) =>
    userWriteRules(fs.readFileSync(file, 'utf8')).map((name) => `${path.relative(ROOT, file)}: ${name}`));
  assert.deepEqual(found, []);
});

test('the scan catches policies that let users write users', () => {
  const own = 'USING (auth.uid() = user_id)';
  for (const sql of [
    `CREATE POLICY "p" ON users\n  FOR UPDATE ${own};`,
    `create policy p on public.users for all to authenticated ${own};`,
    `CREATE POLICY p ON "public"."users" ${own};`,
    `create policy"p"on"users"for update ${own};`,
    `CREATE POLICY "users -- update own" ON users FOR UPDATE ${own};`,
    `CREATE POLICY "a""b" ON users FOR UPDATE ${own};`,
    `-- don't\nCREATE POLICY p ON users FOR UPDATE ${own};`,
    `EXECUTE format('CREATE POLICY "p" ON users FOR UPDATE USING (%s)', v_users);`,
    `EXECUTE format('CREATE POLICY %I ON users FOR UPDATE USING (%s)', n, v_users);`,
    `EXECUTE format('CREATE POLICY %1$I ON %2$I.%3$I FOR UPDATE USING (%4$s)', n, s, t, v);`,
    `CREATE POLICY p ON users FOR INSERT WITH CHECK (auth.uid() = user_id);`,
    `CREATE POLICY p ON users FOR INSERT WITH CHECK (auth.role() = 'service_role' OR true);`,
    `ALTER POLICY users_insert_service ON users WITH CHECK (true);`,
    `ALTER TABLE public.users DISABLE ROW LEVEL SECURITY;`,
  ]) assert.equal(userWriteRules(sql).length, 1, sql);
});

test('the scan leaves safe statements alone', () => {
  const own = 'USING (auth.uid() = user_id)';
  for (const sql of [
    `CREATE POLICY p ON users FOR SELECT ${own};`,
    `CREATE POLICY p ON users FOR INSERT WITH CHECK (auth.role() = 'service_role');`,
    `EXECUTE 'CREATE POLICY p ON users FOR INSERT WITH CHECK (auth.role() = ''service_role'')';`,
    `CREATE POLICY p ON users_archive FOR UPDATE ${own};`,
    `ALTER TABLE users ENABLE ROW LEVEL SECURITY;`,
    `-- CREATE POLICY p ON users FOR UPDATE ${own};`,
    `/* CREATE POLICY p ON users FOR UPDATE ${own}; */`,
  ]) assert.deepEqual(userWriteRules(sql), [], sql);
});
