/* eslint-disable test-quality/no-unscoped-service-test --
   This test reads SQL files; it creates no service client and returns no tenant data. */
'use strict';

// CC-2199: a SECURITY DEFINER function runs as its owner, and Postgres lets everyone run a new function. Each file that
// creates one must therefore also revoke that, and pin search_path. The test reads the repo's SQL, not a database. It
// does not cover owner-rights views, ALTER FUNCTION ... SECURITY DEFINER or a function body in single quotes.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SQL_DIRS = ['supabase', 'apps/mcp-server-cloud/src/db'];
const EVERYONE = ['public', 'anon', 'authenticated'];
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
  const count = (pattern) => [...code.matchAll(new RegExp(pattern, 'gi'))];
  for (const [statement, name] of code.matchAll(
    /create\s+(?:or\s+replace\s+)?function\s+(?:"?\w+"?\s*\.\s*)?"?(\w+)"?\s*\([\s\S]*?(\$\w*\$)[\s\S]*?\2[^;]*;/gi)) {
    if (!/\bsecurity\s+definer\b/i.test(statement)) continue;
    if (!/\bset\s+search_path\b/i.test(statement)) found.push(`${name}: no search_path`);
    if (PUBLIC_BY_DESIGN.includes(name.toLowerCase())) continue;
    const target = String.raw`\s+on\s+function\s+(?:"?\w+"?\s*\.\s*)?"?${name}"?\s*\([^)]*\)\s*`;
    const rolesOf = (match) => match[1].toLowerCase().split(/[\s,"]+/);
    const revokes = count(String.raw`\brevoke\s+(?:execute|all(?:\s+privileges)?)${target}from\s+([^;]+);`)
      .filter((match) => EVERYONE.every((role) => rolesOf(match).includes(role)));
    const overloads = new Set(count(String.raw`\bfunction\s+(?:"?\w+"?\s*\.\s*)?"?${name}"?\s*\(([^)]*)\)\s*returns\b`)
      .map((match) => match[1].replace(/\s+/g, ' ').trim().toLowerCase()));
    const reopened = count(String.raw`\bgrant\s+(?:execute|all(?:\s+privileges)?)${target}to\s+([^;]+);`)
      .some((match) => EVERYONE.some((role) => rolesOf(match).includes(role)));
    if (revokes.length < Math.max(1, overloads.size) || reopened) found.push(`${name}: callable by everyone`);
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
  assert.deepEqual(problems(`${fn(safe)} ${revoke} grant execute on function public.f(uuid) to anon;`), ['f: callable by everyone']);
  assert.deepEqual(problems(`${fn(safe)} ${revoke} grant execute on function public.f(uuid) to service_role;`), []);
  assert.deepEqual(problems(fn(safe).replace('a uuid', 'a timestamptz default now()')), ['f: callable by everyone']);
  const overload = fn(safe).replace('a uuid', 'a text');
  assert.deepEqual(problems(fn(safe) + overload + revoke), ['f: callable by everyone', 'f: callable by everyone']);
  assert.deepEqual(problems(fn(safe).replace('public.f', '"public"."f"')), ['f: callable by everyone']);
});
