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

function historyBackups() {
  return fs.readdirSync(state.COMMANDER_DIR)
    .filter(name => name.startsWith('history.json.corrupt-'))
    .map(name => path.join(state.COMMANDER_DIR, name));
}

for (const [kind, contents] of [
  ['truncated', '[{"id":"x","task":"t"'],
  ['object', '{"rows":[]}'],
  ['null', 'null'],
]) {
  test(`${kind} history is backed up once and consecutive completions keep their first outcomes`, () => {
    state.saveState({ onboardingCompleted: true });
    fs.writeFileSync(historyPath, contents);
    const before = new Set(historyBackups());
    const first = state.createSession({ task: 'first' });
    const finished = state.completeSession(first.id, 'success');
    assert.deepEqual(state.completeSession(first.id, 'error'), finished);
    assert.equal(state.loadState().user.sessionsCompleted, 1);
    assert.equal(state.loadState().activeSession, null);

    const second = state.createSession({ task: 'second' });
    state.completeSession(second.id, 'dispatched');
    assert.deepEqual(history().map(row => [row.id, row.outcome]), [
      [first.id, 'success'], [second.id, 'dispatched'],
    ]);
    assert.equal(state.loadState().user.sessionsCompleted, 2);
    assert.equal(state.loadState().activeSession, null);
    const backups = historyBackups().filter(file => !before.has(file));
    assert.equal(backups.length, 1);
    assert.deepEqual(fs.readFileSync(backups[0]), Buffer.from(contents));
  });
}

test('corrupt fallback history stays untouched while the lane starts its own history', () => {
  const legacy = path.join(home, '.claude', 'commander');
  const file = path.join(legacy, 'history.json');
  fs.mkdirSync(legacy, { recursive: true });
  fs.writeFileSync(file, '[{"id":');
  const original = fs.statSync(file);
  fs.rmSync(historyPath, { force: true });
  state.saveState({ onboardingCompleted: true });
  const { id } = state.createSession({ task: 'new lane' });
  state.completeSession(id);
  state.completeSession(id, 'error');
  assert.deepEqual(history().map(row => row.id), [id]);
  assert.equal(state.loadState().user.sessionsCompleted, 1);
  assert.deepEqual(fs.readdirSync(legacy), ['history.json']);
  assert.equal(fs.readFileSync(file, 'utf8'), '[{"id":');
  assert.equal(fs.statSync(file).mtimeMs, original.mtimeMs);
});

// Use real permissions alongside the portable write-fault tests above.
for (const [stage, target, mode] of [
  ['history read', historyPath, 0o200],
  ['backup', state.COMMANDER_DIR, 0o500],
  ['history write', historyPath, 0o400],
  ['state write', state.STATE_PATH, 0o400],
]) {
  test(`denied ${stage} during history recovery surfaces and can be retried`, {
    skip: process.platform === 'win32' || process.geteuid?.() === 0,
  }, () => {
    state.saveState({ onboardingCompleted: true, user: { sessionsCompleted: 7 } });
    const { id } = state.createSession({ task: stage });
    // Truncated mid-character. A UTF-8 round trip would change the backup.
    const bytes = Buffer.concat([Buffer.from(`[{"task":"${stage}`), Buffer.from([0xe2, 0x82])]);
    fs.writeFileSync(historyPath, bytes);
    const before = new Set(historyBackups());
    const originalMode = fs.statSync(target).mode & 0o777;
    fs.chmodSync(target, mode);
    try {
      assert.throws(() => state.completeSession(id, 'success'), { code: 'EACCES' });
    } finally {
      fs.chmodSync(target, originalMode);
    }
    if (target !== state.STATE_PATH) assert.deepEqual(fs.readFileSync(historyPath), bytes);
    assert.equal(state.loadState().user.sessionsCompleted, 7);
    assert.equal(state.loadState().activeSession, id);
    const original = state.getSession(id);
    assert.equal(original.outcome, 'success');
    assert.deepEqual(state.completeSession(id, 'error'), original);
    assert.deepEqual(state.completeSession(id, 'cancelled'), original);
    assert.deepEqual(history().map(row => [row.id, row.outcome]), [[id, 'success']]);
    assert.equal(state.loadState().user.sessionsCompleted, 8);
    assert.equal(state.loadState().activeSession, null);
    const backups = historyBackups().filter(file => !before.has(file));
    assert.equal(backups.length, 1);
    assert.deepEqual(fs.readFileSync(backups[0]), bytes);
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
