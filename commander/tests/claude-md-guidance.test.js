'use strict';

// What Commander writes into a user's CLAUDE.md: docs/PROMPT-STANDARD.md section 0.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const section = (text, name) => {
  const start = text.indexOf(`## ${name}\n`);
  assert.notEqual(start, -1, `missing section: ${name}`);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end === -1 ? undefined : end).trim();
};
const tmp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-md-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('the CLAUDE.md template is under 200 lines and passes prompt-lint', () => {
  assert.ok(read('CLAUDE.md.template').split('\n').length < 200);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/prompt-lint.js'), path.join(ROOT, 'CLAUDE.md.template')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('/ccc-adopt writes the same rules as the template', () => {
  const adopt = read('commander/cowork-plugin/skills/ccc-adopt/SKILL.md').replace(/^ {1,4}/gm, '');
  const template = read('CLAUDE.md.template');
  for (const name of ['Working rules', 'Orchestrator and executor']) {
    assert.ok(adopt.includes(section(template, name)), `${name} differs`);
  }
});

test('claude-md-staleness reports missing, long and old files only', (t) => {
  const { checkStaleness } = require(path.join(ROOT, 'hooks/claude-md-staleness.js'));
  const dir = tmp(t);
  const file = path.join(dir, 'CLAUDE.md');
  assert.match(checkStaleness(file).issues[0], /not found/);

  fs.writeFileSync(file, '# Mine\n');
  assert.equal(checkStaleness(file).stale, false);
  assert.match(checkStaleness(file, Date.now() + 40 * 86400000).issues[0], /days old/);

  fs.writeFileSync(file, 'x\n'.repeat(200));
  assert.equal(checkStaleness(file).stale, false);
  fs.writeFileSync(file, 'x\n'.repeat(201));
  assert.match(checkStaleness(file).issues[0], /201 lines/);

  const run = spawnSync(process.execPath, [path.join(ROOT, 'hooks/claude-md-staleness.js')], { encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: dir } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /\/doctor prompt-audit/);
  assert.equal(checkStaleness(dir).stale, true, 'a directory is not a CLAUDE.md');
  const loop = path.join(dir, 'loop');
  if (process.platform !== 'win32') {
    fs.symlinkSync(loop, loop);
    assert.match(checkStaleness(loop).issues[0], /not found/);
  }
  const { readFileSync } = fs;
  t.after(() => { fs.readFileSync = readFileSync; });
  fs.readFileSync = () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); };
  assert.match(checkStaleness(file).issues[0], /could not be read \(EACCES\)/);
});

test('/ccc-tuneup never recommends a thinking budget and accepts unset effort', { skip: process.platform === 'win32' }, (t) => {
  const home = tmp(t);
  fs.mkdirSync(path.join(home, '.claude'));
  const probe = path.join(ROOT, 'commander/cowork-plugin/skills/ccc-tuneup/lib/tuneup-probes.sh');
  const costs = (settings) => {
    fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify(settings));
    const env = { ...process.env, HOME: home };
    delete env.CLAUDE_CONFIG_DIR;
    const r = spawnSync('bash', [probe], { encoding: 'utf8', env, cwd: home });
    assert.doesNotMatch(r.stderr, /line \d+:/, 'the shell runs nothing from inside the node -e string');
    return Object.fromEntries([...r.stdout.matchAll(/^COST_(\w+)=(.*)$/gm)].map((m) => [m[1], m[2]]));
  };
  const clean = costs({});
  assert.match(clean.MAX_THINKING_TOKENS, /\|unset\|ok$/);
  assert.match(clean.effortLevel, /\|unset\|ok$/);
  assert.match(costs({ env: { MAX_THINKING_TOKENS: '' } }).MAX_THINKING_TOKENS, /\|ok$/);
  const old = costs({ effortLevel: 'xhigh', env: { MAX_THINKING_TOKENS: '10000' } });
  assert.match(old.MAX_THINKING_TOKENS, /^10000\|unset .*\|suboptimal$/);
  assert.match(old.effortLevel, /^xhigh\|unset .*\|suboptimal$/, 'user settings ignore the top-level key on current models');
  const saved = costs({ modelSettings: { 'claude-opus-5-6': { effortLevel: 'xhigh' }, 'claude-sonnet-5-6': { effortLevel: 'medium' } } });
  assert.match(saved.effortLevel, /^xhigh for claude-opus-5-6\|medium .*\|suboptimal$/);
  const both = costs({ effortLevel: 'low', modelSettings: { 'claude-opus-5-6': { effortLevel: 'xhigh' } } });
  assert.match(both.effortLevel, /^xhigh for claude-opus-5-6; top-level low\|medium .*unset the top-level key.*\|suboptimal$/);
  assert.match(costs({ modelSettings: { 'claude-opus-5-6': { effortLevel: 'high' } } }).effortLevel, /\|ok$/);
});
