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
