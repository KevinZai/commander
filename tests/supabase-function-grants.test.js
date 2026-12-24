/* eslint-disable test-quality/no-unscoped-service-test --
   This test reads SQL files; it creates no service client and returns no tenant data. */
'use strict';

// CC-2199: a SECURITY DEFINER function runs as its owner, and Postgres lets everyone run a new function. Each file that
// creates one must therefore also revoke that, and pin search_path. The test reads the repo's SQL, not a database.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SQL_DIRS = ['supabase', 'apps/mcp-server-cloud/src/db'];
// Counts a visit to a creator's public link; visitors call it on purpose.
const PUBLIC_BY_DESIGN = ['increment_creator_clicks'];

function sqlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sqlFiles(full);
    return entry.name.endsWith('.sql') ? [full] : [];
  });
}

function problems(sql) {
  const code = sql.replace(/--.*|\/\*[\s\S]*?\*\//g, ' ');
  const found = [];
  for (const [statement, name] of code.matchAll(
    /create\s+(?:or\s+replace\s+)?function\s+(?:public\s*\.\s*)?"?(\w+)"?\s*\([\s\S]*?(\$\w*\$)[\s\S]*?\2[^;]*;/gi)) {
    if (!/\bsecurity\s+definer\b/i.test(statement)) continue;
    if (!/\bset\s+search_path\b/i.test(statement)) found.push(`${name}: no search_path`);
    if (PUBLIC_BY_DESIGN.includes(name.toLowerCase())) continue;
    const revoke = new RegExp(
      String.raw`\brevoke\s+(?:execute|all)\s+on\s+function\s+(?:public\s*\.\s*)?"?${name}"?\s*\([^)]*\)\s*from\s+([^;]+);`, 'i');
    const roles = ((code.match(revoke) || [])[1] || '').toLowerCase().split(/[\s,]+/);
    if (!['public', 'anon', 'authenticated'].every((role) => roles.includes(role))) found.push(`${name}: callable by everyone`);
  }
  return found;
}

test('every security definer function in the repo is server-only and pins search_path', () => {
  const files = SQL_DIRS.flatMap((dir) => sqlFiles(path.join(ROOT, dir)));
  const definers = files.filter((file) => /security\s+definer/i.test(fs.readFileSync(file, 'utf8')));
  assert.ok(definers.length >= 4, `scanned ${definers.length} files with such a function`);
  assert.deepEqual(definers.flatMap((file) =>
    problems(fs.readFileSync(file, 'utf8')).map((problem) => `${path.relative(ROOT, file)}: ${problem}`)), []);
});

test('the scan catches a missing revoke, a partial one and a missing search_path', () => {
  const fn = (options) => `create or replace function public.f(a uuid) returns int language sql ${options} as $$ select 1; $$;`;
  const safe = 'security definer set search_path = public';
  const revoke = 'revoke execute on function public.f(uuid) from public, anon, authenticated;';
  assert.deepEqual(problems(fn(safe) + revoke), []);
  assert.deepEqual(problems(fn('')), []);
  assert.deepEqual(problems(fn(safe)), ['f: callable by everyone']);
  assert.deepEqual(problems(`${fn(safe)}\n-- ${revoke}`), ['f: callable by everyone']);
  assert.deepEqual(problems(`${fn(safe)} revoke execute on function public.f(uuid) from public;`), ['f: callable by everyone']);
  assert.deepEqual(problems(fn('security definer') + revoke), ['f: no search_path']);
});
