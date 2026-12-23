'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { knownRepos, evaluate, buildReport, planIssue, reposIn } = require('../ingestion/discovery-report');

const repo = (name, extra = {}) => ({ name, url: `https://github.com/${name}`, stars: 5000, description: 'claude-code skill', ...extra });
const issue = (number, state, names) => ({
  number, state, body: buildReport(names.map((n) => evaluate(repo(n), 'MIT')), { date: '2026-01-01', scanned: 9 }),
});

test('repos Commander uses, removed or turned down are known, in any letter case', () => {
  const known = knownRepos([
    'obra/superpowers', // vendor submodule, .git URL
    'MattPocock/Skills', // vendor submodule, no .git
    'rtk-ai/rtk', // removed vendor, docs/UPSTREAMS.md
    'jnMetaCode/agency-agents-zh', // reviewed-repos.json
    'someone/new-thing',
    'obra/superpowers-extra', // shares a prefix with a vendor
    'x-obra/superpowers', // shares a suffix with a vendor
    'garrytan/gst.ck', // the dot is a literal, not a wildcard
  ]);
  assert.deepStrictEqual([...known].sort(), [
    'jnmetacode/agency-agents-zh', 'mattpocock/skills', 'obra/superpowers', 'rtk-ai/rtk',
  ]);
});

test('an open issue is updated, the newest one when several are open', () => {
  const issues = [issue(5, 'open', ['a/a']), issue(9, 'open', ['a/a']), issue(12, 'closed', ['a/a'])];
  assert.deepStrictEqual(planIssue(issues, []), { action: 'update', number: 9 });
});

test('with no open issue, only a repo no earlier report listed opens a new one', () => {
  const closed = [issue(5, 'closed', ['a/a']), issue(9, 'closed', ['b/b'])];
  assert.deepStrictEqual(planIssue(closed, [repo('A/a'), repo('b/b')]), { action: 'none' });
  assert.deepStrictEqual(planIssue(closed, [repo('a/a'), repo('c/c')]), { action: 'create' });
  assert.deepStrictEqual(planIssue([], []), { action: 'none' });
});

test('the report lists its repos so a later scan can read them back', () => {
  const body = buildReport([evaluate(repo('a/a', { stars: 5 }), 'unknown'), evaluate(repo('B/b'), 'MIT')], { date: '2026-01-01', scanned: 7 });
  assert.deepStrictEqual(reposIn(body), ['b/b', 'a/a']);
  assert.match(body, /left out:\*\* 5/);
  assert.match(buildReport([], { date: '2026-01-01', scanned: 7 }), /Nothing new to review/);
  // Table format of the reports made before this change.
  assert.deepStrictEqual(reposIn('| 79 | [Old/Repo](https://github.com/Old/Repo) | 1 | MIT | STRONG |'), ['old/repo']);
});

test('a long description is not cut inside an emoji', () => {
  const body = buildReport([evaluate(repo('a/a', { description: 'x'.repeat(99) + '\u{1F600}!' }), 'MIT')], { date: '2026-01-01', scanned: 1 });
  assert.ok(body.isWellFormed ? body.isWellFormed() : !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(body));
  assert.ok(body.includes('x\u{1F600}\n'));
});

// Runs the real script with a fake `gh` that logs its arguments and stdin.
function runScan({ failSearch }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-discovery-'));
  const log = path.join(dir, 'log');
  fs.writeFileSync(path.join(dir, 'gh'), `#!${process.execPath}
const fs = require('fs');
const args = process.argv.slice(2).join(' ');
fs.appendFileSync(${JSON.stringify(log)}, args + '\\n');
if (args.includes('search/')) {
  if (${JSON.stringify(failSearch)} && args.includes('hooks')) process.exit(1);
  console.log(JSON.stringify({ items: [{ full_name: 'new/thing', html_url: 'https://github.com/new/thing', stargazers_count: 5 }] }));
} else if (args.includes('PATCH')) {
  fs.appendFileSync(${JSON.stringify(log)}, fs.readFileSync(0, 'utf8') + '\\n');
} else if (args.includes('/issues?')) {
  console.log(JSON.stringify([{ number: 7, state: 'open', body: '', user: { login: 'github-actions[bot]' } }]));
} else console.log('{"license":{"spdx_id":"MIT"}}');
`, { mode: 0o755 });
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'ingestion', 'discovery-report.js')], {
    encoding: 'utf8',
    env: { ...process.env, HOME: dir, PATH: `${dir}${path.delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r' },
  });
  const calls = fs.readFileSync(log, 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  return { ...result, calls };
}

test('the script updates the open issue, and writes nothing when one search failed', { skip: process.platform === 'win32' }, () => {
  const ok = runScan({ failSearch: false });
  assert.strictEqual(ok.status, 0, ok.stderr);
  assert.match(ok.calls, /-X PATCH repos\/o\/r\/issues\/7 [^]*new\/thing/);

  const partial = runScan({ failSearch: true });
  assert.notStrictEqual(partial.status, 0);
  assert.match(partial.stderr, /1 GitHub searches failed/);
  assert.doesNotMatch(partial.calls, /PATCH|POST/);
});
