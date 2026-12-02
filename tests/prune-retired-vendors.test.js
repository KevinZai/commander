'use strict';

// An upgrade that drops a vendor submodule can leave its old folder on disk; scripts/prune-retired-vendors.js
// removes only the named retired vendors, and only when .gitmodules no longer lists them.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'prune-retired-vendors.js');

test('prune-retired-vendors removes leftover retired vendor checkouts and nothing else', (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-prune-vendors-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const mk = (rel) => { fs.mkdirSync(path.join(repo, rel), { recursive: true }); fs.writeFileSync(path.join(repo, rel, 'f.woff2'), 'x'); };
  fs.writeFileSync(path.join(repo, '.gitmodules'), '[submodule "vendor/ui-ux-pro-max-skill"]\n\tpath = vendor/ui-ux-pro-max-skill\n\turl = https://example.test/u.git\n');
  mk('vendor/mengto-skills/demo');             // retired and unregistered: removed
  mk('.git/modules/vendor/mengto-skills');     // its module copy: removed
  mk('vendor/ui-ux-pro-max-skill');            // retired name but still registered: kept
  mk('vendor/gstack');                         // not retired: kept
  const outside = path.join(repo, 'outside');
  mk('outside');
  fs.symlinkSync(outside, path.join(repo, 'vendor', 'claude-code-ultimate-guide'), 'dir'); // symlink: left alone

  const r = spawnSync(process.execPath, [SCRIPT, repo], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /vendor\/mengto-skills/);
  assert.equal(fs.existsSync(path.join(repo, 'vendor', 'mengto-skills')), false);
  assert.equal(fs.existsSync(path.join(repo, '.git', 'modules', 'vendor', 'mengto-skills')), false);
  assert.ok(fs.existsSync(path.join(repo, 'vendor', 'ui-ux-pro-max-skill', 'f.woff2')));
  assert.ok(fs.existsSync(path.join(repo, 'vendor', 'gstack', 'f.woff2')));
  assert.ok(fs.lstatSync(path.join(repo, 'vendor', 'claude-code-ultimate-guide')).isSymbolicLink());
  assert.ok(fs.existsSync(path.join(outside, 'f.woff2')), 'symlink target untouched');
});

test('prune-retired-vendors cleans the folder git leaves behind after an update drops the submodule', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-prune-vendors-git-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' };
  const git = (cwd, ...a) => { const r = spawnSync('git', ['-c', 'protocol.file.allow=always', ...a], { cwd, env, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  const up = path.join(tmp, 'up');
  git(tmp, 'init', '-q', 'up'); fs.writeFileSync(path.join(up, 'a.woff2'), 'x'); git(up, 'add', '.'); git(up, 'commit', '-qm', 'i');
  const origin = path.join(tmp, 'origin');
  git(tmp, 'init', '-q', 'origin');
  git(origin, 'submodule', 'add', '-q', up, 'vendor/mengto-skills'); git(origin, 'commit', '-qm', 'add');
  const user = path.join(tmp, 'user');
  git(tmp, 'clone', '-q', '--recurse-submodules', origin, 'user');
  assert.ok(fs.existsSync(path.join(user, 'vendor', 'mengto-skills', 'a.woff2')));
  fs.writeFileSync(path.join(user, 'vendor', 'mengto-skills', 'untracked.txt'), 'u'); // makes git keep the folder
  git(origin, 'rm', '-q', 'vendor/mengto-skills'); git(origin, 'commit', '-qm', 'drop');
  git(user, 'pull', '-q', '--ff-only', '--recurse-submodules');
  assert.ok(fs.existsSync(path.join(user, 'vendor', 'mengto-skills', 'a.woff2')), 'git left the dropped vendor on disk');

  const r = spawnSync(process.execPath, [SCRIPT, user], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.existsSync(path.join(user, 'vendor', 'mengto-skills')), false, 'leftover checkout removed');
  assert.equal(fs.existsSync(path.join(user, '.git', 'modules', 'vendor', 'mengto-skills')), false, 'module copy removed');
});
