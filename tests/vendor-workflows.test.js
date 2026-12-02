'use strict';
// Runs the shell of .github/workflows/vendor-update.yml and upstream-sync.yml against scratch
// superprojects, with git failures injected through a wrapper on PATH. A run that cannot be
// trusted must exit non-zero before the PR step and leave no unreported change behind.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const yaml = require('js-yaml');

const root = path.join(__dirname, '..');
const realGit = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-vendor-wf-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const gitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'protocol.file.allow',
  GIT_CONFIG_VALUE_0: 'always',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.invalid',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.invalid',
};
const git = (cwd, ...args) => execFileSync(realGit, args, { cwd, env: gitEnv, encoding: 'utf8' }).trim();

// Fails any git call whose arguments contain $FAKE_GIT_FAIL as a word sequence.
const fakeBin = path.join(tmp, 'fakebin');
fs.mkdirSync(fakeBin);
fs.writeFileSync(path.join(fakeBin, 'git'), [
  '#!/usr/bin/env bash',
  'if [ -n "${FAKE_GIT_FAIL:-}" ] && [[ " $* " == *" $FAKE_GIT_FAIL "* ]]; then',
  '  echo "injected git failure: $*" >&2; exit 128',
  'fi',
  `exec "${realGit}" "$@"`,
  '',
].join('\n'), { mode: 0o755 });

function stepScript(workflow, stepId) {
  const wf = yaml.load(fs.readFileSync(path.join(root, '.github/workflows', workflow), 'utf8'));
  const steps = Object.values(wf.jobs)[0].steps;
  const step = steps.find((s) => s.id === stepId);
  assert.ok(step && step.run, `${workflow} has a run step with id ${stepId}`);
  return step.run;
}

let fixtureCount = 0;
// Superproject with five submodules pinned at their first commit. With advance, the upstreams
// then move: ff fast-forwards, held (the policy hold the tests configure through VENDOR_HOLD) moves, lic changes LICENSE, nonff rewrites
// history, and trackmaster releases on master while its default branch is develop.
function fixture({ advance = true, extra } = {}) {
  const dir = path.join(tmp, `f${++fixtureCount}`);
  const up = path.join(dir, 'up');
  fs.mkdirSync(up, { recursive: true });
  for (const name of ['ff', 'held', 'lic', 'nonff', 'trackmaster']) {
    const r = path.join(up, name);
    git(up, 'init', '-q', '-b', 'main', name);
    fs.writeFileSync(path.join(r, 'LICENSE'), 'MIT License\n');
    fs.writeFileSync(path.join(r, 'a.txt'), 'a\n');
    git(r, 'add', '-A');
    git(r, 'commit', '-qm', 'init');
  }
  const tm = path.join(up, 'trackmaster');
  git(tm, 'branch', '-q', '-m', 'main', 'master');
  git(tm, 'checkout', '-q', '-b', 'develop');
  fs.writeFileSync(path.join(tm, 'd.txt'), 'dev\n');
  git(tm, 'add', '-A');
  git(tm, 'commit', '-qm', 'dev prerelease');
  git(tm, 'checkout', '-q', 'master');

  const sup = path.join(dir, 'super');
  git(dir, 'init', '-q', '-b', 'main', 'super');
  git(sup, 'submodule', 'add', '-q', path.join(up, 'ff'), 'vendor/ff');
  git(sup, 'submodule', 'add', '-q', path.join(up, 'held'), 'vendor/held');
  git(sup, 'submodule', 'add', '-q', path.join(up, 'lic'), 'vendor/lic');
  git(sup, 'submodule', 'add', '-q', path.join(up, 'nonff'), 'vendor/nonff');
  git(sup, 'submodule', 'add', '-q', '-b', 'master', tm, 'vendor/trackmaster');
  git(sup, 'commit', '-qm', 'add submodules');

  const pins = {};
  for (const p of ['vendor/ff', 'vendor/held', 'vendor/lic', 'vendor/nonff', 'vendor/trackmaster']) {
    pins[p] = git(sup, 'rev-parse', `HEAD:${p}`);
  }
  if (advance) {
    fs.appendFileSync(path.join(up, 'ff', 'a.txt'), 'b\n');
    git(path.join(up, 'ff'), 'commit', '-qam', 'ff change');
    fs.appendFileSync(path.join(up, 'held', 'a.txt'), 'b\n');
    git(path.join(up, 'held'), 'commit', '-qam', 'held change');
    fs.writeFileSync(path.join(up, 'lic', 'LICENSE'), 'Apache License\n');
    git(path.join(up, 'lic'), 'commit', '-qam', 'relicense');
    git(path.join(up, 'nonff'), 'commit', '-q', '--amend', '--allow-empty', '-m', 'rewritten history');
    fs.appendFileSync(path.join(tm, 'a.txt'), 'm\n');
    git(tm, 'commit', '-qam', 'master release');
    git(tm, 'checkout', '-q', 'develop');
  }
  if (extra) extra({ up, sup });
  return { dir, up, sup, pins, startSha: git(sup, 'rev-parse', 'HEAD') };
}

// The shipped hold list is empty; the tests hold vendor/held unless a test passes hold: ''.
const TEST_HOLD = 'vendor/held';

function run(fx, workflow, stepId, failOn, { hold = TEST_HOLD } = {}) {
  const script = path.join(fx.dir, `${stepId}.sh`);
  fs.writeFileSync(script, stepScript(workflow, stepId));
  const runnerTemp = path.join(fx.dir, 'runner-temp');
  fs.mkdirSync(runnerTemp, { recursive: true });
  const outFile = path.join(fx.dir, 'github-output');
  fs.writeFileSync(outFile, '');
  const env = {
    ...gitEnv,
    PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
    GITHUB_WORKSPACE: root,
    GITHUB_OUTPUT: outFile,
    GITHUB_STEP_SUMMARY: path.join(fx.dir, 'summary.md'),
    RUNNER_TEMP: runnerTemp,
    BODY_FILE: path.join(runnerTemp, 'body.md'),
    VENDOR_HOLD: hold,
  };
  if (failOn) env.FAKE_GIT_FAIL = failOn;
  // GitHub runs `run:` steps as `bash --noprofile --norc -eo pipefail {0}`.
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', script], { cwd: fx.sup, env, encoding: 'utf8' });
  const outputs = {};
  for (const line of fs.readFileSync(outFile, 'utf8').split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) outputs[line.slice(0, i)] = line.slice(i + 1);
  }
  const body = fs.existsSync(env.BODY_FILE) ? fs.readFileSync(env.BODY_FILE, 'utf8') : '';
  return { status: r.status, outputs, body, log: r.stdout + r.stderr };
}

const head = (fx, p) => git(path.join(fx.sup, p), 'rev-parse', 'HEAD');
const committedSince = (fx) => git(fx.sup, 'diff', '--name-only', fx.startSha, 'HEAD').split('\n').filter(Boolean).sort();
const unstaged = (fx) => git(fx.sup, 'diff', '--name-only').split('\n').filter(Boolean).sort();
const staged = (fx) => git(fx.sup, 'diff', '--cached', '--name-only').split('\n').filter(Boolean);
const upHead = (fx, name, ref = 'HEAD') => git(path.join(fx.up, name), 'rev-parse', ref);

// ---------- shared licence pattern ----------

test('licence pattern: any extension after LICENSE/LICENCE/COPYING/NOTICE, not lookalikes', () => {
  const hit = ['LICENSE', 'LICENSE.html', 'license.HTML', 'LICENCE.txt', 'COPYING.LESSER', 'NOTICE',
    'NOTICE.md', 'LICENSE-MIT', 'sub/dir/LICENSE.rst', 'fonts/Font-LICENSE.txt', 'THREE-LICENSE.txt',
    'foo_NOTICE', 'LICENSES/Apache-2.0.txt', 'third_party/licences/x.txt', 'docs/notices.md',
    'src/license-check.js', 'OFL.txt', 'fonts/ArsenalSC-OFL.txt', 'OFL-1.1.txt', 'ofl'];
  const miss = ['src/background-job-notice.test.ts', 'licensed.md', 'README.md', 'src/noticeboard/a.ts',
    'unlicensed.txt', 'docs/LICENSING.md', 'src/offline.ts', 'waffle.txt'];
  const r = spawnSync('bash', ['-c', `. "$1"; grep -iE "$VENDOR_LICENCE_RE"`, 'x',
    path.join(root, 'scripts/vendor-gates.sh')], { input: [...hit, ...miss].join('\n') + '\n', encoding: 'utf8' });
  assert.deepStrictEqual(r.stdout.split('\n').filter(Boolean), hit);
});

test('vendor_paths keeps a submodule name that contains a space', () => {
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ccc-vendor-paths-'));
  try {
    fs.writeFileSync(path.join(tmp, '.gitmodules'),
      '[submodule "fixture alias"]\n\tpath = vendor/alias\n\turl = https://example.invalid/a.git\n' +
      '[submodule "vendor/plain"]\n\tpath = vendor/plain\n\turl = https://example.invalid/b.git\n');
    const r = spawnSync('bash', ['-c', '. "$1"; vendor_paths', 'x', path.join(root, 'scripts/vendor-gates.sh')],
      { cwd: tmp, encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout, 'fixture alias\tvendor/alias\nvendor/plain\tvendor/plain\n');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('the shipped hold list is empty and an environment value is kept', () => {
  const gates = path.join(root, 'scripts/vendor-gates.sh');
  const env = { ...process.env };
  delete env.VENDOR_HOLD;
  const empty = spawnSync('bash', ['-c', '. "$1"; printf "[%s]" "$VENDOR_HOLD"', 'x', gates], { env, encoding: 'utf8' });
  assert.strictEqual(empty.stdout, '[]');
  const set = spawnSync('bash', ['-c', '. "$1"; printf "[%s]" "$VENDOR_HOLD"', 'x', gates],
    { env: { ...env, VENDOR_HOLD: 'vendor/x' }, encoding: 'utf8' });
  assert.strictEqual(set.stdout, '[vendor/x]');
});

test('both workflows source the shared gates and carry no inline licence pattern', () => {
  for (const wf of ['vendor-update.yml', 'upstream-sync.yml']) {
    const text = fs.readFileSync(path.join(root, '.github/workflows', wf), 'utf8');
    assert.match(text, /scripts\/vendor-gates\.sh/, wf);
    assert.doesNotMatch(text, /grep -[a-zA-Z]*E[^\n]*licen/i, wf);
  }
});

// ---------- vendor-update.yml ----------

const VU = ['vendor-update.yml', 'audit'];

test('vendor-update: commits only fast-forward bumps without licence changes', () => {
  const fx = fixture();
  const r = run(fx, ...VU);
  assert.strictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.updated_count, '2');
  assert.strictEqual(r.outputs.flagged, '2');
  assert.strictEqual(r.outputs.errors, '0');
  assert.deepStrictEqual(committedSince(fx), ['vendor/ff', 'vendor/trackmaster']);
  assert.strictEqual(head(fx, 'vendor/trackmaster'), upHead(fx, 'trackmaster', 'master'), 'tracks master, not develop');
  for (const p of ['vendor/lic', 'vendor/nonff', 'vendor/held']) {
    assert.strictEqual(git(fx.sup, 'rev-parse', `HEAD:${p}`), fx.pins[p], `${p} stays on its pin`);
  }
  assert.deepStrictEqual(unstaged(fx), []);
  assert.deepStrictEqual(staged(fx), []);
  assert.match(r.body, /vendor\/lic.*held: licence files changed \(LICENSE\)/);
  assert.match(r.body, /vendor\/nonff.*not a fast-forward/);
});

test('vendor-update: a LICENSE.html change is held', () => {
  const fx = fixture({
    advance: false,
    extra: ({ up }) => {
      fs.writeFileSync(path.join(up, 'ff', 'LICENSE.html'), '<p>new terms</p>\n');
      git(path.join(up, 'ff'), 'add', 'LICENSE.html');
      git(path.join(up, 'ff'), 'commit', '-qm', 'add LICENSE.html');
    },
  });
  const r = run(fx, ...VU);
  assert.notStrictEqual(r.status, 0, 'nothing updated and one held: the step fails');
  assert.strictEqual(r.outputs.updated_count, '0');
  assert.strictEqual(r.outputs.flagged, '1');
  assert.match(r.body, /vendor\/ff.*licence files changed \(LICENSE\.html\)/);
  assert.deepStrictEqual(committedSince(fx), []);
});

// Codex re-check of PR #307: git quotes a non-ASCII path unless -z is used.
test('vendor-update: a licence change under a non-ASCII path is held', () => {
  const fx = fixture({
    advance: false,
    extra: ({ up }) => {
      fs.mkdirSync(path.join(up, 'ff', 'caf\u00e9'), { recursive: true });
      fs.writeFileSync(path.join(up, 'ff', 'caf\u00e9', 'LICENSE'), 'new terms\n');
      git(path.join(up, 'ff'), 'add', '-A');
      git(path.join(up, 'ff'), 'commit', '-qm', 'add LICENSE.html');
    },
  });
  const r = run(fx, ...VU);
  assert.notStrictEqual(r.status, 0, 'nothing updated and one held: the step fails');
  assert.strictEqual(r.outputs.updated_count, '0');
  assert.strictEqual(r.outputs.flagged, '1');
  assert.match(r.body, /vendor\/ff.*licence files changed \(caf/);
  assert.deepStrictEqual(committedSince(fx), []);
});

test('vendor-update: a failed commit leaves nothing staged and blocks the PR', () => {
  const fx = fixture();
  const r = run(fx, ...VU, 'update vendor/ff');
  assert.notStrictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.errors, '1');
  assert.strictEqual(r.outputs.updated_count, '1');
  assert.deepStrictEqual(committedSince(fx), ['vendor/trackmaster'], 'the next commit does not carry vendor/ff');
  assert.strictEqual(head(fx, 'vendor/ff'), fx.pins['vendor/ff'], 'vendor/ff back on its pin');
  assert.deepStrictEqual(staged(fx), []);
  assert.deepStrictEqual(unstaged(fx), []);
  assert.match(r.body, /vendor\/ff.*error: checkout, staging or commit failed/);
});

test('vendor-update: a failed licence diff is an error, not a clean diff', () => {
  const fx = fixture();
  const r = run(fx, ...VU, '--no-renames');
  assert.notStrictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.updated_count, '0');
  assert.strictEqual(r.outputs.errors, '3', 'ff, lic and trackmaster could not be compared');
  assert.deepStrictEqual(committedSince(fx), []);
});

test('vendor-update: a failed .gitmodules read stops the job', () => {
  const fx = fixture();
  const r = run(fx, ...VU, '--get-regexp');
  assert.notStrictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.updated_count, undefined, 'no "nothing to update" outputs');
  assert.deepStrictEqual(committedSince(fx), []);
});

test('vendor-update: no upstream change is a clean no-op', () => {
  const fx = fixture({ advance: false });
  const r = run(fx, ...VU);
  assert.strictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.updated_count, '0');
  assert.strictEqual(r.outputs.flagged, '0');
  assert.strictEqual(r.outputs.errors, '0');
  assert.deepStrictEqual(committedSince(fx), []);
});

// ---------- upstream-sync.yml ----------

const US = ['upstream-sync.yml', 'check'];

test('upstream-sync: held bumps go back to their pin; only gated bumps reach the PR', () => {
  const fx = fixture();
  const r = run(fx, ...US);
  assert.strictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.has_updates, 'true');
  assert.strictEqual(r.outputs.held, '2');
  assert.strictEqual(r.outputs.errors, '0');
  assert.deepStrictEqual(unstaged(fx), ['vendor/ff', 'vendor/trackmaster']);
  assert.deepStrictEqual(staged(fx), []);
  assert.strictEqual(head(fx, 'vendor/lic'), fx.pins['vendor/lic']);
  assert.strictEqual(head(fx, 'vendor/nonff'), fx.pins['vendor/nonff']);
  assert.strictEqual(head(fx, 'vendor/held'), fx.pins['vendor/held']);
  assert.strictEqual(head(fx, 'vendor/trackmaster'), upHead(fx, 'trackmaster', 'master'));
  assert.match(r.body, /vendor\/lic.*held at .*licence files changed \(LICENSE\)/);
  assert.match(r.body, /vendor\/nonff.*not a fast-forward/);
});

test('upstream-sync: a LICENSE.html change is held', () => {
  const fx = fixture({
    advance: false,
    extra: ({ up }) => {
      fs.writeFileSync(path.join(up, 'ff', 'LICENSE.html'), '<p>new terms</p>\n');
      git(path.join(up, 'ff'), 'add', 'LICENSE.html');
      git(path.join(up, 'ff'), 'commit', '-qm', 'add LICENSE.html');
    },
  });
  const r = run(fx, ...US);
  assert.notStrictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.has_updates, 'false');
  assert.strictEqual(head(fx, 'vendor/ff'), fx.pins['vendor/ff']);
  assert.deepStrictEqual(unstaged(fx), []);
});

// Codex re-check of PR #307: git quotes a non-ASCII path unless -z is used.
test('upstream-sync: a licence change under a non-ASCII path is held', () => {
  const fx = fixture({
    advance: false,
    extra: ({ up }) => {
      fs.mkdirSync(path.join(up, 'ff', 'caf\u00e9'), { recursive: true });
      fs.writeFileSync(path.join(up, 'ff', 'caf\u00e9', 'LICENSE'), 'new terms\n');
      git(path.join(up, 'ff'), 'add', '-A');
      git(path.join(up, 'ff'), 'commit', '-qm', 'add LICENSE.html');
    },
  });
  const r = run(fx, ...US);
  assert.notStrictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.has_updates, 'false');
  assert.strictEqual(head(fx, 'vendor/ff'), fx.pins['vendor/ff']);
  assert.deepStrictEqual(unstaged(fx), []);
});

test('upstream-sync: a failed submodule update blocks the PR', () => {
  const fx = fixture();
  const r = run(fx, ...US, '--init -- vendor/ff');
  assert.notStrictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.has_updates, 'false');
  assert.strictEqual(r.outputs.errors, '1');
  assert.strictEqual(head(fx, 'vendor/ff'), fx.pins['vendor/ff']);
});

test('upstream-sync: a failed licence diff is an error and the submodule returns to its pin', () => {
  const fx = fixture();
  const r = run(fx, ...US, '--no-renames');
  assert.notStrictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.has_updates, 'false');
  assert.strictEqual(r.outputs.errors, '3');
  assert.deepStrictEqual(unstaged(fx), []);
});

test('upstream-sync: a failed .gitmodules read stops the job', () => {
  const fx = fixture();
  const r = run(fx, ...US, '--get-regexp');
  assert.notStrictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.has_updates, undefined);
  assert.deepStrictEqual(unstaged(fx), []);
});

test('upstream-sync: an unreported file in the tree blocks the PR', () => {
  const fx = fixture({ extra: ({ sup }) => fs.writeFileSync(path.join(sup, 'stray.txt'), 'x\n') });
  const r = run(fx, ...US);
  assert.notStrictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.has_updates, 'false');
});

test('upstream-sync: with no hold, every submodule is checked and none is named as held', () => {
  const fx = fixture();
  const r = run(fx, ...US, undefined, { hold: '' });
  assert.strictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.held, '2');
  assert.deepStrictEqual(unstaged(fx), ['vendor/ff', 'vendor/held', 'vendor/trackmaster']);
  assert.doesNotMatch(r.body, /held by policy/);
});

test('vendor-update: with no hold, every submodule is checked', () => {
  const fx = fixture();
  const r = run(fx, ...VU, undefined, { hold: '' });
  assert.strictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.updated_count, '3');
  assert.deepStrictEqual(committedSince(fx), ['vendor/ff', 'vendor/held', 'vendor/trackmaster']);
  assert.doesNotMatch(r.body, /held by policy/);
});

test('upstream-sync: no upstream change is a clean no-op', () => {
  const fx = fixture({ advance: false });
  const r = run(fx, ...US);
  assert.strictEqual(r.status, 0, r.log);
  assert.strictEqual(r.outputs.has_updates, 'false');
  assert.strictEqual(r.outputs.held, '0');
  assert.deepStrictEqual(unstaged(fx), []);
});
