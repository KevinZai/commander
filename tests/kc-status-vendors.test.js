'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function vendorsReported(t, gitmodules) {
  const kit = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc status-'));
  t.after(() => fs.rmSync(kit, { recursive: true, force: true }));
  for (const dir of ['bin', 'commander', 'lib', 'skills']) {
    fs.cpSync(path.join(ROOT, dir), path.join(kit, dir), { recursive: true });
  }
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(kit, 'package.json'));
  for (const name of ['kept', 'removed']) fs.mkdirSync(path.join(kit, 'vendor', name), { recursive: true });
  if (gitmodules) fs.writeFileSync(path.join(kit, '.gitmodules'), gitmodules);
  const env = { ...process.env, HOME: kit, CLAUDE_CONFIG_DIR: path.join(kit, '.claude'), NODE_PATH: path.join(ROOT, 'node_modules') };
  const out = execFileSync(process.execPath, [path.join(kit, 'bin', 'kc.js'), '--status'], { encoding: 'utf8', env });
  return JSON.parse(out).vendors;
}

test('--status does not count a removed vendor left on disk', (t) => {
  assert.strictEqual(vendorsReported(t, '[submodule "vendor/kept"]\n\tpath = vendor/kept\n'), 1);
});

test('--status counts every vendor folder when .gitmodules is missing', (t) => {
  assert.strictEqual(vendorsReported(t, null), 2);
});
