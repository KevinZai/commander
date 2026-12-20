// Regression tests for the repository's Stop hook (.claude/hooks/on-stop.sh): it runs only in cloud sessions,
// lets Claude stop on the 3rd failed check in a row, resets the count on a pass, keeps each project's count and
// log apart (keyed by the SHA-256 of the physical project path) and keeps them private (folder 700, files 600).
// Each test runs the real hook against throwaway projects whose scripts/check.sh is a stub, with TMPDIR pointed
// at a throwaway folder, so nothing here runs the real checks or touches the host's /tmp.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK = path.join(__dirname, '..', '.claude', 'hooks', 'on-stop.sh');
const STATE_DIR = `claude-stop-hook-${process.getuid()}`;
// Two names whose full paths share a POSIX cksum under any common parent (found in review)
const CKSUM_TWINS = ['project-40d16f315862', 'project-f138f089f215'];

function sandbox(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-on-stop-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = path.join(root, 'tmp');
  fs.mkdirSync(state);
  return { root, state };
}

function project(root, name) {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'scripts', 'check.sh'),
    'echo run >> check-runs\necho "stub check output for ' + name + '"\nexit "$(cat check-exit)"\n');
  return {
    dir,
    exits(code) { fs.writeFileSync(path.join(dir, 'check-exit'), String(code)); },
    runs() {
      const f = path.join(dir, 'check-runs');
      return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').length : 0;
    },
  };
}

function hook(proj, state, { remote = true, umask } = {}) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: proj.dir, TMPDIR: state };
  delete env.CLAUDE_CODE_REMOTE;
  if (remote) env.CLAUDE_CODE_REMOTE = 'true';
  const args = umask ? ['-c', 'umask "$1"; exec bash "$2"', 'hook', umask, HOOK] : [HOOK];
  return spawnSync('bash', args, { env, encoding: 'utf8' });
}

function mode(p) {
  return (fs.statSync(p).mode & 0o777).toString(8);
}

test('outside a cloud session the hook exits 0 without running the check', (t) => {
  const { root, state } = sandbox(t);
  const p = project(root, 'a');
  p.exits(1);
  const r = hook(p, state, { remote: false });
  assert.equal(r.status, 0);
  assert.equal(p.runs(), 0);
  assert.equal(fs.existsSync(path.join(state, STATE_DIR)), false);
});

test('in a cloud session a passing check lets Claude stop and the log stays with the project', (t) => {
  const { root, state } = sandbox(t);
  const p = project(root, 'a');
  p.exits(0);
  const r = hook(p, state);
  assert.equal(r.status, 0);
  assert.equal(p.runs(), 1);
  const dir = path.join(state, STATE_DIR);
  const logs = fs.readdirSync(dir).filter((f) => f.endsWith('.log'));
  assert.equal(logs.length, 1);
  assert.match(fs.readFileSync(path.join(dir, logs[0]), 'utf8'), /stub check output for a/);
});

test('the 3rd failed check in a row lets Claude stop; the first two send it back with the failure', (t) => {
  const { root, state } = sandbox(t);
  const p = project(root, 'a');
  p.exits(1);
  for (const n of [1, 2]) {
    const r = hook(p, state);
    assert.equal(r.status, 2, `failure ${n} must block the stop`);
    assert.match(r.stderr, /scripts\/check\.sh failed:/);
    assert.match(r.stderr, /stub check output for a/);
  }
  const third = hook(p, state);
  assert.equal(third.status, 0);
  assert.match(JSON.parse(third.stdout.trim()).systemMessage, /failed 3 times in a row/);
  assert.equal(hook(p, state).status, 2, 'giving up resets the count');
});

test('a passing check resets the count', (t) => {
  const { root, state } = sandbox(t);
  const p = project(root, 'a');
  p.exits(1);
  assert.equal(hook(p, state).status, 2);
  assert.equal(hook(p, state).status, 2);
  p.exits(0);
  assert.equal(hook(p, state).status, 0);
  p.exits(1);
  assert.equal(hook(p, state).status, 2);
  assert.equal(hook(p, state).status, 2);
  assert.equal(hook(p, state).status, 0);
});

test('two projects on one host keep separate counts', (t) => {
  const { root, state } = sandbox(t);
  const a = project(root, 'a');
  const b = project(root, 'b');
  a.exits(1);
  b.exits(1);
  assert.equal(hook(a, state).status, 2);
  assert.equal(hook(a, state).status, 2);
  assert.equal(hook(b, state).status, 2, "b's first failure must not use a's tries");
  const b2 = hook(b, state);
  assert.equal(b2.status, 2, "b's second failure must not use a's tries");
  assert.match(b2.stderr, /stub check output for b/);
  assert.doesNotMatch(b2.stderr, /stub check output for a/);
  assert.equal(hook(a, state).status, 0);
  assert.equal(hook(b, state).status, 0);
});

test('two projects whose paths share a cksum keep separate counts and logs', (t) => {
  const { root, state } = sandbox(t);
  const [a, b] = CKSUM_TWINS.map((name) => project(root, name));
  const cksum = (dir) => spawnSync('cksum', { input: dir, encoding: 'utf8' });
  const sums = [a, b].map((p) => cksum(p.dir));
  if (sums.every((s) => s.status === 0)) {
    assert.equal(sums[0].stdout, sums[1].stdout, 'the fixture must really collide under cksum');
  }
  a.exits(1);
  b.exits(1);
  assert.equal(hook(a, state).status, 2);
  assert.equal(hook(a, state).status, 2);
  const b1 = hook(b, state);
  assert.equal(b1.status, 2, "b's first failure must not use a's tries");
  assert.match(b1.stderr, new RegExp(`stub check output for ${CKSUM_TWINS[1]}`));
  assert.doesNotMatch(b1.stderr, new RegExp(`stub check output for ${CKSUM_TWINS[0]}`));
  assert.equal(hook(b, state).status, 2, "b's second failure must not use a's tries");
  assert.equal(fs.readdirSync(path.join(state, STATE_DIR)).filter((f) => f.endsWith('.log')).length, 2);
  assert.equal(hook(a, state).status, 0, "a's third failure still counts as its third");
});

test('the count and log are private (folder 700, files 600) under a default 022 umask', (t) => {
  const { root, state } = sandbox(t);
  const p = project(root, 'a');
  p.exits(1);
  assert.equal(hook(p, state, { umask: '022' }).status, 2);
  const dir = path.join(state, STATE_DIR);
  assert.equal(mode(dir), '700');
  const files = fs.readdirSync(dir);
  assert.deepEqual(files.map((f) => f.replace(/^[0-9a-f]{64}/, 'KEY')).sort(), ['KEY.log', 'KEY.tries']);
  for (const f of files) assert.equal(mode(path.join(dir, f)), '600', `${f} must be private`);
  assert.equal(mode(path.join(p.dir, 'check-runs')), '644', 'the check itself runs under the caller umask');
});
