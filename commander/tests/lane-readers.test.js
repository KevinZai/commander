'use strict';

// The console's Usage, Safety and History readers, the suggestions feed and the
// top-skills list pick their profile with the Mission Control rule
// (activityStateDir): generated files in <lane>/commander must not hide legacy
// activity, and a lane with activity of its own is read alone.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const NOW = Date.parse('2026-07-28T12:00:00.000Z');
const TS = '2026-07-28T11:00:00.000Z';
const DATE = '2026-07-28';
const METRICS = 'mission-control/metrics.jsonl';
const SUGGESTIONS = 'mission-control/suggestions.jsonl';
const GATE = 'analytics/permission-gate.jsonl';
const noCcusage = async () => '[]';

const lib = (name) => import(`../cowork-plugin/lib/${name}.js`);
const savings = (savedUsd) => ({ days: { [DATE]: { savedUsd, dispatches: 1 } } });
const metricsRow = (costUsd, date = DATE) => ({ date, source_app: 'claude-code', cost_usd: costUsd });

function put(dir, files) {
  for (const [rel, rows] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = Array.isArray(rows) ? rows.map((row) => JSON.stringify(row) + '\n').join('') : JSON.stringify(rows);
    fs.writeFileSync(file, body);
  }
}

// A non-default profile beside a legacy ~/.claude/commander, both seeded.
function profiles(t, { legacy = {}, lane = {} }) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-lane-readers-'));
  const env = { HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude-work'), CCC_CONFIG_DIR: undefined, PATH: home };
  const saved = {};
  const apply = (values) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  for (const key of Object.keys(env)) saved[key] = process.env[key];
  apply(env);
  t.after(() => {
    apply(saved);
    fs.rmSync(home, { recursive: true, force: true });
  });
  const dirs = {
    legacy: path.join(home, '.claude', 'commander'),
    lane: path.join(home, '.claude-work', 'commander'),
  };
  put(dirs.legacy, legacy);
  put(dirs.lane, lane);
  return dirs;
}

const LEGACY = {
  'skill-runs.jsonl': [{ ts: TS, skill: 'legacy-skill' }],
  'subagent-runs.jsonl': [{ ts: TS, agent_name: 'builder', session_id: 's1' }],
  'tool-failures.jsonl': [{ ts: TS, tool_name: 'Bash', error: 'boom' }],
  [GATE]: [{ timestamp: TS, decision: 'deny', toolName: 'Bash' }],
  'savings.json': savings(3),
};

test('the console keeps legacy Usage, Safety and History after Mission Control writes metrics', async (t) => {
  const { lane } = profiles(t, { legacy: LEGACY });
  const { readConsoleModel } = await lib('console-model');
  for (const pass of ['first', 'second']) {
    const model = await readConsoleModel({ now: NOW, metricsRunner: noCcusage });
    assert.deepEqual(model.errors, []);
    assert.equal(model.history.topSkills[0]?.skill, 'legacy-skill', `history, ${pass} open`);
    assert.equal(model.safety.toolFailures.total, 1, `tool failures, ${pass} open`);
    assert.equal(model.safety.hasAnySourceRow, true);
    assert.equal(model.usage.totalSavedUsd, 3, `savings, ${pass} open`);
  }
  assert.deepEqual(fs.readdirSync(lane), ['mission-control'], 'only the generated metrics reached the lane');
});

test('a lane with its own activity is read alone in every console section', async (t) => {
  profiles(t, {
    legacy: { ...LEGACY, [METRICS]: [metricsRow(9)] },
    lane: { 'tasks.jsonl': [{ ts: TS, id: 'local' }] },
  });
  const { readUsageModel } = await lib('usage-snapshot');
  const { readSafetyModel } = await lib('safety-snapshot');
  const { readHistoryModel } = await lib('history-reader');
  const history = await readHistoryModel({ now: NOW });
  assert.deepEqual(history.topSkills, []);
  assert.equal(history.totals.costUsd, 0);
  assert.equal((await readSafetyModel({ now: NOW })).hasAnySourceRow, false);
  assert.equal((await readUsageModel({ now: NOW, recompute: false })).hasAnySourceRow, false);
});

test("Safety shows a lane's own denials even when they are its only log", async (t) => {
  profiles(t, { legacy: LEGACY, lane: { [GATE]: [{ timestamp: TS, decision: 'deny', toolName: 'Edit' }] } });
  const { readSafetyModel } = await lib('safety-snapshot');
  const model = await readSafetyModel({ now: NOW });
  assert.equal(model.hasAnySourceRow, true);
  assert.equal(model.toolFailures.total, 0, 'legacy failures mixed into the lane');
});

test('Safety finds legacy denials that are the only legacy log', async (t) => {
  profiles(t, { legacy: { [GATE]: LEGACY[GATE] }, lane: { [METRICS]: [] } });
  const { readSafetyModel } = await lib('safety-snapshot');
  assert.equal((await readSafetyModel({ now: NOW })).hasAnySourceRow, true);
});

test('Usage finds legacy savings that are the only legacy file, and prefers the lane copy', async (t) => {
  const { lane } = profiles(t, { legacy: { 'savings.json': savings(3) }, lane: { [METRICS]: [] } });
  const { readUsageModel } = await lib('usage-snapshot');
  const saved = async () => (await readUsageModel({ now: NOW, recompute: false })).totalSavedUsd;
  assert.equal(await saved(), 3);
  put(lane, { 'savings.json': savings(5) });
  assert.equal(await saved(), 5);
});

test('metrics come from the lane copy while activity comes from legacy', async (t) => {
  const { lane } = profiles(t, { legacy: { ...LEGACY, [METRICS]: [metricsRow(9)] } });
  const { readUsageModel } = await lib('usage-snapshot');
  const { readHistoryModel } = await lib('history-reader');
  const costs = async () => [
    (await readHistoryModel({ now: NOW })).totals.costUsd,
    (await readUsageModel({ now: NOW, recompute: false })).costByApp[0]?.costUsd,
  ];
  assert.deepEqual(await costs(), [9, 9], 'no lane copy yet');
  put(lane, { [METRICS]: [metricsRow(4)] });
  assert.deepEqual(await costs(), [4, 4], 'the lane copy is the fresh one');
});

test('a dismissed legacy suggestion stays visible to the dedupe once the lane dir exists', async (t) => {
  const { lane } = profiles(t, {
    legacy: { [SUGGESTIONS]: [{ id: 'update-9', ts: TS, status: 'dismissed' }] },
    lane: { 'console-autopen.json': {} },
  });
  const { readSuggestions } = await lib('suggestions');
  assert.deepEqual((await readSuggestions()).map((s) => [s.id, s.status]), [['update-9', 'dismissed']]);
  put(lane, { 'tasks.jsonl': [{ ts: TS, id: 'local' }] });
  assert.deepEqual(await readSuggestions(), []);
});

test('top skills keep legacy runs until the lane has activity', async (t) => {
  const { lane } = profiles(t, { legacy: LEGACY, lane: { 'console-autopen.json': {} } });
  const { readTopSkills } = await lib('top-skills');
  assert.equal((await readTopSkills({ now: NOW }))[0]?.skill, 'legacy-skill');
  put(lane, { 'tasks.jsonl': [] });
  assert.deepEqual(await readTopSkills({ now: NOW }), []);
});
