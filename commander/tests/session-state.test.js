'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// The CLI resolves its lane at module load. This test file runs in its own process.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc session '));
process.env.HOME = process.env.USERPROFILE = home;
process.env.CLAUDE_CONFIG_DIR = path.join(home, 'other');
process.env.CCC_CONFIG_DIR = path.join(home, 'active');
const state = require('../state');
const replay = require('../session-replay');
const historyPath = path.join(state.COMMANDER_DIR, 'history.json');
const history = () => JSON.parse(fs.readFileSync(historyPath, 'utf8'));
after(() => fs.rmSync(home, { recursive: true, force: true }));

test('CLI can finish a session from Desktop onboarding state without losing plugin fields', () => {
  const plugin = { onboardingCompleted: true, firstRunAt: '2026-01-01', installedVersion: '1.0.0' };
  state.saveState(plugin);
  const original = fs.readFileSync(state.STATE_PATH, 'utf8');
  assert.deepEqual(state.listProfiles(), []);
  assert.equal(state.getProfile('missing'), null);
  assert.equal(fs.readFileSync(state.STATE_PATH, 'utf8'), original, 'reading does not migrate the file');
  const session = state.createSession({ task: 'a first CLI build' });
  assert.equal(state.completeSession(session.id).outcome, 'success');
  const saved = state.loadState();
  assert.equal(saved.activeSession, null);
  assert.equal(saved.user.sessionsCompleted, 1);
  assert.equal(state.getUserLevel(saved), 'guided');
  assert.ok(!saved.firstRun, 'no new CLI onboarding prompt');
  for (const [key, value] of Object.entries(plugin)) assert.equal(saved[key], value);
});

test('a late or repeated completion preserves the current session, original outcome and one history record', () => {
  state.saveState({ user: { level: 'assisted', sessionsCompleted: 3 }, profiles: { dev: { theme: 'fire' } } });
  assert.equal(state.getUserLevel(), 'assisted');
  const first = state.createSession({ task: 'first' });
  const second = state.createSession({ task: 'second' });
  const finished = state.completeSession(first.id, 'success');
  assert.equal(state.getActiveSession()?.id, second.id);
  assert.deepEqual(state.completeSession(first.id, 'error'), finished);
  assert.equal(state.loadState().user.sessionsCompleted, 4);
  assert.equal(history().filter((row) => row.id === first.id).length, 1);
  assert.equal(state.getProfile('dev').theme, 'fire');
  state.completeSession(second.id);
  assert.equal(state.getActiveSession(), null);
  assert.equal(state.loadState().user.sessionsCompleted, 5);
});

test('a previously completed session can clear its own stale pointer without counting it again', () => {
  state.saveState({ user: null, profiles: [] });
  const session = state.createSession({ task: 'recover selection' });
  state.completeSession(session.id);
  state.updateState({ activeSession: session.id });
  state.completeSession(session.id);
  assert.equal(state.getActiveSession(), null);
  assert.equal(state.loadState().user.sessionsCompleted, 1);
  assert.equal(history().filter((row) => row.id === session.id).length, 1);
});

for (const file of [historyPath, state.STATE_PATH]) {
  test(`retry after a failed ${path.basename(file)} write finishes the original completion exactly once`, (t) => {
    state.saveState({ onboardingCompleted: true, user: { sessionsCompleted: 7, name: 'Ada' } });
    const legacy = { id: 'legacy', outcome: 'success' };
    fs.writeFileSync(historyPath, JSON.stringify([legacy]));
    const { id } = state.createSession({ task: 'interrupted' });
    const write = fs.writeFileSync;
    const fault = t.mock.method(fs, 'writeFileSync', (target, ...args) => {
      if (target === file) throw Object.assign(new Error('write denied'), { code: 'EACCES' });
      return write(target, ...args);
    });
    assert.throws(() => state.completeSession(id, 'success'), { code: 'EACCES' });
    fault.mock.restore();
    const original = state.getSession(id);
    assert.equal(original.outcome, 'success');
    assert.equal(history().filter(row => row.id === id).length, file === historyPath ? 0 : 1);
    assert.equal(state.loadState().user.sessionsCompleted, 7);

    // A different completion can land before the original callback is retried.
    const other = state.createSession({ task: 'other' });
    const otherResult = state.completeSession(other.id);
    const active = state.createSession({ task: 'still running' });
    const retried = state.completeSession(id, 'error');
    assert.deepEqual(state.completeSession(other.id, 'error'), otherResult);
    assert.deepEqual(state.completeSession(id, 'cancelled'), retried);
    assert.equal(retried.outcome, 'success');
    assert.equal(retried.endTime, original.endTime);
    assert.equal(retried.duration, original.duration);
    const rows = history();
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[0], legacy);
    assert.deepEqual(rows.filter(row => row.id === id).map(row => row.outcome), ['success']);
    const saved = state.loadState();
    assert.equal(saved.user.sessionsCompleted, 9);
    assert.equal(saved.activeSession, active.id);
    assert.equal(saved.user.name, 'Ada');
    assert.equal(saved.onboardingCompleted, true);
  });
}

test('completions saved before retry tracking keep their original count and history', () => {
  state.saveState({ user: { sessionsCompleted: 12 } });
  const { id } = state.createSession({ task: 'legacy' });
  const finished = state.updateSession(id, { status: 'completed', outcome: 'dispatched' });
  const rows = [{ id, outcome: 'dispatched' }];
  fs.writeFileSync(historyPath, JSON.stringify(rows));
  assert.deepEqual(state.completeSession(id, 'error'), finished);
  assert.deepEqual(history(), rows);
  assert.equal(state.loadState().user.sessionsCompleted, 12);
  assert.equal(state.getActiveSession(), null);
});

test('replays write only to this lane and still list older shared files, with the lane copy winning', () => {
  const legacy = path.join(home, '.claude', 'commander', 'replays');
  const own = path.join(home, 'active', 'commander', 'replays');
  fs.mkdirSync(legacy, { recursive: true });
  for (const id of ['a', 'b']) fs.writeFileSync(path.join(legacy, `replay-${id}.md`), 'old');
  assert.equal(replay.listReplays().length, 2);
  const saved = replay.saveReplay({ session: { id: 'b' }, markdown: 'new' });
  assert.equal(saved, path.join(own, 'replay-b.md'));
  assert.equal(fs.readFileSync(saved, 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(legacy, 'replay-b.md'), 'utf8'), 'old');
  assert.deepEqual(replay.listReplays().map((r) => r.path), [saved, path.join(legacy, 'replay-a.md')]);
  assert.equal(replay.listReplays(1).length, 1);
});
