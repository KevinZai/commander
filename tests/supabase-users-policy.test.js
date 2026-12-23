'use strict';

// CC-2204: an UPDATE (or ALL) policy on public.users lets a signed-in user write their own tier and license_key.
// The hosted server writes users with the service role, which bypasses RLS, so no such policy is ever needed.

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

/** Names of policies on public.users that apply to UPDATE. A policy with no FOR clause applies to ALL. */
function userWritePolicies(sql) {
  const code = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--.*$/gm, ' ');
  const policy = /create\s+policy\s+("[^"]+"|\w+)\s+on\s+(?:"?public"?\s*\.\s*)?(?:"users"|users\b)([^;]*)/gi;
  return [...code.matchAll(policy)]
    .filter(([, , rest]) => /^(update|all)$/i.test((rest.match(/\bfor\s+(select|insert|update|delete|all)\b/i) || [])[1] || 'all'))
    .map(([, name]) => name.replace(/"/g, ''));
}

test('no SQL in the repo lets users update their own row in public.users', () => {
  const files = SQL_DIRS.flatMap((dir) => sqlFiles(path.join(ROOT, dir)));
  assert.ok(files.some((file) => file.endsWith('20260417000000_beta_v4.sql')), 'the base migration was scanned');
  const found = files.flatMap((file) =>
    userWritePolicies(fs.readFileSync(file, 'utf8')).map((name) => `${path.relative(ROOT, file)}: ${name}`));
  assert.deepEqual(found, []);
});

test('the scan catches the ways the policy has been written, and leaves safe policies alone', () => {
  const own = 'USING (auth.uid() = user_id)';
  for (const sql of [
    `CREATE POLICY "p" ON users\n  FOR UPDATE ${own};`,
    `create policy p on public.users for all to authenticated ${own};`,
    `CREATE POLICY p ON "public"."users" ${own};`,
    `EXECUTE format('CREATE POLICY "p" ON users FOR UPDATE USING (%s)', v_users);`,
  ]) assert.deepEqual(userWritePolicies(sql), ['p'], sql);
  for (const sql of [
    `CREATE POLICY p ON users FOR SELECT ${own};`,
    `CREATE POLICY p ON users FOR INSERT WITH CHECK (auth.role() = 'service_role');`,
    `CREATE POLICY p ON users_archive FOR UPDATE ${own};`,
    `-- CREATE POLICY p ON users FOR UPDATE ${own};`,
  ]) assert.deepEqual(userWritePolicies(sql), [], sql);
});
