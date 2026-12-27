'use strict';
// scripts/cp-gate.sh scans (fleet#473 review of #334): only `git grep` exit 1 (no match) passes; a match or a scan
// that could not run fails, and the output names files, never the matched text. Also paseo.json's npm cache fallback.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const GATE = path.join(ROOT, 'scripts/cp-gate.sh');
const LIB = path.join(ROOT, 'scripts/cp-gate-lib.sh');
const dirs = [];
const tmp = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `cp-gate-${tag}-`)); dirs.push(d); return d; };
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

const env = (extra = {}) => {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (k.startsWith('GIT_')) delete e[k];
  return { ...e, GIT_CONFIG_NOSYSTEM: '1', GIT_CEILING_DIRECTORIES: os.tmpdir(), ...extra };
};
const scan = (cwd, fn) => spawnSync('sh', ['-c', `. "${LIB}"; ${fn}`], { cwd, env: env(), encoding: 'utf8' });
const repo = (files) => {
  const d = tmp('repo');
  assert.strictEqual(spawnSync('git', ['init', '-q'], { cwd: d, env: env() }).status, 0);
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(d, name), body);
  assert.strictEqual(spawnSync('git', ['add', '-A'], { cwd: d, env: env() }).status, 0);
  return d;
};
// Built from parts so this file never matches the scans itself.
const SECRET = 'ghp_' + 'a'.repeat(36);
const PII = '/Users/' + 'ai/';

for (const fn of ['secret_scan', 'pii_scan']) {
  test(`${fn} passes a clean tracked tree`, () => {
    const r = scan(repo({ 'a.md': 'nothing here\n' }), fn);
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  });

  test(`${fn} fails when git grep cannot run (not a repository)`, () => {
    const r = scan(tmp('norepo'), fn);
    assert.strictEqual(r.status, 1);
    assert.match(r.stdout, /scan could not run \(git grep exit \d+\)/);
  });
}

test('secret_scan fails on a match and names the file, not the secret', () => {
  const r = scan(repo({ 'leak.md': `token ${SECRET}\n` }), 'secret_scan');
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /leak\.md/);
  assert.doesNotMatch(r.stdout + r.stderr, new RegExp(SECRET));
});

test('pii_scan fails on a match and names the file, not the match', () => {
  const r = scan(repo({ 'notes.md': `path ${PII}x\n` }), 'pii_scan');
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /notes\.md/);
  assert.ok(!(r.stdout + r.stderr).includes(PII));
});

test('paseo.json setup falls back to a temp npm cache when the default one is a dangling symlink', () => {
  const setup = JSON.parse(fs.readFileSync(path.join(ROOT, 'paseo.json'), 'utf8')).worktree.setup;
  assert.strictEqual(setup.length, 2);
  // A space in the path, as on an external drive: the folder and every npm argument must still arrive whole (CC-2283).
  const d = tmp('paseo space');
  const bin = path.join(d, 'bin');
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(d, 'apps/mcp-server-cloud'), { recursive: true });
  const link = path.join(d, 'npm-link');
  fs.symlinkSync(path.join(d, 'missing-volume/npm'), link);
  const log = path.join(d, 'npm.log');
  fs.writeFileSync(path.join(bin, 'npm'),
    `#!/bin/sh\nif [ "$1" = config ]; then echo "${link}"; exit 0; fi\nprintf '%s\\t' "$PWD" "$@" >> "${log}"; echo >> "${log}"\n`);
  fs.chmodSync(path.join(bin, 'npm'), 0o755);
  const t = path.join(d, 't');
  fs.mkdirSync(t);
  for (const line of setup) {
    const r = spawnSync('sh', ['-c', line], { cwd: d, encoding: 'utf8', env: env({ PATH: `${bin}:${process.env.PATH}`, TMPDIR: t }) });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stderr, /not usable/);
  }
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => l.replace(/\t$/, '').split('\t'));
  assert.deepStrictEqual(calls.map(([, ...args]) => args),
    Array(2).fill(['ci', '--no-audit', '--no-fund', '--cache', `${t}/paseo-npm-cache`]));
  assert.strictEqual(calls[1][0], fs.realpathSync(path.join(d, 'apps/mcp-server-cloud')));
  assert.strictEqual(calls[0][0], fs.realpathSync(d));
  assert.ok(!fs.existsSync(path.join(d, 'missing-volume')));
});

test('no environment setting makes the gate skip its steps', () => {
  // Astra BLOCK on ecfaca01: CP_GATE_LIB=1 made `return` at top level exit 0 under dash before any step ran.
  const body = fs.readFileSync(GATE, 'utf8');
  assert.doesNotMatch(body, /CP_GATE_LIB|^\s*return\b/m);
  assert.match(body, /^\. scripts\/cp-gate-lib\.sh \|\| exit 2$/m);
  const lib = fs.readFileSync(LIB, 'utf8');
  assert.doesNotMatch(lib.replace(/^#.*$/gm, ''), /^[^\s(){}#][^(]*$/m, 'the library must only define functions');
  for (const shell of ['sh', 'dash', 'bash']) {
    if (spawnSync('sh', ['-c', `command -v ${shell}`]).status !== 0) continue;
    const r = spawnSync(shell, ['-c', `CP_GATE_LIB=1; export CP_GATE_LIB; . "${LIB}"; type secret_scan >/dev/null && echo defined`],
      { env: env(), encoding: 'utf8' });
    assert.strictEqual(r.stdout.trim(), 'defined', shell);
  }
});
