'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const BENCH = path.join(ROOT, 'scripts', 'perf-bench.js');

test('perf bench harness runs and emits valid JSON', () => {
  const result = spawnSync(process.execPath, [BENCH, '--bench=C'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000,
  });

  assert.equal(result.status, 0, 'bench should exit 0. stderr: ' + result.stderr);

  let parsed;
  assert.doesNotThrow(() => {
    parsed = JSON.parse(result.stdout);
  }, 'stdout should be valid JSON');

  assert.equal(parsed.schemaVersion, 1);
  assert.ok(parsed.benches.C, 'Bench C result should be present');
  assert.equal(parsed.benches.C.status, 'ok');
  assert.equal(typeof parsed.benches.C.stats.p50, 'number');
});

function runSessionStart(t, source) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc bench '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = path.join(root, 'scripts', 'perf-bench.mjs');
  const hooks = path.join(root, 'commander', 'cowork-plugin', 'hooks');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.mkdirSync(hooks, { recursive: true });
  fs.copyFileSync(BENCH, script);
  fs.writeFileSync(path.join(hooks, 'fixture.cjs'), source);
  const hook = { type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/fixture.cjs"', timeout: 5 };
  fs.writeFileSync(path.join(hooks, 'hooks.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [hook] }] } }));
  // Older reports could label an entirely timed-out run as successful.
  fs.writeFileSync(path.join(root, 'prior.json'), JSON.stringify({
    benches: { B: { status: 'ok', stats: { p95: 5 }, failures: [{ timedOut: true }] } },
  }));
  const result = spawnSync(process.execPath, [script, '--bench=B', '--baseline=prior.json'], {
    cwd: root,
    env: { ...process.env, CCC_CONFIG_DIR: path.join(root, 'caller-lane') },
    encoding: 'utf8',
    timeout: 60000,
  });
  if (result.error) throw result.error;
  const report = JSON.parse(result.stdout);
  assert.deepStrictEqual(report.comparison.comparisons, []);
  return { result, bench: report.benches.B };
}

test('SessionStart measures completed hooks with second-scale deadlines in a scratch lane', (t) => {
  const { result, bench } = runSessionStart(t, `
    if (process.env.CCC_CONFIG_DIR?.endsWith('caller-lane')) process.exitCode = 2;
    setTimeout(() => {}, 25);
  `);
  assert.strictEqual(result.status, 0, result.stderr);
  assert.strictEqual(bench.status, 'ok');
  assert.deepStrictEqual(bench.failures, []);
  assert.ok(bench.runs > 0);
  assert.strictEqual(bench.stats.count, bench.runs);
  assert.strictEqual(bench.perHandler[0].stats.count, bench.runs);
});

test('failed SessionStart hooks are reported, not counted as fast samples', (t) => {
  const { result, bench } = runSessionStart(t, 'process.exitCode = 7;');
  assert.strictEqual(result.status, 1, result.stderr);
  assert.strictEqual(bench.status, 'failed');
  assert.strictEqual(bench.failures.length, bench.runs);
  assert.ok(bench.failures.every((step) => step.exitCode === 7 && !step.timedOut));
  assert.strictEqual(bench.stats.count, 0);
  assert.strictEqual(bench.perHandler[0].stats.p95, null);
});
