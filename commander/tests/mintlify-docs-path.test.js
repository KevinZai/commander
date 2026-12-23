'use strict';

// #209: Mintlify's docs.json lives at mintlify-docs/docs.json, not at the
// repo root or docs/. The vendored Mintlify skill told agents to "Read
// docs.json in the project root", and the .claude/launch.json preview ran
// `mintlify dev` from the repo root, so both missed the real config.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SKILL_COPIES = [
  path.join(ROOT, '.agents', 'skills', 'mintlify', 'SKILL.md'),
  path.join(ROOT, 'skills', 'mintlify', 'SKILL.md'),
];

test('docs.json lives in mintlify-docs/, not the repo root or docs/', function () {
  assert.ok(fs.existsSync(path.join(ROOT, 'mintlify-docs', 'docs.json')), 'mintlify-docs/docs.json must exist');
  assert.ok(!fs.existsSync(path.join(ROOT, 'docs.json')), 'no docs.json at the repo root');
  assert.ok(!fs.existsSync(path.join(ROOT, 'docs', 'docs.json')), 'no docs.json in docs/');
  JSON.parse(fs.readFileSync(path.join(ROOT, 'mintlify-docs', 'docs.json'), 'utf8'));
});

test('Mintlify skill points at mintlify-docs/docs.json', function () {
  for (const p of SKILL_COPIES) {
    if (!fs.existsSync(p)) continue;
    const s = fs.readFileSync(p, 'utf8');
    const rel = path.relative(ROOT, p);
    assert.ok(!/docs\.json` in the project root/.test(s), rel + ' must not say docs.json is in the project root');
    assert.ok(s.includes('mintlify-docs/docs.json'), rel + ' must name mintlify-docs/docs.json');
  }
});

test('.claude/launch.json Mintlify preview runs from mintlify-docs/', function () {
  const p = path.join(ROOT, '.claude', 'launch.json');
  if (!fs.existsSync(p)) return;
  const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
  const entries = (cfg.configurations || []).filter(function (c) {
    return /mintlify/i.test(c.name || '') || (c.runtimeArgs || []).join(' ').includes('mintlify');
  });
  assert.ok(entries.length > 0, 'expected a Mintlify preview entry');
  for (const c of entries) {
    const cmd = [c.runtimeExecutable].concat(c.runtimeArgs || []).join(' ');
    assert.ok(cmd.includes('mintlify-docs') || (c.cwd || '').includes('mintlify-docs'), c.name + ' must run from mintlify-docs/: ' + cmd);
  }
});

test('.claude/launch.json entries do not need a POSIX shell (Windows)', function () {
  const p = path.join(ROOT, '.claude', 'launch.json');
  if (!fs.existsSync(p)) return;
  const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const c of cfg.configurations || []) {
    const exe = path.basename(String(c.runtimeExecutable || '')).toLowerCase();
    assert.ok(!['sh', 'bash', 'zsh', 'cmd', 'cmd.exe'].includes(exe), c.name + ' must not run through ' + exe + ' (not portable across macOS/Linux/Windows); use cwd instead');
    const args = (c.runtimeArgs || []).join(' ');
    assert.ok(!/&&|\bcd\s/.test(args), c.name + ' must not chain shell commands in runtimeArgs: ' + args);
  }
});

const DOCS = path.join(ROOT, 'mintlify-docs');

test('no docs page uses \\" inside a JSX attribute (MDX cannot parse it)', function () {
  const pages = fs.readdirSync(DOCS, { recursive: true }).filter(function (f) { return String(f).endsWith('.mdx'); });
  assert.ok(pages.length > 0, 'expected docs pages');
  for (const f of pages) {
    const s = fs.readFileSync(path.join(DOCS, String(f)), 'utf8').replace(/^```[\s\S]*?^```/gm, '');
    assert.doesNotMatch(s, /<[A-Z]\w*[^>\n]*="[^"\n]*\\"/, f + ' has \\" inside a JSX attribute; use single quotes around the value');
  }
});

test('docs redirects start at retired addresses and end at real pages', function () {
  const cfg = JSON.parse(fs.readFileSync(path.join(DOCS, 'docs.json'), 'utf8'));
  const page = function (url) { return path.join(DOCS, url.split('#')[0] + '.mdx'); };
  const sources = (cfg.redirects || []).map(function (r) { return r.source; });
  assert.ok(sources.length > 0, 'expected redirects');
  assert.strictEqual(new Set(sources).size, sources.length, 'each source appears once');
  for (const r of cfg.redirects) {
    assert.ok(!fs.existsSync(page(r.source)), r.source + ' is a live page, so its redirect would hide it');
    assert.ok(fs.existsSync(page(r.destination)), r.source + ' redirects to a missing page: ' + r.destination);
  }
});
