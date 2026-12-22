'use strict';

// scripts/retired-vendor-notice.sh (run by install.sh) names a vendor folder a release dropped that git left on
// disk. It only reports: it deletes nothing and prints no shell command.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'retired-vendor-notice.sh');
const run = (kit) => spawnSync('bash', [SCRIPT, kit], { encoding: 'utf8' });

function kit(t, gitmodules) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc kit $HOME '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  if (gitmodules !== null) fs.writeFileSync(path.join(dir, '.gitmodules'), gitmodules);
  for (const v of ['mengto-skills', 'gstack', 'ui-ux-pro-max-skill', 'rtk']) {
    fs.mkdirSync(path.join(dir, 'vendor', v), { recursive: true });
    fs.writeFileSync(path.join(dir, 'vendor', v, 'a.woff2'), 'x');
  }
  return dir;
}

const MODULES = '[submodule "vendor/gstack"]\n\tpath = vendor/gstack\n[submodule "vendor/ui-ux-pro-max-skill"]\n\tpath = vendor/ui-ux-pro-max-skill\n';

test('names only unregistered retired vendor folders, prints the path literally, deletes nothing', (t) => {
  const dir = kit(t, MODULES);
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /vendor\/mengto-skills is left over/);
  assert.ok(r.stdout.includes(path.join(dir, 'vendor', 'mengto-skills')), 'path printed as is, $HOME not expanded');
  assert.match(r.stdout, /vendor\/rtk is left over/);
  assert.doesNotMatch(r.stdout, /ui-ux-pro-max-skill is left over/, 'still registered: not named');
  assert.doesNotMatch(r.stdout, /gstack/);
  assert.doesNotMatch(r.stdout, /rm -rf/);
  assert.ok(fs.existsSync(path.join(dir, 'vendor', 'mengto-skills', 'a.woff2')), 'nothing deleted');
});

test('a retired folder registered under any submodule name is not named', (t) => {
  for (const name of ['design', 'design assets']) {
    const r = run(kit(t, `[submodule "${name}"]\n\tpath = vendor/mengto-skills\n`));
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /mengto-skills is left over/, name);
    assert.match(r.stdout, /ui-ux-pro-max-skill is left over/, name);
  }
});

test('a path value with a newline does not hide a real leftover', (t) => {
  const r = run(kit(t, '[submodule "a"]\n\tpath = "vendor/gstack\\nvendor/mengto-skills"\n'));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /mengto-skills is left over/);
});

test('a kit path with a control character is never printed', (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-cr-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const dir = path.join(parent, 'kit\r');
  fs.mkdirSync(path.join(dir, 'vendor', 'mengto-skills'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.gitmodules'), MODULES);
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /vendor\/mengto-skills is left over/);
  assert.ok(!r.stdout.includes(parent), 'no path printed');
  assert.match(r.stdout, /inside your CC Commander folder/);
});

test('stays quiet without a readable .gitmodules or when vendor/ is a symlink', (t) => {
  const none = run(kit(t, null));
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout, '');
  const real = kit(t, MODULES);
  const linked = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-kit-link-'));
  t.after(() => fs.rmSync(linked, { recursive: true, force: true }));
  fs.copyFileSync(path.join(real, '.gitmodules'), path.join(linked, '.gitmodules'));
  fs.symlinkSync(path.join(real, 'vendor'), path.join(linked, 'vendor'), 'dir');
  const r = run(linked);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});

test('install.sh runs the notice', () => {
  const sh = fs.readFileSync(path.resolve(__dirname, '..', 'install.sh'), 'utf8');
  assert.match(sh, /scripts\/retired-vendor-notice\.sh" "\$SCRIPT_DIR"/);
  const files = require('../package.json').files;
  assert.ok(files.includes('scripts/retired-vendor-notice.sh'), 'the npm package ships the notice');
});
