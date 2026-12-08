'use strict';

// /ccc-beginner progress script (scripts/beginner.mjs): state round-trip,
// input validation, local detection that counts but never echoes contents,
// and the ReadyIQ lesson links the wizard prints (kept in SKILL.md).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'cowork-plugin', 'scripts', 'beginner.mjs');
const SKILL = path.join(__dirname, '..', 'cowork-plugin', 'skills', 'ccc-beginner', 'SKILL.md');
const libP = import(SCRIPT);

const homes = [];
test.after(() => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });

function sandbox() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-beginner-'));
  homes.push(home);
  return { HOME: home, USERPROFILE: home, PATH: process.env.PATH };
}

test('fresh home: nothing done, next is step 1, six steps', async () => {
  const lib = await libP;
  const env = sandbox();
  const s = lib.status({ env, cwd: env.HOME, claudeVersion: null });
  assert.strictEqual(s.total, 6);
  assert.strictEqual(s.completed, 0);
  assert.strictEqual(s.next, 1);
  assert.deepStrictEqual(s.steps.map((x) => x.n), [1, 2, 3, 4, 5, 6]);
  assert.ok(s.steps.every((x) => x.seen === false || x.seen === null));
});

test('markDone is idempotent and sorted; reset clears it', async () => {
  const lib = await libP;
  const env = sandbox();
  lib.markDone(2, { env });
  lib.markDone(1, { env });
  assert.deepStrictEqual(lib.markDone('2', { env }), [1, 2]);
  assert.strictEqual(lib.status({ env, cwd: env.HOME, claudeVersion: null }).next, 3);
  lib.reset({ env });
  assert.deepStrictEqual(lib.readState({ env }).completed, []);
});

test('markDone rejects anything but 1-6', async () => {
  const lib = await libP;
  const env = sandbox();
  for (const bad of [0, 7, 'x', 1.5, undefined, '0x4', '1e0', ' 3 ', '2.0']) {
    assert.throws(() => lib.markDone(bad, { env }), /1 to 6/);
  }
});

test('corrupt or hostile state degrades to empty, out-of-range steps dropped', async () => {
  const lib = await libP;
  const env = sandbox();
  const dir = path.join(env.HOME, '.claude', 'commander');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'beginner.json'), '{"completed":[3,99,-1,"4",3]}');
  assert.deepStrictEqual(lib.readState({ env }).completed, [3]);
  fs.writeFileSync(path.join(dir, 'beginner.json'), 'not json');
  assert.deepStrictEqual(lib.readState({ env }).completed, []);
});

test('detect sees CLAUDE.md sections, skills, agents and MCP names without leaking contents', async () => {
  const lib = await libP;
  const env = sandbox();
  const c = path.join(env.HOME, '.claude');
  fs.mkdirSync(path.join(c, 'skills', 'weekly-report'), { recursive: true });
  fs.writeFileSync(path.join(c, 'skills', 'weekly-report', 'SKILL.md'), '---\nname: weekly-report\n---\n');
  fs.mkdirSync(path.join(c, 'skills', 'empty-dir'), { recursive: true });
  fs.mkdirSync(path.join(c, 'agents'), { recursive: true });
  fs.writeFileSync(path.join(c, 'agents', 'builder.md'), 'x');
  fs.writeFileSync(path.join(c, 'CLAUDE.md'), '## Role\nSECRET-ROLE\n## Voice\nshort\n');
  fs.writeFileSync(path.join(env.HOME, '.claude.json'), JSON.stringify({ mcpServers: { notion: { env: { NOTE: 'canary-never-printed' } } } }));
  const d = lib.detect({ env, cwd: env.HOME, claudeVersion: '9.9.9' });
  assert.strictEqual(d[1].seen, true);
  assert.strictEqual(d[2].seen, true);
  assert.match(d[2].detail, /2\/4 sections: Role, Voice/);
  assert.strictEqual(d[3].seen, true);
  assert.strictEqual(d[4].seen, true);
  assert.match(d[4].detail, /^1 /);
  assert.strictEqual(d[5].seen, true);
  assert.strictEqual(d[6].seen, null);
  const out = JSON.stringify(d);
  assert.ok(!out.includes('canary-never-printed') && !out.includes('SECRET-ROLE'));
});

test('SKILL.md links each of the six steps to an https readyiq.ai lesson', () => {
  const md = fs.readFileSync(SKILL, 'utf8');
  for (let n = 1; n <= 6; n++) {
    const row = new RegExp(`^\\| ${n} \\| https://www\\.readyiq\\.ai/learn/modules/[a-z0-9-]+/[a-z0-9-]+(?: \\([^|]+\\))? \\|$`, 'm');
    assert.match(md, row, `step ${n}`);
  }
  assert.match(md, /^\| Certificate \| https:\/\/www\.readyiq\.ai\//m);
});

test('script names no network host', () => {
  assert.doesNotMatch(fs.readFileSync(SCRIPT, 'utf8'), /https?:\/\//);
});

test('CLI: done/status/reset print one JSON line; bad input exits 1', () => {
  const env = sandbox();
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { env, encoding: 'utf8' });
  const d = run('done', '4');
  assert.strictEqual(d.status, 0);
  assert.deepStrictEqual(JSON.parse(d.stdout).completed, [4]);
  const s = JSON.parse(run('status').stdout);
  assert.strictEqual(s.ok, true);
  assert.strictEqual(s.next, 1);
  const bad = run('done', '9');
  assert.strictEqual(bad.status, 1);
  assert.strictEqual(JSON.parse(bad.stdout).ok, false);
  assert.deepStrictEqual(JSON.parse(run('reset').stdout).completed, []);
});

test('reset ignores a missing state file but reports other failures', async () => {
  const lib = await libP;
  const env = sandbox();
  assert.doesNotThrow(() => lib.reset({ env }));
  lib.markDone(1, { env });
  const p = lib.statePath(env);
  fs.rmSync(p);
  fs.mkdirSync(p); // a directory where the state file should be: rmSync fails with a non-ENOENT code
  assert.throws(() => lib.reset({ env }));
  fs.rmdirSync(p);
});
