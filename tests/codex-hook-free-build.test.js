'use strict';

// The hook-free Codex build (`npm run build:codex:directory`) is the variant
// for the Codex public plugin directory, which does not list plugins that
// register lifecycle hooks (CC-2228 item 4).

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const REPO_ROOT = path.resolve(__dirname, '..');
const BUILD_SCRIPT = path.join(REPO_ROOT, 'scripts', 'build-codex.js');

function build(args) {
  return spawnSync(process.execPath, [BUILD_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, BUILD_CODEX_OUT_DIR: '', BUILD_CODEX_NO_HOOKS: '' },
  });
}

test('--no-hooks build registers no lifecycle hooks', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-codex-nohooks-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const out = path.join(tmp, 'plugin');
  const result = build(['--no-hooks', '--out', out]);
  assert.equal(result.status, 0, result.stderr);

  assert.equal(fs.existsSync(path.join(out, 'hooks.json')), false, 'no hooks.json');
  const manifest = JSON.parse(fs.readFileSync(path.join(out, '.codex-plugin', 'plugin.json'), 'utf8'));
  assert.equal('hooks' in manifest, false, 'manifest has no hooks entry');
  assert.ok(!manifest.interface.capabilities.includes('hooks'), 'no hooks capability');
  assert.doesNotMatch(manifest.interface.shortDescription, /hook/i);
  // No hook declaration anywhere in the manifest, including extensions["com.openai"].
  assert.doesNotMatch(JSON.stringify(manifest), /hook/i, 'manifest mentions no hooks anywhere');
  assert.match(manifest.interface.shortDescription, /\.$/);
  assert.doesNotMatch(fs.readFileSync(path.join(out, 'AGENTS.md'), 'utf8'), /hooks\.json/);

  // Skills still find the runtime scripts they call directly.
  assert.ok(fs.existsSync(path.join(out, 'hooks')), 'hooks/ runtime scripts kept for skills');
  assert.ok(fs.readdirSync(path.join(out, 'skills')).length > 0, 'skills built');
  assert.ok(fs.existsSync(path.join(out, '.mcp.json')), 'MCP servers built');
  assert.equal(fs.readFileSync(path.join(out, 'LICENSE'), 'utf8'), fs.readFileSync(path.join(REPO_ROOT, 'LICENSE'), 'utf8'), 'MIT LICENSE shipped');

  // The build never deletes: a rebuild into its own earlier output is refused and leaves it intact.
  const again = build(['--no-hooks', '--out', out]);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already exists/);
  assert.ok(fs.existsSync(path.join(out, 'LICENSE')), 'earlier output untouched');
});

test('--no-hooks refuses to overwrite the committed Codex mirror', () => {
  const result = build(['--no-hooks']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /needs its own --out directory/);
});

test('--no-hooks refuses the committed mirror reached through a symlinked parent', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-codex-nohooks-link-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const link = path.join(tmp, 'commander-link');
  fs.symlinkSync(path.join(REPO_ROOT, 'commander'), link, 'dir');
  const result = build(['--no-hooks', '--out', path.join(link, 'cowork-plugin-codex')]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /needs its own --out directory/);
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'commander', 'cowork-plugin-codex', 'hooks.json')), 'mirror untouched');
});

test('--no-hooks refuses an --out that already holds anything', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-codex-nohooks-foreign-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const clone = path.join(tmp, 'clone');
  fs.mkdirSync(path.join(clone, '.git'), { recursive: true });
  fs.writeFileSync(path.join(clone, 'unpushed.txt'), 'work');
  const r1 = build(['--no-hooks', '--out', clone]);
  assert.notEqual(r1.status, 0);
  assert.match(r1.stderr, /already exists/);
  assert.ok(fs.existsSync(path.join(clone, 'unpushed.txt')), 'clone untouched');

  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  fs.writeFileSync(path.join(plain, 'notes.md'), 'mine');
  const r2 = build(['--no-hooks', '--out', plain]);
  assert.notEqual(r2.status, 0);
  assert.ok(fs.existsSync(path.join(plain, 'notes.md')), 'foreign dir untouched');

  // An existing directory is refused even when it is empty: the build only writes into one it creates.
  const empty = path.join(tmp, 'empty');
  fs.mkdirSync(empty);
  const r3 = build(['--no-hooks', '--out', empty]);
  assert.notEqual(r3.status, 0);
  assert.match(r3.stderr, /already exists/);
  assert.deepEqual(fs.readdirSync(empty), [], 'empty dir left empty');
});

test('--no-hooks refuses the plugin source, the adapter, the repo root and its ancestors', () => {
  // Unique, not-yet-existing paths inside the source and the adapter. The test deletes nothing; a regressed guard
  // would leave a directory behind and fail the existence checks below.
  const tag = `__ccc_test_out_${process.pid}_${Date.now()}`;
  const inSource = path.join(REPO_ROOT, 'commander', 'cowork-plugin', tag);
  const inAdapter = path.join(REPO_ROOT, 'commander', 'adapters', 'codex', tag);
  // Joined by hand: path.join would fold the "..name/.." pair away before the builder sees it.
  const viaDotDot = [REPO_ROOT, 'commander', 'cowork-plugin', '..' + tag.slice(2), '..', 'cowork-plugin', tag].join(path.sep);
  assert.ok(viaDotDot.includes(`${path.sep}..${path.sep}`), 'the raw path keeps its ".." component');
  for (const out of [inSource, inAdapter, viaDotDot, REPO_ROOT, path.dirname(REPO_ROOT), path.parse(REPO_ROOT).root]) {
    const r = build(['--no-hooks', '--out', out]);
    assert.notEqual(r.status, 0, out);
    assert.match(r.stderr, /needs its own --out directory/, out);
  }
  assert.equal(fs.existsSync(inSource), false, 'nothing written into the source');
  assert.equal(fs.existsSync(inAdapter), false, 'nothing written into the adapter');
});

test('--no-hooks refuses a "..name" directory inside the plugin source', () => {
  const tag = `..ccc_test_out_${process.pid}_${Date.now()}`;
  const out = path.join(REPO_ROOT, 'commander', 'cowork-plugin', tag);
  const r = build(['--no-hooks', '--out', out]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /needs its own --out directory/);
  assert.equal(fs.existsSync(out), false);
});
