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
  'if [ -n "${FAKE_GIT_RACE:-}" ] && [ "$1" = push ]; then',
  // The repo path comes last, so read keeps a path with spaces in it whole.
  '  read -r ref sha repo <<< "$FAKE_GIT_RACE"',
  `  "${realGit}" -C "$repo" update-ref "$ref" "$sha"`,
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

function run(fx, workflow, stepId, failOn, { hold = TEST_HOLD, extraEnv = {} } = {}) {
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
    ...extraEnv,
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

// The organization does not let Actions open pull requests: the job pushes a branch and keeps an issue.
const BRANCH = 'vendor/weekly-update';
const BOT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

function withOrigin(fx) {
  const origin = path.join(fx.dir, 'origin.git');
  git(fx.dir, 'init', '-q', '--bare', 'origin.git');
  git(fx.sup, 'remote', 'add', 'origin', origin);
  git(fx.sup, 'push', '-q', 'origin', 'main');
  return origin;
}
function commitWith(fx, committer, ...args) {
  execFileSync(realGit, args, { cwd: fx.sup, env: { ...gitEnv, GIT_COMMITTER_EMAIL: committer } });
  return git(fx.sup, 'rev-parse', 'HEAD');
}
function commitAs(fx, email, message) {
  return commitWith(fx, email, 'commit', '-q', '--allow-empty', `--author=x <${email}>`, '-m', message);
}
const push = (fx, failOn) => run(fx, 'vendor-update.yml', 'push', failOn, {
  extraEnv: { BRANCH, BOT_EMAIL, START_SHA: fx.startSha },
});
const remoteTip = (origin) => git(origin, 'for-each-ref', '--format=%(objectname)', `refs/heads/${BRANCH}`);

test('vendor-update: nothing asks for a pull request to be created', () => {
  const wf = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/vendor-update.yml'), 'utf8'));
  const { permissions, steps } = wf.jobs.update;
  assert.deepStrictEqual(permissions, { contents: 'write', issues: 'write', 'pull-requests': 'read' });
  assert.ok(!steps.some((s) => /create-pull-request/.test(s.uses || '')));
});

test('vendor-update: runs only on main, and each step runs only when it applies', () => {
  const wf = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/vendor-update.yml'), 'utf8'));
  const { steps } = wf.jobs.update;
  assert.strictEqual(wf.jobs.update.if, "github.ref == 'refs/heads/main'");
  const cond = (id) => steps.find((s) => s.id === id).if;
  assert.strictEqual(cond('push'), "steps.audit.outputs.updated_count != '0'");
  assert.strictEqual(cond('notice'), "steps.audit.outputs.updated_count != '0'");
  assert.strictEqual(cond('close-notice'), "steps.audit.outputs.updated_count == '0'");
  assert.strictEqual(steps.at(-1).if, "steps.audit.outputs.flagged != '0'");
});

test('vendor-update: an upstream file name cannot add Markdown or a mention to the report', () => {
  const fx = fixture({ extra: ({ up }) => {
    const r = path.join(up, 'ff');
    fs.writeFileSync(path.join(r, 'LICENSE.@someone|`x`'), 'x\n');
    git(r, 'add', '-A');
    git(r, 'commit', '-qm', 'odd name');
  } });
  const { body } = run(fx, ...VU);
  assert.match(body, /licence files changed \(LICENSE\.\?someone\?\?x\?\)/);
  assert.doesNotMatch(body, /@someone/);
});

test('vendor-update: an unusual upstream branch name is an error and stays out of the report', () => {
  const fx = fixture({ extra: ({ up }) => git(path.join(up, 'ff'), 'branch', '-q', '-m', 'main', 'x`@someone') });
  const r = run(fx, ...VU);
  assert.notStrictEqual(r.status, 0);
  assert.doesNotMatch(r.body, /@someone/);
});

test('vendor-update: the branch is created, then replaced by the next run', () => {
  const fx = fixture({ advance: false });
  const origin = withOrigin(fx);
  const first = commitAs(fx, BOT_EMAIL, 'week 1');
  assert.strictEqual(push(fx).status, 0);
  assert.strictEqual(remoteTip(origin), first);
  git(fx.sup, 'reset', '-q', '--hard', fx.startSha);
  const second = commitAs(fx, BOT_EMAIL, 'week 2');
  const r = push(fx);
  assert.strictEqual(r.status, 0, r.log);
  assert.strictEqual(remoteTip(origin), second);
});

test("vendor-update: someone else's commit on the branch is never overwritten", () => {
  const fx = fixture({ advance: false });
  const origin = withOrigin(fx);
  commitAs(fx, BOT_EMAIL, 'week 1');
  const theirs = commitAs(fx, 'person@example.invalid', 'manual fix');
  git(fx.sup, 'push', '-q', 'origin', `HEAD:refs/heads/${BRANCH}`);
  git(fx.sup, 'reset', '-q', '--hard', fx.startSha);
  commitAs(fx, BOT_EMAIL, 'week 2');
  const r = push(fx);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.log, /did not make/);
  assert.strictEqual(remoteTip(origin), theirs);
});

test("vendor-update: a person's work inside a merge or an amended bot commit is never overwritten", () => {
  const person = 'person@example.invalid';
  const cases = {
    'merge by a person': (fx) => {
      git(fx.sup, 'checkout', '-q', '-b', 'side', fx.startSha);
      commitAs(fx, BOT_EMAIL, 'side');
      git(fx.sup, 'checkout', '-q', 'main');
      git(fx.sup, 'merge', '-q', '--no-ff', '--no-commit', 'side');
      fs.writeFileSync(path.join(fx.sup, 'by-hand.txt'), 'fix\n');
      git(fx.sup, 'add', 'by-hand.txt');
      return commitWith(fx, person, 'commit', '-q', `--author=x <${person}>`, '-m', 'merge with a fix');
    },
    'amended bot commit': (fx) => {
      fs.writeFileSync(path.join(fx.sup, 'by-hand.txt'), 'fix\n');
      git(fx.sup, 'add', 'by-hand.txt');
      return commitWith(fx, person, 'commit', '-q', '--amend', '--no-edit');
    },
  };
  for (const [name, change] of Object.entries(cases)) {
    const fx = fixture({ advance: false });
    const origin = withOrigin(fx);
    commitAs(fx, BOT_EMAIL, 'week 1');
    const theirs = change(fx);
    git(fx.sup, 'push', '-q', 'origin', `HEAD:refs/heads/${BRANCH}`);
    git(fx.sup, 'reset', '-q', '--hard', fx.startSha);
    commitAs(fx, BOT_EMAIL, 'week 2');
    const r = push(fx);
    assert.notStrictEqual(r.status, 0, name);
    assert.match(r.log, /did not make/, name);
    assert.strictEqual(remoteTip(origin), theirs, name);
  }
});

test('vendor-update: a branch that appears or moves between the read and the push is kept', () => {
  for (const existing of [false, true]) {
    const fx = fixture({ advance: false });
    const origin = withOrigin(fx);
    const week1 = commitAs(fx, BOT_EMAIL, 'week 1');
    if (existing) git(fx.sup, 'push', '-q', 'origin', `HEAD:refs/heads/${BRANCH}`);
    const theirs = commitAs(fx, 'person@example.invalid', 'arrives late');
    git(fx.sup, 'push', '-q', 'origin', 'HEAD:refs/heads/late');
    git(fx.sup, 'reset', '-q', '--hard', fx.startSha);
    commitAs(fx, BOT_EMAIL, 'week 2');
    // The first push call moves the remote branch, then runs the real push.
    const r = run(fx, 'vendor-update.yml', 'push', undefined, {
      extraEnv: { BRANCH, BOT_EMAIL, START_SHA: fx.startSha, FAKE_GIT_RACE: `refs/heads/${BRANCH} ${theirs} ${origin}` },
    });
    assert.notStrictEqual(r.status, 0, r.log);
    assert.strictEqual(remoteTip(origin), theirs, existing ? `moved from ${week1}` : 'created');
  }
});

test('vendor-update: a failed branch read or push fails the step', () => {
  for (const failOn of ['ls-remote', 'push']) {
    const fx = fixture({ advance: false });
    const origin = withOrigin(fx);
    commitAs(fx, BOT_EMAIL, 'week 1');
    assert.notStrictEqual(push(fx, failOn).status, 0, failOn);
    assert.strictEqual(remoteTip(origin), '');
  }
});

// Fake gh: serves $FAKE_GH/{pulls,issues}.json through the caller's --jq and logs every write with its body.
fs.writeFileSync(path.join(fakeBin, 'gh'), `#!/usr/bin/env node
const fs = require('fs');
const { spawnSync } = require('child_process');
const dir = process.env.FAKE_GH;
const a = process.argv.slice(3);
let method, url, jq; const fields = {};
for (let i = 0; i < a.length; i++) {
  if (a[i] === '-X') method = a[++i];
  else if (a[i] === '--jq') jq = a[++i];
  else if (a[i] === '-f' || a[i] === '-F') {
    const raw = a[i] === '-F'; const [, k, v] = a[++i].match(/^([^=]*)=([\\s\\S]*)$/);
    fields[k] = raw && v[0] === '@' ? fs.readFileSync(v.slice(1), 'utf8') : v;
  } else if (a[i] !== '--silent') url = a[i];
}
method = method || (Object.keys(fields).length ? 'POST' : 'GET');
if (process.env.FAKE_GH_FAIL === method) { console.error('injected gh failure'); process.exit(1); }
let out = { number: 7 };
if (method === 'GET') out = JSON.parse(fs.readFileSync(dir + (url.includes('/pulls?') ? '/pulls.json' : '/issues.json'), 'utf8'));
if (method === 'GET') fs.appendFileSync(dir + '/reads.txt', url + '\\n');
else fs.appendFileSync(dir + '/writes.jsonl', JSON.stringify({ method, url, fields }) + '\\n');
if (jq) {
  const r = spawnSync('jq', ['-r', jq], { input: JSON.stringify(out), encoding: 'utf8' });
  process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exit(r.status);
}
`, { mode: 0o755 });

const wfEnv = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/vendor-update.yml'), 'utf8'))
  .jobs.update.steps.find((s) => s.id === 'notice').env;

function notice(stepId, { pulls = [], issues = [], fail } = {}) {
  const dir = path.join(tmp, `n${++fixtureCount}`);
  fs.mkdirSync(path.join(dir, 'runner-temp'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'pulls.json'), JSON.stringify(pulls));
  fs.writeFileSync(path.join(dir, 'issues.json'), JSON.stringify(issues));
  fs.writeFileSync(path.join(dir, 'runner-temp', 'body.md'), 'REPORT | `vendor/ff` |\n');
  const r = run({ dir, sup: dir }, 'vendor-update.yml', stepId, undefined, {
    extraEnv: {
      FAKE_GH: dir, FAKE_GH_FAIL: fail || '', REPO: 'Org/repo', SERVER: 'https://github.test',
      BASE: 'main', BRANCH, DATE_STR: '2026-12-28', TITLE: wfEnv.TITLE,
    },
  });
  const log = path.join(dir, 'writes.jsonl');
  const writes = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  const readLog = path.join(dir, 'reads.txt');
  const reads = fs.existsSync(readLog) ? fs.readFileSync(readLog, 'utf8').trim().split('\n') : [];
  return { ...r, writes, reads, summary: path.join(dir, 'summary.md') };
}
const open = { number: 4, title: wfEnv.TITLE };

test('vendor-update: the first notice is an issue with the report and a link that opens the PR', () => {
  // Same title on a pull request, and another issue: neither is the notice.
  const r = notice('notice', { issues: [{ ...open, number: 3, pull_request: {} }, { number: 2, title: 'other' }] });
  assert.strictEqual(r.status, 0, r.log);
  assert.deepStrictEqual(r.writes.map((w) => `${w.method} ${w.url}`), ['POST repos/Org/repo/issues', 'PATCH repos/Org/repo/issues/7']);
  assert.strictEqual(r.writes[0].fields.title, wfEnv.TITLE);
  const { body } = r.writes[1].fields;
  assert.match(body, /REPORT/);
  const link = new URL(body.match(/\]\((https:[^)]*(?:\([^)]*\)[^)]*)*)\)\*\*/)[1]);
  assert.strictEqual(link.pathname, `/Org/repo/compare/main...${BRANCH}`);
  assert.strictEqual(link.searchParams.get('title'), 'chore(vendor): weekly submodule update 2026-12-28');
  assert.match(link.searchParams.get('body'), /^Closes #7\./);
  assert.match(fs.readFileSync(r.summary, 'utf8'), /issues\/7/);
});

test('vendor-update: a later run refreshes the same issue and points at an open PR', () => {
  const r = notice('notice', { issues: [open], pulls: [{ html_url: 'https://github.test/Org/repo/pull/9' }] });
  assert.strictEqual(r.status, 0, r.log);
  assert.deepStrictEqual(r.writes.map((w) => `${w.method} ${w.url}`), ['PATCH repos/Org/repo/issues/4', 'POST repos/Org/repo/issues/4/comments']);
  assert.match(r.writes[0].fields.body, /pull\/9/);
  // Only an open PR from this branch and open issues this workflow created count.
  assert.deepStrictEqual(r.reads, [
    `repos/Org/repo/pulls?state=open&head=Org:${BRANCH}&per_page=1`,
    'repos/Org/repo/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100',
  ]);
  assert.doesNotMatch(r.writes[0].fields.body, /compare\//);
});

test('vendor-update: a failed notice fails the step', () => {
  for (const fail of ['GET', 'POST', 'PATCH']) assert.notStrictEqual(notice('notice', { fail }).status, 0, fail);
});

test('vendor-update: the notice is closed once every pin is current', () => {
  const r = notice('close-notice', { issues: [open] });
  assert.strictEqual(r.status, 0, r.log);
  assert.strictEqual(r.writes.at(-1).fields.state, 'closed');
  assert.deepStrictEqual(notice('close-notice').writes, []);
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
