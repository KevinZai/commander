'use strict';

// CC-2257: the cost gate lets a budgeted power-level build start, and a failed run is retried only when
// the failure is transient.
// Run: node --test commander/tests/dispatch-cost-retry.test.js

const { describe, it, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// The cost gate reads <config dir>/commander/config.json; keep it, and every dispatch record, in a temp home.
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-dispatch-cost-')));
const saved = {};
for (const key of ['HOME', 'CCC_CONFIG_DIR', 'CLAUDE_CONFIG_DIR', 'CC_COST_GATE', 'PATH', 'FAKE_CLAUDE_LOG', 'FAKE_CLAUDE_MODE']) saved[key] = process.env[key];
process.env.HOME = TMP;
process.env.CCC_CONFIG_DIR = path.join(TMP, '.claude');
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.CC_COST_GATE;

const BIN = path.join(TMP, 'bin');
const LOG = path.join(TMP, 'claude-calls.jsonl');
const CONFIG = path.join(TMP, '.claude', 'commander', 'config.json');
fs.mkdirSync(BIN);
fs.copyFileSync(path.join(__dirname, 'fixtures', 'fake-claude.js'), path.join(BIN, 'claude'));
fs.chmodSync(path.join(BIN, 'claude'), 0o755);
process.env.PATH = BIN + path.delimiter + process.env.PATH;
process.env.FAKE_CLAUDE_LOG = LOG;

const dispatcher = require('../dispatcher');
const fakeCli = { skip: process.platform === 'win32' ? 'the fake claude CLI is a shebang script' : false };

after(() => {
  for (const key of Object.keys(saved)) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  fs.rmSync(TMP, { recursive: true, force: true });
});

function setConfig(config) {
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify(config));
}

function calls() {
  try { return fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)); } catch { return []; }
}

/** Run `fn` with stderr captured (the gate's warning, the retry notice). stdout carries the test report. */
async function quiet(fn) {
  const err = process.stderr.write;
  const written = [];
  process.stderr.write = (chunk) => { written.push(String(chunk)); return true; };
  try {
    return { value: await fn(), stderr: written };
  } finally {
    process.stderr.write = err;
  }
}

beforeEach(() => {
  fs.rmSync(LOG, { force: true });
  // What a first run writes, and what every existing install already has on disk.
  setConfig({ costWarnThresholdUsd: 0.5, costBlockThresholdUsd: 2, costGateEnabled: true });
  process.env.FAKE_CLAUDE_MODE = 'ok';
});

describe('cost gate (CC-2257)', () => {
  const task = 'build a dashboard with charts and a login page';

  it('allows a power-level build with its default budget', async () => {
    const power = dispatcher.getDefaultsForLevel('power');
    const estimate = dispatcher.estimateDispatchCost(task, power);
    assert.ok(estimate.estimateHigh > 2, 'the estimate is over the $2 default threshold, which used to refuse it');
    const { value } = await quiet(() => dispatcher.checkCostCeiling(task, power));
    assert.equal(value.allowed, true);
    assert.equal(value.reason, 'within-threshold');
  });

  it('allows the largest build the engine sizes: Fable, 75 turns, $20', async () => {
    const { value } = await quiet(() => dispatcher.checkCostCeiling(task, { model: 'fable', maxTurns: 75, maxBudgetUsd: 20 }));
    assert.equal(value.allowed, true);
  });

  it('still warns with the estimate when a budgeted run passes', async () => {
    const { stderr } = await quiet(() => dispatcher.checkCostCeiling(task, dispatcher.getDefaultsForLevel('power')));
    assert.match(stderr.join(''), /Cost estimate: \$[\d.]+-\$[\d.]+/);
    assert.match(stderr.join(''), /\$10 block/);
  });

  it('starts a power-level build through dispatch()', fakeCli, async () => {
    const power = dispatcher.getDefaultsForLevel('power');
    const { value } = await quiet(() => dispatcher.dispatch(task, {
      model: power.model, maxTurns: power.maxTurns, effort: power.effort, maxBudgetUsd: power.maxBudgetUsd, stream: false, cwd: TMP,
    }));
    assert.equal(value.result, 'done');
    assert.equal(calls().length, 1);
    assert.deepEqual(calls()[0].args.slice(calls()[0].args.indexOf('--max-budget-usd'), calls()[0].args.indexOf('--max-budget-usd') + 2), ['--max-budget-usd', '10']);
  });

  it('refuses an unbudgeted run over the configured threshold, and says how to run it', () => {
    const check = dispatcher.checkCostCeiling(task, { model: 'fable', maxTurns: 50 });
    assert.equal(check.allowed, false);
    assert.equal(check.reason, 'cost-ceiling-exceeded');
    assert.match(check.message, /over the \$2 cost ceiling/);
    assert.match(check.message, /--budget 3/);
    assert.match(check.message, /costBlockThresholdUsd in .*config\.json/);
    assert.match(check.message, /CC_COST_GATE=off/);
    assert.doesNotMatch(check.message, /--cost-ceiling/, 'there is no --cost-ceiling flag');
  });

  it('refuses a run whose estimate is over its own budget', () => {
    const check = dispatcher.checkCostCeiling(task, { model: 'fable', maxTurns: 75, maxBudgetUsd: 3 });
    assert.equal(check.allowed, false);
    assert.match(check.message, /over the \$3 cost ceiling/);
  });

  it('a budget below the configured threshold does not lower the ceiling', async () => {
    setConfig({ costWarnThresholdUsd: 0.5, costBlockThresholdUsd: 50, costGateEnabled: true });
    const { value } = await quiet(() => dispatcher.checkCostCeiling(task, { model: 'fable', maxTurns: 75, maxBudgetUsd: 1 }));
    assert.equal(value.allowed, true);
  });

  it('an explicit ceiling wins over the budget', () => {
    const check = dispatcher.checkCostCeiling(task, { model: 'fable', maxTurns: 50, maxBudgetUsd: 10 }, 1);
    assert.equal(check.allowed, false);
    assert.match(check.message, /over the \$1 cost ceiling/);
    assert.match(check.message, /raise the costCeiling this dispatch was given/);
    assert.doesNotMatch(check.message, /--budget/, 'a budget does not lift a ceiling the caller set');
  });

  it('a refused run is never started or retried, in any dispatch mode', fakeCli, async () => {
    const options = { model: 'fable', maxTurns: 50, cwd: TMP };
    assert.throws(() => dispatcher.dispatch(task, Object.assign({ stream: false }, options)), (e) => e.kind === 'cost-gate' && /cost ceiling/.test(e.message));
    await assert.rejects(dispatcher.dispatch(task, Object.assign({ stream: true }, options)), (e) => e.kind === 'cost-gate');
    await assert.rejects(dispatcher.dispatchWithRetry(task, Object.assign({ stream: true }, options)), (e) => e.kind === 'cost-gate');
    const { error: refusal, kind } = dispatcher.dispatch(task, Object.assign({ sync: false }, options));
    assert.equal(kind, 'cost-gate');
    assert.match(refusal, /cost ceiling/);
    const slept = [];
    await assert.rejects(
      dispatcher.dispatchAsync(task, Object.assign({ sync: false }, options), { sleep: async (ms) => { slept.push(ms); } }),
      (e) => e.kind === 'cost-gate' && /^\u{1F4B0} Not started/u.test(e.message)
    );
    assert.deepEqual(slept, []);
    assert.equal(calls().length, 0);
  });
});

describe('failure classification (CC-2257)', () => {
  const classify = dispatcher.classifyCliFailure;

  it('reads the result fields before any text', () => {
    assert.equal(classify({ subtype: 'error_max_turns', is_error: true }), 'max-turns');
    assert.equal(classify({ subtype: 'error_max_budget_usd', is_error: true }), 'budget');
    assert.equal(classify({ is_error: true, api_error_status: 429 }), 'rate-limit');
    assert.equal(classify({ is_error: true, api_error_status: 529 }), 'server');
    assert.equal(classify({ is_error: true, api_error_status: 503 }), 'server');
    // The status decides: an auth failure whose body quotes another error type is not transient.
    assert.equal(classify({ is_error: true, api_error_status: 401, result: 'API Error: 401 rate_limit_error' }), 'fatal');
    assert.equal(classify({ is_error: true, api_error_status: 400, result: 'prompt is too long' }), 'fatal');
  });

  it('falls back to the API error wording in the CLI error text and stderr', () => {
    assert.equal(classify({ is_error: true, result: 'API Error: 429 {"type":"error","error":{"type":"rate_limit_error"}}' }), 'rate-limit');
    assert.equal(classify({ is_error: true, result: 'API Error: Repeated 529 Overloaded errors' }), 'server');
    assert.equal(classify({ is_error: true, result: 'API Error: 500 {"type":"error","error":{"type":"api_error"}}' }), 'server');
    assert.equal(classify({ is_error: true, result: 'API Error: Connection error.' }), 'network');
    assert.equal(classify(null, 'Error: getaddrinfo ENOTFOUND api.anthropic.com'), 'network');
    assert.equal(classify(null, 'TypeError: fetch failed'), 'network');
  });

  it('does not guess from words in the task output or an ordinary error', () => {
    // A model answer is not error text, whatever it says.
    assert.equal(classify({ subtype: 'success', is_error: false, result: 'API Error: 429 is now handled by the rate limiter' }), 'fatal');
    for (const words of ['rate limiting middleware failed its test', 'hit the usage limit', 'context window exceeded', 'compaction thrash', 'budget cost limit 429 items']) {
      assert.equal(classify({ subtype: 'error_during_execution', is_error: true, errors: [words] }), 'fatal', words);
      assert.equal(classify(null, words), 'fatal', words);
    }
    assert.equal(classify(null, ''), 'fatal');
    assert.equal(classify(null), 'fatal');
  });
});

describe('retry policy (CC-2257)', () => {
  function kindError(message, kind) {
    return Object.assign(new Error(message), kind ? { kind } : {});
  }

  it('rethrows the same error for anything that is not transient', () => {
    for (const err of [
      new Error('boom'),
      new Error('Claude Code exited with code 1: the rate limiter test hit the context limit'),
      kindError('turn limit', 'max-turns'),
      kindError('budget', 'budget'),
      kindError('gate', 'cost-gate'),
      kindError('missing', 'cli-not-found'),
      kindError('bad', 'fatal'),
      kindError('proto', '__proto__'),
    ]) {
      assert.throws(() => dispatcher.retryPlan(err, { maxTurns: 30 }, 0), (thrown) => thrown === err, err.message);
    }
  });

  it('retries transient failures with unchanged options, up to twice', async () => {
    const options = { maxTurns: 30, model: 'opus' };
    const { value } = await quiet(() => ({
      rate: dispatcher.retryPlan(kindError('x', 'rate-limit'), options, 0),
      server: dispatcher.retryPlan(kindError('x', 'server'), options, 1),
      network: dispatcher.retryPlan(kindError('x', 'network'), options, 0),
    }));
    assert.deepEqual(value.rate, { delayMs: 60000, options });
    assert.deepEqual(value.server, { delayMs: 30000, options });
    assert.deepEqual(value.network, { delayMs: 5000, options });
    const last = kindError('still limited', 'rate-limit');
    assert.throws(() => dispatcher.retryPlan(last, options, 2), (thrown) => thrown === last);
  });

  it('dispatchAsync runs a failing task once', async () => {
    let runs = 0;
    const slept = [];
    await assert.rejects(
      dispatcher.dispatchAsync('t', {}, { dispatch: () => { runs++; throw new Error('exit 1'); }, sleep: async (ms) => { slept.push(ms); } }),
      /exit 1/
    );
    assert.equal(runs, 1);
    assert.deepEqual(slept, []);
  });

  it('dispatchAsync retries a rate-limited task, then gives up', async () => {
    let runs = 0;
    const slept = [];
    await quiet(() => assert.rejects(
      dispatcher.dispatchAsync('t', {}, { dispatch: () => { runs++; throw kindError('limited', 'rate-limit'); }, sleep: async (ms) => { slept.push(ms); } }),
      /limited/
    ));
    assert.equal(runs, 3);
    assert.deepEqual(slept, [60000, 60000]);
  });

  it('a run that hits its turn limit is run once and says why (batch)', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'max-turns';
    const slept = [];
    await assert.rejects(
      dispatcher.dispatchAsync('do the thing', { model: 'sonnet', maxTurns: 12, stream: false, cwd: TMP }, { sleep: async (ms) => { slept.push(ms); } }),
      (e) => e.kind === 'max-turns' && /turn limit \(12 turns\)/.test(e.message)
    );
    assert.equal(calls().length, 1, 'the whole task used to run three times');
    assert.deepEqual(slept, []);
  });

  it('a run that hits its turn limit is run once and says why (streaming)', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'max-turns';
    await quiet(() => assert.rejects(
      dispatcher.dispatchWithRetry('do the thing', { model: 'sonnet', maxTurns: 12, stream: true, bare: false, cwd: TMP }),
      (e) => e.kind === 'max-turns' && /exited with code 1: stopped at the turn limit/.test(e.message)
    ));
    assert.equal(calls().length, 1);
  });

  it('a run that hits its budget is run once and names the flag that raises it', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'max-budget';
    await assert.rejects(
      dispatcher.dispatchAsync('do the thing', { model: 'sonnet', maxBudgetUsd: 4, stream: false, cwd: TMP }, { sleep: async () => {} }),
      (e) => e.kind === 'budget' && /\$4 budget/.test(e.message) && /--budget N/.test(e.message)
    );
    assert.equal(calls().length, 1);
  });

  it('a failed task whose error mentions rate, limit and context is run once', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'task-failed';
    await assert.rejects(
      dispatcher.dispatchAsync('do the thing', { model: 'sonnet', stream: false, cwd: TMP }, { sleep: async () => {} }),
      (e) => e.kind === 'fatal' && /rate limiter test hit the context limit/.test(e.message)
    );
    assert.equal(calls().length, 1);
  });

  it('a CLI crash is run once and keeps its stderr', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'crash';
    await assert.rejects(
      dispatcher.dispatchAsync('do the thing', { model: 'sonnet', stream: false, cwd: TMP }, { sleep: async () => {} }),
      (e) => e.kind === 'fatal' && /TypeError: cannot read properties/.test(e.message)
    );
    assert.equal(calls().length, 1);
  });

  it('a rate-limited run is retried after the wait and can succeed', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'rate-limit-then-ok';
    const slept = [];
    const { value, stderr } = await quiet(() => dispatcher.dispatchAsync('do the thing', { model: 'sonnet', stream: false, cwd: TMP }, { sleep: async (ms) => { slept.push(ms); } }));
    assert.equal(value.result, 'done');
    assert.equal(calls().length, 2);
    assert.deepEqual(slept, [60000]);
    assert.match(stderr.join(''), /Rate limited\. Waiting 60s, then retrying \(1\/2\)/);
  });
});
