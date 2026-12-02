'use strict';

// MIT-only policy: install-remote.sh and `ccc --update` run scripts/vendor-strip-fonts.sh, which leaves no
// vendor font file (OFL demo fonts) in the checkout and fails loudly if any remain.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'vendor-strip-fonts.sh');
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' };
const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'protocol.file.allow=always', ...args], { cwd, env: gitEnv, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};

test('vendor-strip-fonts removes font files from vendor submodule checkouts', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-strip-fonts-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const up = path.join(tmp, 'up');
  fs.mkdirSync(path.join(up, 'fonts'), { recursive: true });
  fs.writeFileSync(path.join(up, 'fonts', 'Geist.woff2'), 'x');
  fs.writeFileSync(path.join(up, 'fonts', 'Mono.TTF'), 'x');
  fs.writeFileSync(path.join(up, 'SKILL.md'), 'skill');
  git(tmp, 'init', '-q', 'up');
  git(up, 'add', '.');
  git(up, 'commit', '-qm', 'i');
  const repo = path.join(tmp, 'kit');
  git(tmp, 'init', '-q', 'kit');
  git(repo, 'submodule', 'add', '-q', up, 'vendor/up');
  assert.ok(fs.existsSync(path.join(repo, 'vendor', 'up', 'fonts', 'Geist.woff2')));

  const r = spawnSync('bash', [SCRIPT, repo], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(repo, 'vendor', 'up', 'SKILL.md')), 'other files stay');
  assert.ok(!fs.existsSync(path.join(repo, 'vendor', 'up', 'fonts', 'Geist.woff2')), 'woff2 removed');
  assert.ok(!fs.existsSync(path.join(repo, 'vendor', 'up', 'fonts', 'Mono.TTF')), 'upper-case TTF removed');
});

test('vendor-strip-fonts fails loudly when a font file is left in vendor/', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-strip-fonts-left-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.mkdirSync(path.join(tmp, 'vendor', 'loose'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'vendor', 'loose', 'a.otf'), 'x'); // not a submodule: sparse checkout cannot drop it
  git(tmp, 'init', '-q');
  const r = spawnSync('bash', [SCRIPT, tmp], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /1 font file\(s\) remain under vendor\/[\s\S]*vendor\/loose\/a\.otf/);
});

test('vendor-strip-fonts handles nested submodules and paths with spaces, and leaves non-vendor submodules alone', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-strip-fonts-nested-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const mk = (name, files) => {
    const dir = path.join(tmp, name);
    git(tmp, 'init', '-q', name);
    for (const [f, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), body);
    }
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'i');
    return dir;
  };
  const inner = mk('inner', { 'deep.woff': 'x', 'README.md': 'r' });
  const outer = mk('outer', { 'a.ttf': 'x', 'keep.md': 'k' });
  git(outer, 'submodule', 'add', '-q', inner, 'sub inner');
  git(outer, 'commit', '-qm', 'nest');
  const other = mk('other', { 'site.woff2': 'x' });
  const repo = path.join(tmp, 'kit');
  git(tmp, 'init', '-q', 'kit');
  git(repo, 'submodule', 'add', '-q', outer, 'vendor/with space');
  git(repo, 'submodule', 'add', '-q', other, 'assets/other');
  git(repo, 'submodule', 'update', '--init', '--recursive');
  const nested = path.join(repo, 'vendor', 'with space', 'sub inner');
  assert.ok(fs.existsSync(path.join(nested, 'deep.woff')), 'nested font checked out before');

  const r = spawnSync('bash', [SCRIPT, repo], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(repo, 'vendor', 'with space', 'a.ttf')), 'font in spaced path removed');
  assert.ok(fs.existsSync(path.join(repo, 'vendor', 'with space', 'keep.md')));
  assert.ok(!fs.existsSync(path.join(nested, 'deep.woff')), 'nested submodule font removed');
  assert.ok(fs.existsSync(path.join(nested, 'README.md')));
  assert.ok(fs.existsSync(path.join(repo, 'assets', 'other', 'site.woff2')), 'submodule outside vendor/ untouched');
});
