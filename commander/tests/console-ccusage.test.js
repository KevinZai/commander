// Pins when the console starts `ccusage`, the one outside program it runs:
//   --no-recompute starts it nowhere (Mission Control included) and shows the
//   stored metrics rows; --offline, and the session-start instruction when the
//   user chose offline, make it use its cached prices.
// A stand-in `ccusage` on PATH records its arguments; the real one never runs.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { run as autopen } from '../cowork-plugin/hooks/console-autopen.js';

const PLUGIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cowork-plugin');
const BUILDER = path.join(PLUGIN, 'scripts', 'build-console.mjs');
const MODEL_URL = new URL('../cowork-plugin/lib/console-model.js', import.meta.url).href;
const NOW = '2026-07-20T12:00:00.000Z';

const metricsRow = (cost, date = '2026-07-19') =>
  JSON.stringify({ date, source_app: 'claude-code', cost_usd: cost, agents_dispatched: 1, tasks_completed: 0, tool_failures: 0, sessions: 1 }) + '\n';

async function sandbox(t) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ccc-ccusage-'));
  t.after(() => fs.rm(home, { force: true, recursive: true }));
  const bin = path.join(home, 'bin');
  const calls = path.join(home, 'calls.log');
  const legacy = path.join(home, '.claude', 'commander');
  await fs.mkdir(bin);
  await fs.mkdir(path.join(legacy, 'mission-control'), { recursive: true });
  await fs.writeFile(path.join(legacy, 'subagent-runs.jsonl'), '{"ts":"2026-07-18T09:00:00.000Z","agent_name":"builder","session_id":"s1"}\n');
  await fs.writeFile(path.join(bin, 'ccusage'), '#!/bin/sh\necho "$*" >> "$CCUSAGE_CALLS"\necho "{}"\n', { mode: 0o755 });
  const env = {
    HOME: home,
    PATH: [bin, path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter),
    CCUSAGE_CALLS: calls,
  };
  return {
    home,
    legacy,
    env,
    readCalls: async () => (await fs.readFile(calls, 'utf8').catch(() => '')).split('\n').filter(Boolean),
  };
}

const build = (env, ...args) =>
  execFileSync(process.execPath, [BUILDER, '--now', NOW, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function storedModel(env) {
  const code = `import { readConsoleModel } from ${JSON.stringify(MODEL_URL)};
    const model = await readConsoleModel({ now: ${JSON.stringify(NOW)}, recompute: false });
    process.stdout.write(JSON.stringify(model));`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8' }));
}

test('the stand-in sees the default refresh (control)', async (t) => {
  const box = await sandbox(t);
  build(box.env);
  const calls = await box.readCalls();
  assert.ok(calls.some((line) => line.startsWith('claude daily')), 'the stand-in was not reached');
  assert.ok(calls.every((line) => !line.includes('--offline')), calls.join('\n'));
});

test('--no-recompute starts no ccusage on any tab or surface', async (t) => {
  const box = await sandbox(t);
  for (const tab of ['overview', 'usage', 'history']) {
    build(box.env, '--no-recompute', '--tab', tab);
    build(box.env, '--no-recompute', '--tab', tab, '--surface', 'artifact');
  }
  assert.deepEqual(await box.readCalls(), []);
});

test('--no-recompute keeps the stored cost rows, in the date window, and leaves the file alone', async (t) => {
  const box = await sandbox(t);
  const file = path.join(box.legacy, 'mission-control', 'metrics.jsonl');
  const before = metricsRow(3, '2020-01-01') + metricsRow(4.25);
  await fs.writeFile(file, before);
  const model = storedModel(box.env);
  assert.deepEqual(model.missionControl.metrics.map((row) => [row.date, row.cost_usd]), [['2026-07-19', 4.25]]);
  assert.equal(await fs.readFile(file, 'utf8'), before);
});

test('--no-recompute: Mission Control reads the lane metrics over the legacy ones, as Usage does', async (t) => {
  const box = await sandbox(t);
  const config = path.join(box.home, 'lane');
  await fs.mkdir(path.join(config, 'commander', 'mission-control'), { recursive: true });
  await fs.writeFile(path.join(box.legacy, 'mission-control', 'metrics.jsonl'), metricsRow(1));
  await fs.writeFile(path.join(config, 'commander', 'mission-control', 'metrics.jsonl'), metricsRow(7));
  const model = storedModel({ ...box.env, CLAUDE_CONFIG_DIR: config });
  assert.equal(model.missionControl.agents.length, 1, 'activity should still come from the legacy directory');
  assert.deepEqual(model.missionControl.metrics.map((row) => row.cost_usd), [7]);
  assert.equal(model.usage.costByApp[0].costUsd, 7);
});

test('--offline makes every ccusage call use cached prices', async (t) => {
  const box = await sandbox(t);
  build(box.env, '--offline');
  const calls = await box.readCalls();
  assert.ok(calls.length > 0, 'the stand-in was not reached');
  assert.ok(calls.every((line) => line.includes('--offline')), calls.join('\n'));
});

test('the session-start instruction carries the offline choice to the command it names', async (t) => {
  const commandFor = async (extra) => {
    const box = await sandbox(t);
    const result = await autopen({ input: { source: 'startup', session_id: 's' }, env: { ...box.env, ...extra }, now: () => Date.parse(NOW) });
    const command = /`(node [^`]+)`/.exec(result.hookSpecificOutput.additionalContext)[1];
    // The model's shell never receives the plugin option, so run without it.
    execFileSync('bash', ['-c', command], { env: box.env, stdio: 'ignore' });
    return { command, calls: await box.readCalls() };
  };

  for (const extra of [{ CLAUDE_PLUGIN_OPTION_OFFLINE: 'true' }, { CCC_OFFLINE: '1' }]) {
    const { command, calls } = await commandFor(extra);
    assert.match(command, / --tab overview --offline$/);
    assert.ok(calls.length > 0 && calls.every((line) => line.includes('--offline')), calls.join('\n'));
  }
  for (const extra of [{}, { CLAUDE_PLUGIN_OPTION_OFFLINE: 'false' }, { CLAUDE_PLUGIN_OPTION_OFFLINE: '$(touch x)' }]) {
    assert.match((await commandFor(extra)).command, / --tab overview$/);
  }
});
