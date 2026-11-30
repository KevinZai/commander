'use strict';
// install-remote.sh pins a release exactly: a CCC_REF that is not a commit is resolved only as the tag
// refs/tags/<ref> on the repository (peeled when annotated), fetched as that exact ref and checked against it.
// A branch, or a longer ref that merely ends in the same text, is refused before anything is fetched or
// installed. `ccc --update` applies the same rule (tests/kc-cli-safety.test.js). Codex review, round 3.
//
// Every run uses a temp HOME and a local file:// upstream; the installer is a stub.
// Run: node --test tests/install-remote-pin.test.js

const assert = require('node:assert');
const { test } = require('node:test');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, chmodSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const INSTALL_REMOTE_SH = join(__dirname, '..', 'install-remote.sh');

function makeUpstream(root) {
  const up = join(root, 'up');
  mkdirSync(join(up, 'bin'), { recursive: true });
  mkdirSync(join(up, 'commander'), { recursive: true });
  const git = (dir, ...a) => {
    const r = spawnSync('git', ['-C', dir, '-c', 'user.email=t@example.com', '-c', 'user.name=t', ...a], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  git(up, 'init', '-q');
  writeFileSync(join(up, 'package.json'), '{"version":"1.0.0"}\n');
  writeFileSync(join(up, 'install.sh'), '#!/bin/bash\necho "STUB INSTALL $*"\n');
  chmodSync(join(up, 'install.sh'), 0o755);
  writeFileSync(join(up, 'bin', 'kc.js'), '//\n');
  writeFileSync(join(up, 'commander', 'engine.js'), '// 1\n');
  git(up, 'add', '-A'); git(up, 'commit', '-qm', 'one'); git(up, 'tag', '-a', 'v1.0.0', '-m', 'v1.0.0');
  writeFileSync(join(up, 'commander', 'engine.js'), '// 2\n');
  git(up, 'commit', '-qam', 'two'); git(up, 'tag', 'v1.2.0');
  writeFileSync(join(up, 'commander', 'engine.js'), '// 3 (unreleased)\n');
  git(up, 'commit', '-qam', 'three');
  git(up, 'branch', 'release-candidate');             // mutable branch: never a valid pin
  git(up, 'tag', 'evil/refs/tags/v3.0.0');             // ends in refs/tags/v3.0.0 but is not that tag
  return { url: 'file://' + up, git, rev: (r) => git(up, 'rev-parse', r + '^{commit}') };
}

function withHome(fn) {
  const home = mkdtempSync(join(tmpdir(), 'ccc-remote-pin-'));
  try { return fn(home); } finally { rmSync(home, { recursive: true, force: true }); }
}
function run(home, extra) {
  const env = { ...process.env, HOME: home, CC_NO_COLOR: '1', CC_NO_ANIMATION: '1', CI: '1', ...extra };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CCC_CONFIG_DIR;
  if (!('CCC_REF' in extra)) delete env.CCC_REF;
  return spawnSync('bash', [INSTALL_REMOTE_SH], { env, encoding: 'utf8', timeout: 120_000, input: '' });
}

test('install-remote.sh refuses a branch or a look-alike ref on a fresh install', () => {
  withHome((home) => {
    const up = makeUpstream(home);
    for (const ref of ['release-candidate', 'v3.0.0']) {
      const dir = join(home, 'fresh-' + ref.replace(/\W/g, '_'));
      const r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: ref });
      assert.notStrictEqual(r.status, 0, ref);
      assert.match(r.stdout, /is not a release tag on/, ref);
      assert.doesNotMatch(r.stdout, /STUB INSTALL/, ref);
      assert.ok(!existsSync(dir), `${ref}: nothing was cloned`);
    }
  });
});

test('install-remote.sh pins lightweight and annotated tags exactly and refuses a branch on update', () => {
  withHome((home) => {
    const up = makeUpstream(home);
    const dir = join(home, '.cc-commander');
    const head = () => up.git(dir, 'rev-parse', 'HEAD');
    let r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'v1.2.0' });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    assert.strictEqual(head(), up.rev('v1.2.0'));
    assert.match(r.stdout, /STUB INSTALL --force/);

    r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'release-candidate' });
    assert.notStrictEqual(r.status, 0);
    assert.match(r.stdout, /is not a release tag on/);
    assert.doesNotMatch(r.stdout, /STUB INSTALL/);
    assert.strictEqual(head(), up.rev('v1.2.0'), 'existing checkout unchanged');

    r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'v1.0.0' });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    assert.strictEqual(head(), up.rev('v1.0.0'), 'annotated tag peeled');

    r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: up.rev('v1.2.0') });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    assert.strictEqual(head(), up.rev('v1.2.0'), 'a full commit SHA still works');
  });
});

// M10: the script installs the release it ships with unless told otherwise, and CCC_EXPECTED_COMMIT pins the
// exact commit: a mismatch stops before checkout or install.
test('install-remote.sh defaults to its embedded release; CCC_REF=latest picks the newest tag', () => {
  const shipped = require('../package.json').version;
  const src = require('node:fs').readFileSync(INSTALL_REMOTE_SH, 'utf8');
  assert.match(src, new RegExp('^CCC_SHIPPED_REF="v' + shipped.replace(/\./g, '\\.') + '"$', 'm'));
  withHome((home) => {
    const up = makeUpstream(home);
    const dir = join(home, '.cc-commander');
    let r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir });
    assert.match(r.stdout, new RegExp('Release: v' + shipped.replace(/\./g, '\\.')));
    assert.notStrictEqual(r.status, 0, 'the fixture repo has no such tag');
    r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'latest' });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    assert.strictEqual(up.git(dir, 'rev-parse', 'HEAD'), up.rev('v1.2.0'));
  });
});

test('install-remote.sh refuses a fetched commit other than CCC_EXPECTED_COMMIT', () => {
  withHome((home) => {
    const up = makeUpstream(home);
    const dir = join(home, '.cc-commander');
    let r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'v1.2.0', CCC_EXPECTED_COMMIT: up.rev('v1.0.0') });
    assert.notStrictEqual(r.status, 0);
    assert.match(r.stdout, /CCC_EXPECTED_COMMIT/);
    assert.doesNotMatch(r.stdout, /STUB INSTALL/);
    r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'v1.2.0', CCC_EXPECTED_COMMIT: 'not-a-sha' });
    assert.notStrictEqual(r.status, 0);
    assert.match(r.stdout, /CCC_EXPECTED_COMMIT must be a full 40-character commit/);
    r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'v1.2.0', CCC_EXPECTED_COMMIT: up.rev('v1.2.0').toUpperCase() });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /STUB INSTALL/);
  });
});

// Codex #302 M10: build metadata is refused here as in scripts/bump-version.js, before anything is fetched.
test('install-remote.sh refuses a ref with build metadata or shell characters before fetching', () => {
  withHome((home) => {
    const up = makeUpstream(home);
    for (const ref of ['v1.2.0+build.1', 'v1.2.0;id', 'v1.2.0$(id)']) {
      const dir = join(home, 'fresh-' + ref.replace(/\W/g, '_'));
      const r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: ref });
      assert.notStrictEqual(r.status, 0, ref);
      assert.match(r.stdout, /CCC_REF must be a tag or commit/, ref);
      assert.ok(!existsSync(dir), `${ref}: nothing was cloned`);
    }
  });
});

// Codex #302 LOW: a pin mismatch states what did change (a new checkout dir with fetched objects) instead of
// claiming nothing was changed.
test('install-remote.sh pin mismatch says what was left behind', () => {
  withHome((home) => {
    const up = makeUpstream(home);
    const dir = join(home, '.cc-commander');
    let r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'v1.2.0', CCC_EXPECTED_COMMIT: up.rev('v1.0.0') });
    assert.notStrictEqual(r.status, 0);
    assert.doesNotMatch(r.stdout, /Nothing was changed/);
    assert.match(r.stdout, /Nothing was checked out or installed/);
    assert.match(r.stdout, /created .*\.cc-commander.* with the fetched objects only/);
    {
      r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'v1.0.0' });
      assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    }
    r = run(home, { CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'v1.2.0', CCC_EXPECTED_COMMIT: up.rev('v1.0.0') });
    assert.notStrictEqual(r.status, 0);
    assert.match(r.stdout, /Nothing was checked out or installed; .*\.cc-commander stays at its previous commit/);
    assert.strictEqual(up.git(dir, 'rev-parse', 'HEAD'), up.rev('v1.0.0'));
  });
});

// CC-2226 (ex CC-2207, L302-08): CCC_INSTALL_CLI=1 used to npm-install the Claude Code CLI globally before the pin
// checks, so a refused release still left a global package behind and the refusal said both "Nothing was ...
// installed" and "The Claude Code CLI installed above stays installed". The CLI is installed only after the
// checkout verifies.
test('install-remote.sh installs the Claude Code CLI only after the pin checks pass', () => {
  withHome((home) => {
    const up = makeUpstream(home);
    const bin = join(home, 'stubbin');
    const npmLog = join(home, 'npm-calls.log');
    mkdirSync(bin);
    spawnSync('ln', ['-s', process.execPath, join(bin, 'node')]);
    writeFileSync(join(bin, 'npm'), [
      '#!/bin/sh',
      `echo "$*" >> "${npmLog}"`,
      `printf '#!/bin/sh\\necho stub claude\\n' > "${join(bin, 'claude')}" && chmod +x "${join(bin, 'claude')}"`,
      '',
    ].join('\n'), { mode: 0o755 });
    const path = `${bin}:/usr/bin:/bin`;
    const dir = join(home, '.cc-commander');
    let r = run(home, { PATH: path, CCC_INSTALL_CLI: '1', CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'v1.2.0', CCC_EXPECTED_COMMIT: up.rev('v1.0.0') });
    assert.notStrictEqual(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /CCC_EXPECTED_COMMIT/);
    assert.ok(!existsSync(npmLog), 'npm was never run for a refused release');
    assert.doesNotMatch(r.stdout, /stays installed/);
    r = run(home, { PATH: path, CCC_INSTALL_CLI: '1', CCC_REPO_URL: up.url, CCC_INSTALL_DIR: dir, CCC_REF: 'v1.2.0', CCC_EXPECTED_COMMIT: up.rev('v1.2.0') });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    assert.ok(existsSync(npmLog), 'the CLI is installed once the checkout verifies');
    assert.match(r.stdout, /STUB INSTALL/);
  });
});

// CC-2226 (Codex deep audit M10 remainder): no shipped surface tells users to pipe the installer from `main` into
// bash (it runs whatever main holds before any tag check). They download the release-pinned script, as the
// beginner guide does, and the pinned tag tracks package.json (scripts/bump-version.js rewrites it). site/ deploys
// on merge and is tracked separately; docs/reference/ and CHANGELOG.md are historical.
test('no shipped surface pipes main/install-remote.sh to bash, and pinned installer refs match the release', () => {
  const root = join(__dirname, '..');
  const pathspecs = ['--', '.', ':!site', ':!vendor', ':!docs/reference', ':!CHANGELOG.md', ':!tests/install-remote-pin.test.js'];
  const mainPipe = spawnSync('git', ['grep', '-n', '-e', 'commander/main/install-remote.sh', ...pathspecs], { cwd: root, encoding: 'utf8' });
  assert.strictEqual(mainPipe.stdout, '', 'still pipes main:\n' + mainPipe.stdout);
  const version = require(join(root, 'package.json')).version;
  const pinned = spawnSync('git', ['grep', '-h', '-o', '-E', 'commander/v[0-9][^/ ]*/install-remote\\.sh', ...pathspecs], { cwd: root, encoding: 'utf8' });
  const refs = Array.from(new Set(pinned.stdout.split('\n').filter(Boolean)));
  assert.ok(refs.length > 0, 'the pinned form is used somewhere');
  assert.deepStrictEqual(refs, [`commander/v${version}/install-remote.sh`]);
});
