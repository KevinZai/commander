'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function makeKit(t, gitmodules) {
  const kit = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc status-'));
  t.after(() => fs.rmSync(kit, { recursive: true, force: true }));
  for (const dir of ['bin', 'commander', 'lib', 'skills']) {
    fs.cpSync(path.join(ROOT, dir), path.join(kit, dir), { recursive: true });
  }
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(kit, 'package.json'));
  for (const name of ['kept', 'removed']) fs.mkdirSync(path.join(kit, 'vendor', name), { recursive: true });
  fs.writeFileSync(path.join(kit, 'vendor', 'LICENSE'), 'Each package has its own license.\n');
  if (gitmodules) fs.writeFileSync(path.join(kit, '.gitmodules'), gitmodules);
  const env = { ...process.env, HOME: kit, CLAUDE_CONFIG_DIR: path.join(kit, '.claude'), NODE_PATH: path.join(ROOT, 'node_modules') };
  return (args) => execFileSync(process.execPath, args.map((a) => a.replace('<kit>', kit)), { encoding: 'utf8', env });
}

function vendorsReported(t, gitmodules) {
  return JSON.parse(makeKit(t, gitmodules)([path.join('<kit>', 'bin', 'kc.js'), '--status'])).vendors;
}

// Draws the interactive main menu once and returns the vendor count handed to the cockpit panel.
const MENU_PROBE = `
  const path = require('node:path');
  const dir = path.join(process.argv[1], 'commander');
  const cockpit = require(path.join(dir, 'cockpit.js'));
  const Engine = require(path.join(dir, 'engine.js'));
  cockpit.renderCockpitStatus = (data) => {
    process.stdout.write('\\nVENDORS=' + data.vendorCount + '\\n');
    process.exit(0);
  };
  const engine = new Engine();
  engine.running = true;
  engine.runAdventure('main-menu');
`;

function vendorsInMenu(t, gitmodules) {
  const out = makeKit(t, gitmodules)(['-e', MENU_PROBE, '<kit>']);
  return Number(/^VENDORS=(\d+)$/m.exec(out)[1]);
}

test('--status does not count a removed vendor left on disk', (t) => {
  assert.strictEqual(vendorsReported(t, '[submodule "vendor/kept"]\n\tpath = vendor/kept\n'), 1);
});

test('--status counts every vendor folder when .gitmodules is missing', (t) => {
  assert.strictEqual(vendorsReported(t, null), 2);
});

test('the interactive menu shows the registered vendor count, without vendor/LICENSE or a removed vendor', (t) => {
  assert.strictEqual(vendorsInMenu(t, '[submodule "vendor/kept"]\n\tpath = vendor/kept\n'), 1);
});

test('the interactive menu counts every vendor folder, not vendor/LICENSE, when .gitmodules is missing', (t) => {
  assert.strictEqual(vendorsInMenu(t, null), 2);
});
