'use strict';

const { test, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// state.js selects its writable profile on import.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-list-'));
process.env.HOME = process.env.USERPROFILE = home;
process.env.CLAUDE_CONFIG_DIR = path.join(home, 'other');
process.env.CCC_CONFIG_DIR = path.join(home, 'selected');
const state = require('../state');
const local = state.SESSIONS_DIR;
const legacy = path.join(home, '.claude', 'commander', 'sessions');
const other = path.join(home, 'other', 'commander', 'sessions');
afterEach(() => {
  for (const dir of [local, legacy, other]) fs.rmSync(dir, { recursive: true, force: true });
});
after(() => fs.rmSync(home, { recursive: true, force: true }));

function write(dir, name, record, order) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name + '.json');
  fs.writeFileSync(file, typeof record === 'string' ? record : JSON.stringify(record));
  const time = 1700000000 + order;
  fs.utimesSync(file, time, time);
}

test('AC-1 newer cost counters cannot displace sessions at limits of 1 or 50', () => {
  const session = state.createSession({ task: 'recent build' });
  write(local, session.id, session, 1);
  for (let i = 0; i < 51; i++) {
    write(local, 'active-cost-' + i, { sessionId: String(i), toolCalls: i, estimatedCost: i / 100 }, i + 2);
  }
  assert.deepEqual(state.listSessions(1), [session]);
  const cli = path.resolve(__dirname, '../../bin/kc.js');
  const output = execFileSync(process.execPath, [cli, '--list-sessions', '--json'], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(output), [session]);
});

test('AC-2, AC-3 hook records are skipped while lane precedence and legacy IDs are preserved', () => {
  write(legacy, 'old1', { id: 'old1' }, 1);
  write(local, 'b', { id: 'b', task: 'lane copy' }, 2);
  write(legacy, 'older-format', { id: 'older-format', task: 'most recent' }, 3);
  write(legacy, 'b', { id: 'b', task: 'shadowed' }, 4);
  write(other, 'unselected', { id: 'unselected' }, 5);
  write(legacy, '2026-01-01-deadbeef', { sessionId: 'x', status: 'complete', toolCalls: 2 }, 6);
  write(local, 'active-session-x', { sessionId: 'x', status: 'active' }, 7);
  write(legacy, 'active-cost-default', { toolCalls: 9 }, 8);
  assert.deepEqual(state.listSessions(2), [
    { id: 'older-format', task: 'most recent' },
    { id: 'b', task: 'lane copy' },
  ]);
  assert.deepEqual(state.listSessions().map(s => s.id), ['older-format', 'b', 'old1']);
});

test('AC-2 malformed files do not consume slots or expose a shadowed legacy copy', () => {
  write(legacy, 'valid', { id: 'valid' }, 1);
  write(legacy, 'broken', { id: 'broken' }, 2);
  write(local, 'broken', '{', 3);
  write(local, 'null', null, 4);
  write(local, 'array', [{ id: 'array' }], 5);
  write(local, 'missing', { task: 'no id' }, 6);
  write(local, '7', { id: 7 }, 7);
  write(local, ' ', { id: ' ' }, 8);
  write(local, 'alias', { id: 'valid' }, 9);
  write(local, 'invalid-task', { id: 'invalid-task', task: {} }, 10);
  write(local, 'invalid-status', { id: 'invalid-status', status: [] }, 11);
  assert.deepEqual(state.listSessions(1), [{ id: 'valid' }]);
  assert.deepEqual(state.listSessions(), [{ id: 'valid' }]);
});

test('AC-4 default and explicit limits count only valid records', () => {
  const ids = Array.from({ length: 12 }, (_, i) => 'legacy-' + i);
  ids.forEach((id, i) => write(legacy, id, { id }, i));
  write(local, 'latest', '{', 12);
  const newest = ids.reverse();
  assert.deepEqual(state.listSessions(0), []);
  assert.deepEqual(state.listSessions(-1), []);
  assert.deepEqual(state.listSessions(1).map(s => s.id), newest.slice(0, 1));
  assert.deepEqual(state.listSessions().map(s => s.id), newest.slice(0, 10));
  assert.deepEqual(state.listSessions(20).map(s => s.id), newest);
});
