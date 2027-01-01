'use strict';

// CC-2257: the cost gate honours the operator's threshold, a ceiling the caller set (zero included) and a
// budget the person chose; a failed run is retried only when the failure is transient and inside the
// task's one budget.
// Run: node --test commander/tests/dispatch-cost-retry.test.js

const { describe, it, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const timers = require('node:timers/promises');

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

function budgetsPassed() {
  return calls().map((c) => c.args[c.args.indexOf('--max-budget-usd') + 1]);
}

describe('cost gate (CC-2257)', () => {
  const task = 'build a dashboard with charts and a login page';
  const power = dispatcher.getDefaultsForLevel('power');

  it('a budget picked for the run does not raise the operator\'s ceiling', () => {
    const estimate = dispatcher.estimateDispatchCost(task, power);
    assert.ok(estimate.estimateHigh > 2 && estimate.estimateHigh < power.maxBudgetUsd, 'power build: over $2, inside its $10 budget');
    const check = dispatcher.evaluateCostGate(task, power);
    assert.equal(check.allowed, false);
    assert.equal(check.reason, 'cost-ceiling-exceeded');
    assert.equal(check.ceiling, 2);
    assert.equal(check.ceilingSource, 'config');
    assert.match(check.message, /is over your \$2 cost ceiling \(costBlockThresholdUsd in .*config\.json\)/);
    assert.match(check.message, /The \$10 budget was picked for this run, not by you, so it does not raise the ceiling/);
    assert.match(check.message, /ccc --dispatch --budget 3 -- "task"/);
    assert.match(check.message, /CC_COST_GATE=off/);
    assert.doesNotMatch(check.message, /--cost-ceiling/, 'there is no --cost-ceiling flag');
  });

  it('the operator\'s lower threshold wins over a level or complexity budget', () => {
    setConfig({ costWarnThresholdUsd: 0.1, costBlockThresholdUsd: 0.25, costGateEnabled: true });
    const unbudgeted = dispatcher.evaluateCostGate(task, { model: power.model, maxTurns: power.maxTurns });
    const engineBudget = dispatcher.evaluateCostGate(task, power);
    const complexityBudget = dispatcher.evaluateCostGate(task, { model: 'fable', maxTurns: 75, maxBudgetUsd: 20 });
    for (const check of [unbudgeted, engineBudget, complexityBudget]) {
      assert.equal(check.allowed, false);
      assert.equal(check.ceiling, 0.25);
      assert.match(check.message, /is over your \$0\.25 cost ceiling/);
    }
  });

  it('a budget the person chose lifts the ceiling to that budget', async () => {
    const own = Object.assign({ budgetFromCaller: true }, power);
    const check = dispatcher.evaluateCostGate(task, own);
    assert.equal(check.allowed, true);
    assert.equal(check.ceiling, 10);
    assert.equal(check.ceilingSource, 'caller-budget');
    const { stderr } = await quiet(() => dispatcher.checkCostCeiling(task, own));
    assert.match(stderr.join(''), /Cost estimate: \$[\d.]+-\$[\d.]+/);
    assert.match(stderr.join(''), /\$10 block/);
  });

  it('a chosen budget that does not cover the estimate is refused, and one below the threshold changes nothing', () => {
    const short = dispatcher.evaluateCostGate(task, { model: 'fable', maxTurns: 75, maxBudgetUsd: 3, budgetFromCaller: true });
    assert.equal(short.allowed, false);
    assert.match(short.message, /is over the \$3 budget you gave it\. To run it, give it a budget that covers the estimate \(--budget 4\)/);
    setConfig({ costWarnThresholdUsd: 0.5, costBlockThresholdUsd: 50, costGateEnabled: true });
    const small = dispatcher.evaluateCostGate(task, { model: 'fable', maxTurns: 75, maxBudgetUsd: 1, budgetFromCaller: true });
    assert.equal(small.allowed, true);
    assert.equal(small.ceiling, 50);
  });

  it('a ceiling the caller set wins over every budget', () => {
    const check = dispatcher.evaluateCostGate(task, Object.assign({ budgetFromCaller: true }, power), 1);
    assert.equal(check.allowed, false);
    assert.equal(check.ceilingSource, 'explicit');
    assert.match(check.message, /is over the \$1 cost ceiling this dispatch was given/);
    assert.doesNotMatch(check.message, /--budget/, 'a budget does not lift a ceiling the caller set');
  });

  it('honours an explicit zero ceiling, before the cheap-run shortcuts', fakeCli, async () => {
    setConfig({ costWarnThresholdUsd: 0.1, costBlockThresholdUsd: 0.25, costGateEnabled: true });
    const cheap = { model: 'sonnet', maxTurns: 10 };
    assert.equal(dispatcher.estimateDispatchCost('fix it', cheap).estimateHigh, 0.14);
    assert.equal(dispatcher.evaluateCostGate('fix it', cheap).allowed, true, 'inside the $0.25 threshold when no ceiling is given');
    for (const zero of [0, '0', '0.00']) {
      const check = dispatcher.evaluateCostGate('fix it', cheap, zero);
      assert.equal(check.allowed, false, JSON.stringify(zero));
      assert.equal(check.ceiling, 0);
      assert.match(check.message, /given a \$0 cost ceiling, which allows no run/);
    }
    // Haiku and sub-$0.10 runs skip the threshold, but not a zero ceiling.
    assert.equal(dispatcher.evaluateCostGate('fix it', { model: 'haiku', maxTurns: 10 }).reason, 'haiku-fast');
    assert.equal(dispatcher.evaluateCostGate('fix it', { model: 'haiku', maxTurns: 10 }, 0).allowed, false);
    assert.equal(dispatcher.evaluateCostGate('x', { model: 'sonnet', maxTurns: 2 }).reason, 'under-threshold');
    assert.equal(dispatcher.evaluateCostGate('x', { model: 'sonnet', maxTurns: 2 }, 0).allowed, false);

    assert.throws(() => dispatcher.dispatch('fix it', Object.assign({ costCeiling: 0, stream: false, cwd: TMP }, cheap)), (e) => e.kind === 'cost-gate');
    await assert.rejects(dispatcher.dispatch('fix it', Object.assign({ costCeiling: 0, stream: true, cwd: TMP }, cheap)), (e) => e.kind === 'cost-gate');
    assert.equal(calls().length, 0);
  });

  it('refuses a ceiling or budget it cannot apply instead of running without it', fakeCli, () => {
    const cheap = { model: 'sonnet', maxTurns: 10, stream: false, cwd: TMP };
    for (const bad of [-1, NaN, Infinity, 'abc', '5abc', '', '1e3', true, {}]) {
      assert.throws(() => dispatcher.dispatch('fix it', Object.assign({ costCeiling: bad }, cheap)), (e) => e.kind === 'invalid-option' && /Invalid cost ceiling/.test(e.message), 'ceiling ' + String(bad));
    }
    for (const bad of [0, '0', -3, NaN, Infinity, 'abc', '5abc', '', true, {}]) {
      assert.throws(() => dispatcher.dispatch('fix it', Object.assign({ maxBudgetUsd: bad }, cheap)), (e) => e.kind === 'invalid-option' && /Invalid budget/.test(e.message), 'budget ' + String(bad));
      assert.throws(() => dispatcher.dispatch('fix it', Object.assign({ maxBudgetUsd: bad, sync: false }, cheap)), /Invalid budget/, 'preview, budget ' + String(bad));
    }
    assert.equal(calls().length, 0, 'none of them started a run, capped or not');
  });

  it('passes the validated budget to the run it starts', fakeCli, async () => {
    const { value } = await quiet(() => dispatcher.dispatch(task, {
      model: power.model, maxTurns: power.maxTurns, effort: power.effort, maxBudgetUsd: '10', budgetFromCaller: true, stream: false, cwd: TMP,
    }));
    assert.equal(value.result, 'done');
    assert.deepEqual(budgetsPassed(), ['10']);
  });

  it('a refused run is never started or retried, in any dispatch mode', fakeCli, async () => {
    const options = Object.assign({ cwd: TMP }, power);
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

describe('simple mode asks before a build over the cost ceiling (CC-2257)', () => {
  const { confirmCost } = require('../lib/cost-confirm');
  const task = 'build a dashboard with charts and a login page';
  const power = dispatcher.getDefaultsForLevel('power');
  const build = { stream: true, model: power.model, maxTurns: power.maxTurns, effort: power.effort, maxBudgetUsd: power.maxBudgetUsd, bare: false, cwd: TMP };

  function io(answer, interactive) {
    const seen = { text: '', asked: [] };
    return {
      seen,
      interactive: interactive !== false,
      write: (text) => { seen.text += text; },
      select: async (items, prompt) => { seen.asked.push({ items, prompt }); return answer; },
    };
  }

  it('does not ask when the build is inside the ceiling', async () => {
    const guided = Object.assign({}, build, { model: 'sonnet', maxTurns: 30, maxBudgetUsd: 5 });
    const ui = io(1);
    const decision = await confirmCost(dispatcher, task, guided, ui);
    assert.deepEqual(decision, { proceed: true, asked: false, options: guided });
    assert.equal(ui.seen.asked.length, 0);
    assert.equal(ui.seen.text, '');
  });

  it('shows the estimate and the ceiling, and starts the build only on yes', fakeCli, async () => {
    const ui = io(0);
    const decision = await confirmCost(dispatcher, task, build, ui);
    assert.equal(decision.proceed, true);
    assert.equal(decision.asked, true);
    assert.match(ui.seen.text, /Estimated cost \$0\.76-\$2\.32 .* is over your \$2 cost ceiling/);
    // Codex #341 F6: the cap the menu shows is the cap the run gets, not the build's $10 budget.
    assert.match(ui.seen.text, /If you run it, it stops at \$2\.32\./);
    assert.doesNotMatch(ui.seen.text, /\$10/);
    assert.deepEqual(ui.seen.asked[0].items.map((item) => item.label), ['Run it', 'Cancel']);
    assert.equal(ui.seen.asked[0].items[0].description, 'Start this build once, stopped at $2.32');
    // The approval is for the estimate the person saw, not for the build's whole budget.
    assert.equal(decision.options.costCeiling, 2.32);
    assert.equal(decision.options.maxBudgetUsd, 2.32);
    assert.equal(build.costCeiling, undefined, 'the build options are not changed in place');
    assert.equal(build.maxBudgetUsd, 10);
    const { value } = await quiet(() => dispatcher.dispatch(task, Object.assign({}, decision.options, { stream: false })));
    assert.equal(value.result, 'done');
    assert.deepEqual(budgetsPassed(), ['2.32']);
  });

  it('shows and passes the build\'s own budget when it is below the estimate (Codex #341 F6)', fakeCli, async () => {
    const ui = io(0);
    const decision = await confirmCost(dispatcher, task, Object.assign({}, build, { maxBudgetUsd: 2.1 }), ui);
    assert.equal(decision.proceed, true);
    assert.equal(ui.seen.asked[0].items[0].description, 'Start this build once, stopped at $2.1');
    assert.equal(decision.options.maxBudgetUsd, 2.1);
    await quiet(() => dispatcher.dispatch(task, Object.assign({}, decision.options, { stream: false })));
    assert.deepEqual(budgetsPassed(), ['2.1']);
  });

  it('starts nothing on cancel, or when the menu is dismissed', async () => {
    for (const answer of [1, -1, undefined]) {
      const ui = io(answer);
      const decision = await confirmCost(dispatcher, task, build, ui);
      assert.equal(decision.proceed, false, String(answer));
      assert.equal(decision.options.costCeiling, undefined);
      assert.match(ui.seen.text, /Not started\./);
    }
    assert.equal(calls().length, 0);
  });

  it('refuses with the gate message where nobody can answer', async () => {
    const ui = io(0, false);
    const decision = await confirmCost(dispatcher, task, build, ui);
    assert.equal(decision.proceed, false);
    assert.equal(ui.seen.asked.length, 0, 'no menu without a terminal');
    assert.match(ui.seen.text, /Not started: estimated cost .* is over your \$2 cost ceiling/);
  });

  it('asks under an operator threshold below the default too', async () => {
    setConfig({ costWarnThresholdUsd: 0.1, costBlockThresholdUsd: 0.25, costGateEnabled: true });
    const ui = io(1);
    const decision = await confirmCost(dispatcher, task, build, ui);
    assert.equal(decision.proceed, false);
    assert.match(ui.seen.text, /is over your \$0\.25 cost ceiling/);
  });

  it('does not offer to waive a ceiling the caller set', async () => {
    const ui = io(0);
    const decision = await confirmCost(dispatcher, task, Object.assign({ costCeiling: 0 }, build), ui);
    assert.equal(decision.proceed, false);
    assert.equal(ui.seen.asked.length, 0);
    assert.match(ui.seen.text, /\$0 cost ceiling, which allows no run/);
  });

  it('both simple-mode builds in engine.js go through it', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'engine.js'), 'utf8');
    assert.equal((src.match(/await this\.costApprovedOptions\(d, dispatchTask, \{/g) || []).length, 2);
    assert.equal((src.match(/await runSimpleBuild\(session, fullTask, buildOptions, function\(approved\)/g) || []).length, 2);
    assert.equal((src.match(/d\.dispatchWithRetry\(dispatchTask, approved\)/g) || []).length, 2);
    assert.equal((src.match(/if \(!inSplitMode\(\) && result\) \{/g) || []).length, 2, 'a declined or cancelled build shows no completion');
  });
});

describe('ccc --dispatch and the cost gate (CC-2257)', () => {
  const KC = path.join(__dirname, '..', '..', 'bin', 'kc.js');
  function kc(args) {
    return spawnSync(process.execPath, [KC].concat(args), { cwd: TMP, encoding: 'utf8', timeout: 20000, env: process.env });
  }

  it('refuses in one readable line when the estimate is over the ceiling', fakeCli, () => {
    const r = kc(['--dispatch', '--model', 'fable', '--max-turns', '50', '--', 'build a dashboard']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /^Error: \u{1F4B0} Not started: estimated cost \$0\.76-\$2\.32 .* is over your \$2 cost ceiling/mu);
    assert.doesNotMatch(r.stderr, /\n\s+at /, 'no stack trace');
    const json = kc(['--dispatch', '--json', '--model', 'fable', '--max-turns', '50', '--', 'build a dashboard']);
    assert.equal(json.status, 1);
    const { error: refusal } = JSON.parse(json.stdout);
    assert.match(refusal, /Not started/);
    assert.equal(calls().length, 0);
  });

  it('runs it when the person gives a budget that covers the estimate', fakeCli, () => {
    const r = kc(['--dispatch', '--model', 'fable', '--max-turns', '50', '--budget', '3', '--', 'build a dashboard']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), 'done');
    assert.deepEqual(budgetsPassed(), ['3']);
  });

  it('refuses a zero, non-numeric or missing --budget before anything runs', fakeCli, () => {
    for (const args of [['--budget', '0'], ['--budget', 'abc'], ['--budget', '5abc'], ['--budget', '-2'], ['--budget']]) {
      const r = kc(['--dispatch'].concat(args, ['--', 'fix the typo']));
      assert.equal(r.status, 1, args.join(' '));
      assert.match(r.stderr, /--budget needs a dollar amount above 0/, args.join(' '));
    }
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

  it('then reads the API error wording in the cause the result reports', () => {
    assert.equal(classify({ is_error: true, result: 'API Error: 429 {"type":"error","error":{"type":"rate_limit_error"}}' }), 'rate-limit');
    assert.equal(classify({ is_error: true, result: 'API Error: Repeated 529 Overloaded errors' }), 'server');
    assert.equal(classify({ is_error: true, result: 'API Error: 500 {"type":"error","error":{"type":"api_error"}}' }), 'server');
    assert.equal(classify({ is_error: true, result: 'API Error: Connection error.' }), 'network');
    assert.equal(classify({ subtype: 'error_during_execution', is_error: true, errors: ['API Error: 429 rate_limit_error'] }), 'rate-limit');
  });

  it('a cause the result reports is never overridden by stderr', () => {
    const recovered = 'warn: request failed (ECONNRESET), retrying in 1s\nwarn: fetch failed, retrying\n';
    assert.equal(classify({ subtype: 'error_during_execution', is_error: true, errors: ['Invalid MCP configuration: server "db" has no command'] }, recovered), 'fatal');
    assert.equal(classify({ is_error: true, result: 'Invalid API key' }, 'Error: getaddrinfo ENOTFOUND api.anthropic.com'), 'fatal');
    assert.equal(classify({ subtype: 'error_max_turns', is_error: true }, recovered), 'max-turns');
    assert.equal(classify({ is_error: true, api_error_status: 401 }, recovered), 'fatal');
  });

  it('reads stderr only without a reported cause, and then only its last line', () => {
    assert.equal(classify(null, 'Error: getaddrinfo ENOTFOUND api.anthropic.com'), 'network');
    assert.equal(classify(null, 'starting\nTypeError: fetch failed\n\n'), 'network');
    assert.equal(classify({ subtype: 'error_during_execution', is_error: true }, 'TypeError: fetch failed'), 'network');
    // An earlier connection warning says nothing about the error the run ended on.
    assert.equal(classify(null, 'warn: request failed (ECONNRESET), retrying in 1s\nError: settings.json is not valid JSON'), 'fatal');
    assert.equal(classify({ subtype: 'error_during_execution', is_error: true }, 'API Error: 429 rate_limit_error\nError: unknown option --frobnicate'), 'fatal');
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
  function failure(message, kind, extra) {
    return Object.assign(new Error(message), kind ? { kind } : {}, extra || {});
  }

  it('rethrows the same error for anything that is not transient', () => {
    for (const err of [
      new Error('boom'),
      new Error('Claude Code exited with code 1: the rate limiter test hit the context limit'),
      failure('turn limit', 'max-turns', { costUsd: 1 }),
      failure('budget', 'budget', { costUsd: 1 }),
      failure('gate', 'cost-gate'),
      failure('missing', 'cli-not-found'),
      failure('bad', 'fatal', { costUsd: 0 }),
      failure('bad option', 'invalid-option'),
      failure('proto', '__proto__', { costUsd: 0 }),
    ]) {
      assert.throws(() => dispatcher.retryPlan(err, { maxTurns: 30 }, 0), (thrown) => thrown === err, err.message);
    }
  });

  it('retries a transient failure that reported its spend, up to twice', async () => {
    const options = { maxTurns: 30, model: 'opus' };
    const { value } = await quiet(() => ({
      rate: dispatcher.retryPlan(failure('x', 'rate-limit', { costUsd: 0.4 }), options, 0),
      server: dispatcher.retryPlan(failure('x', 'server', { costUsd: 0 }), options, 1),
      network: dispatcher.retryPlan(failure('x', 'network', { costUsd: 0 }), options, 0),
    }));
    assert.deepEqual(value.rate, { delayMs: 60000, options });
    assert.deepEqual(value.server, { delayMs: 30000, options });
    assert.deepEqual(value.network, { delayMs: 5000, options });
    const last = failure('still limited', 'rate-limit', { costUsd: 0 });
    assert.throws(() => dispatcher.retryPlan(last, options, 2), (thrown) => thrown === last);
  });

  it('gives the retry what is left of the task budget, under the ceiling it already passed', async () => {
    const options = { maxTurns: 30, model: 'opus', maxBudgetUsd: 10, budgetFromCaller: true };
    const { value, stderr } = await quiet(() => dispatcher.retryPlan(failure('x', 'rate-limit', { costUsd: 2.5, costCeiling: 10 }), options, 0));
    assert.deepEqual(value.options, { maxTurns: 30, model: 'opus', maxBudgetUsd: 7.5, budgetFromCaller: true, costCeiling: 10 });
    assert.equal(options.maxBudgetUsd, 10, 'the caller\'s options are not changed');
    assert.match(stderr.join(''), /retrying \(1\/2\) with the \$7\.5 left of its budget/);
    const second = await quiet(() => dispatcher.retryPlan(failure('x', 'server', { costUsd: 7.49, costCeiling: 10 }), value.options, 1));
    assert.equal(second.value.options.maxBudgetUsd, 0.01);
  });

  it('does not retry when the budget is used up or the spend is unknown', async () => {
    const options = { maxTurns: 30, maxBudgetUsd: 10 };
    for (const [costUsd, why] of [[10, 'budget-spent'], [9.995, 'budget-spent'], [12, 'budget-spent'], [undefined, 'spend-unknown'], [null, 'spend-unknown'], [NaN, 'spend-unknown'], [-1, 'spend-unknown'], ['2', 'spend-unknown']]) {
      const err = failure('limited', 'rate-limit', { costUsd });
      const { stderr } = await quiet(() => assert.throws(() => dispatcher.retryPlan(err, options, 0), (thrown) => thrown === err, String(costUsd)));
      assert.equal(err.notRetried, why, String(costUsd));
      assert.match(stderr.join(''), /Not retried/);
    }
    // No budget does not make an unreported spend safe to repeat.
    const unbudgeted = failure('down', 'network');
    await quiet(() => assert.throws(() => dispatcher.retryPlan(unbudgeted, { maxTurns: 30 }, 0), (thrown) => thrown === unbudgeted));
    assert.equal(unbudgeted.notRetried, 'spend-unknown');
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

  it('dispatchAsync stops when cancelled during backoff even if sleep resolves', async () => {
    const controller = new AbortController();
    let runs = 0;
    const outcome = await dispatcher.dispatchAsync('t', { signal: controller.signal }, {
      dispatch() {
        if (++runs === 1) throw failure('limited', 'rate-limit', { costUsd: 0 });
        return { result: 'unexpected retry' };
      },
      sleep: async () => controller.abort(),
    }).catch(err => err);
    assert.equal(runs, 1);
    assert.equal(outcome, controller.signal.reason);
  });

  it('dispatchAsync cancels the default retry timer', async (t) => {
    const controller = new AbortController();
    const wait = timers.setTimeout;
    let runs = 0;
    t.mock.method(timers, 'setTimeout', (ms, value, opts) => {
      assert.equal(ms, 5000);
      assert.equal(opts.signal, controller.signal);
      const pending = wait(ms, value, opts);
      controller.abort();
      return pending;
    });
    await assert.rejects(dispatcher.dispatchAsync('t', { signal: controller.signal }, {
      dispatch() {
        runs++;
        throw failure('offline', 'network', { costUsd: 0 });
      },
    }), { name: 'AbortError' });
    assert.equal(runs, 1);
  });

  it('dispatchAsync skips backoff and further launches after an aborted failure', async () => {
    const controller = new AbortController();
    const opts = { signal: controller.signal };
    let runs = 0;
    const deps = {
      dispatch() {
        runs++;
        controller.abort(new Error('cancelled'));
        throw failure('offline', 'network', { costUsd: 0 });
      },
      sleep: () => assert.fail('unexpected backoff'),
    };
    await assert.rejects(dispatcher.dispatchAsync('t', opts, deps), /cancelled/);
    await assert.rejects(dispatcher.dispatchAsync('t', opts, deps), /cancelled/);
    assert.equal(runs, 1);
  });

  it('dispatchAsync retries a rate-limited task, then gives up', async () => {
    let runs = 0;
    const slept = [];
    await quiet(() => assert.rejects(
      dispatcher.dispatchAsync('t', {}, { dispatch: () => { runs++; throw failure('limited', 'rate-limit', { costUsd: 0 }); }, sleep: async (ms) => { slept.push(ms); } }),
      /limited/
    ));
    assert.equal(runs, 3);
    assert.deepEqual(slept, [60000, 60000]);
  });

  it('three attempts share one $10 budget', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'rate-limit-twice-then-ok';
    const { value } = await quiet(() => dispatcher.dispatchAsync('do the thing', { model: 'sonnet', maxBudgetUsd: 10, stream: false, cwd: TMP }, { sleep: async () => {} }));
    assert.equal(value.result, 'done');
    assert.deepEqual(budgetsPassed(), ['10', '7.5', '5'], 'each attempt gets what the ones before it left, not $10 again');
  });

  it('stops when the attempts have used the budget', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'rate-limit-always';
    await quiet(() => assert.rejects(
      dispatcher.dispatchAsync('do the thing', { model: 'sonnet', maxBudgetUsd: 4, stream: false, cwd: TMP }, { sleep: async () => {} }),
      (e) => e.kind === 'rate-limit' && e.notRetried === 'budget-spent'
    ));
    assert.deepEqual(budgetsPassed(), ['4', '1.5'], '$2.50 + $2.50 leaves nothing of $4 for a third attempt');
  });

  it('streaming retries share the budget too', fakeCli, async (t) => {
    process.env.FAKE_CLAUDE_MODE = 'rate-limit-always';
    t.mock.method(timers, 'setTimeout', async () => {});
    await quiet(() => assert.rejects(
      dispatcher.dispatchWithRetry('do the thing', { model: 'sonnet', maxBudgetUsd: 6, stream: true, bare: false, cwd: TMP }),
      (e) => e.kind === 'rate-limit'
    ));
    assert.deepEqual(budgetsPassed(), ['6', '3.5', '1']);
  });

  it('cancellation reaches the streaming process and prevents a new attempt', fakeCli, async () => {
    const controller = new AbortController();
    const opts = { stream: true, bare: false, cwd: TMP, signal: controller.signal };
    const pending = dispatcher.dispatchWithRetry('tiny change', opts);
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    await assert.rejects(dispatcher.dispatchWithRetry('already cancelled', opts), { name: 'AbortError' });
    assert.ok(calls().length <= 1);
  });

  it('cancelling during backoff aborts the wait and starts no retry', fakeCli, async (t) => {
    process.env.FAKE_CLAUDE_MODE = 'rate-limit-then-ok';
    const controller = new AbortController();
    const wait = timers.setTimeout;
    t.mock.method(timers, 'setTimeout', (ms, value, opts) => {
      assert.equal(ms, 60000);
      assert.equal(opts.signal, controller.signal);
      const pending = wait(1000, value, opts);
      controller.abort();
      return pending;
    });
    await quiet(() => assert.rejects(
      dispatcher.dispatchWithRetry('small change', { stream: true, bare: false, cwd: TMP, signal: controller.signal }),
      { name: 'AbortError' }
    ));
    assert.equal(calls().length, 1);
  });

  it('a retry is not turned into a cost-gate refusal by its smaller budget', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'rate-limit-then-ok';
    // Estimate $2.32, the person's $3 budget lifts the $2 ceiling. $0.50 is left after the first attempt.
    const { value } = await quiet(() => dispatcher.dispatchAsync('build a dashboard', { model: 'fable', maxTurns: 50, maxBudgetUsd: 3, budgetFromCaller: true, stream: false, cwd: TMP }, { sleep: async () => {} }));
    assert.equal(value.result, 'done');
    assert.deepEqual(budgetsPassed(), ['3', '0.5']);
  });

  it('a transient failure that does not report its spend is run once', fakeCli, async () => {
    for (const mode of ['rate-limit-no-spend', 'network-down']) {
      fs.rmSync(LOG, { force: true });
      process.env.FAKE_CLAUDE_MODE = mode;
      await quiet(() => assert.rejects(
        dispatcher.dispatchAsync('do the thing', { model: 'sonnet', maxBudgetUsd: 10, stream: false, cwd: TMP }, { sleep: async () => {} }),
        (e) => (e.kind === 'rate-limit' || e.kind === 'network') && e.notRetried === 'spend-unknown'
      ), mode);
      assert.equal(calls().length, 1, mode);
    }
  });

  it('a permanent failure after a recovered connection warning is run once', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'config-error-after-recovered-network-warning';
    for (const stream of [false, true]) {
      fs.rmSync(LOG, { force: true });
      await quiet(() => assert.rejects(
        dispatcher.dispatchAsync('do the thing', { model: 'sonnet', stream, bare: false, cwd: TMP }, { sleep: async () => {} }),
        (e) => e.kind === 'fatal' && /Invalid MCP configuration/.test(e.message)
      ));
      assert.equal(calls().length, 1, 'stream ' + stream);
    }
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

describe('Codex #341 review findings', () => {
  const task = 'build a dashboard with charts and a login page';
  const power = dispatcher.getDefaultsForLevel('power');

  it('F4: a ceiling the caller set is checked before the haiku and under-$0.10 shortcuts', fakeCli, () => {
    const cheap = { model: 'sonnet', maxTurns: 4 };
    assert.equal(dispatcher.estimateDispatchCost('fix it', cheap).estimateHigh, 0.06);
    assert.equal(dispatcher.evaluateCostGate('fix it', cheap).reason, 'under-threshold', 'no ceiling given: the shortcut applies');
    const check = dispatcher.evaluateCostGate('fix it', cheap, 0.01);
    assert.equal(check.allowed, false);
    assert.equal(check.ceilingSource, 'explicit');
    assert.match(check.message, /is over the \$0\.01 cost ceiling this dispatch was given/);
    assert.equal(dispatcher.evaluateCostGate('fix it', cheap, 0.06).allowed, true, 'a ceiling that covers the estimate allows it');
    const haiku = { model: 'haiku', maxTurns: 50 };
    const haikuHigh = dispatcher.estimateDispatchCost(task, haiku).estimateHigh;
    assert.ok(haikuHigh > 0.01);
    assert.equal(dispatcher.evaluateCostGate(task, haiku, 0.01).allowed, false);
    assert.throws(() => dispatcher.dispatch('fix it', Object.assign({ costCeiling: 0.01, stream: false, cwd: TMP }, cheap)), (e) => e.kind === 'cost-gate');
    assert.equal(calls().length, 0);
  });

  it('F4: a resumed dispatch runs under the ceiling the caller gave it', fakeCli, async () => {
    for (const opts of [{ stream: false }, { sync: false }]) {
      assert.throws(() => {
        const r = dispatcher.dispatch(null, Object.assign({ resume: 'sess-1', costCeiling: 0, cwd: TMP }, opts));
        if (r && r.error) throw Object.assign(new Error(r.error), { kind: r.kind });
      }, (e) => e.kind === 'cost-gate' && /\$0 cost ceiling/.test(e.message), JSON.stringify(opts));
    }
    await assert.rejects(dispatcher.dispatch(null, { resume: 'sess-1', costCeiling: '0', stream: true, cwd: TMP }), (e) => e.kind === 'cost-gate');
    assert.equal(calls().length, 0, 'a $0 ceiling starts no resumed run');
    await quiet(() => dispatcher.dispatch(null, { resume: 'sess-1', costCeiling: 0.5, stream: false, cwd: TMP }));
    await quiet(() => dispatcher.dispatch(null, { resume: 'sess-1', costCeiling: 0.5, maxBudgetUsd: 3, stream: false, cwd: TMP }));
    await quiet(() => dispatcher.dispatch(null, { resume: 'sess-1', costCeiling: 5, maxBudgetUsd: 3, stream: false, cwd: TMP }));
    assert.deepEqual(budgetsPassed(), ['0.5', '0.5', '3'], 'the run is capped at the ceiling, or at a lower budget');
  });

  it('round 3 F1: retries of a resumed run share the caller\'s ceiling instead of resetting it', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'rate-limit-always';
    await quiet(() => assert.rejects(
      dispatcher.dispatchAsync(null, { resume: 'sess-1', costCeiling: 3, stream: false, cwd: TMP }, { sleep: async () => {} }),
      (e) => e.kind === 'rate-limit' && e.notRetried === 'budget-spent'
    ));
    assert.deepEqual(budgetsPassed(), ['3', '0.5'], '$2.50 spent of $3 leaves $0.50, then nothing');
    fs.rmSync(LOG, { force: true });
    process.env.FAKE_CLAUDE_MODE = 'rate-limit-then-ok';
    const { value } = await quiet(() => dispatcher.dispatchAsync(null, { resume: 'sess-1', costCeiling: 3, stream: false, cwd: TMP }, { sleep: async () => {} }));
    assert.equal(value.result, 'done');
    assert.deepEqual(budgetsPassed(), ['3', '0.5']);
  });

  it('round 4 F1: a larger budget under a lower resume ceiling: retries come off the cap that ran', fakeCli, async () => {
    process.env.FAKE_CLAUDE_MODE = 'rate-limit-always';
    await quiet(() => assert.rejects(
      dispatcher.dispatchAsync(null, { resume: 'sess-1', costCeiling: 3, maxBudgetUsd: 10, stream: false, cwd: TMP }, { sleep: async () => {} }),
      (e) => e.kind === 'rate-limit' && e.notRetried === 'budget-spent'
    ));
    assert.deepEqual(budgetsPassed(), ['3', '0.5'], '$2.50 of the $3 cap that ran leaves $0.50, not $7.50 of the $10 asked for');
  });

  it('F5: a numeric-string threshold is read as that amount, not replaced by $2', () => {
    setConfig({ costWarnThresholdUsd: 0.1, costBlockThresholdUsd: '0.25', costGateEnabled: true });
    const check = dispatcher.evaluateCostGate(task, { model: power.model, maxTurns: power.maxTurns });
    assert.equal(check.allowed, false);
    assert.equal(check.ceiling, 0.25);
    assert.match(check.message, /is over your \$0\.25 cost ceiling/);
  });

  it('F5: a threshold that is not a dollar amount refuses the run instead of raising the limit', async () => {
    const { confirmCost } = require('../lib/cost-confirm');
    for (const bad of ['abc', '', '-1', -1, null, true, '1e3', {}]) {
      setConfig({ costWarnThresholdUsd: 0.1, costBlockThresholdUsd: bad, costGateEnabled: true });
      const check = dispatcher.evaluateCostGate('fix it', { model: 'sonnet', maxTurns: 10 });
      assert.equal(check.allowed, false, JSON.stringify(bad));
      assert.equal(check.reason, 'invalid-cost-config');
      assert.match(check.message, /costBlockThresholdUsd in .*config\.json is .*not a dollar amount/);
      // Simple mode does not offer to waive a limit it cannot read.
      let asked = false;
      const decision = await confirmCost(dispatcher, 'fix it', { model: 'sonnet', maxTurns: 10 }, { interactive: true, write: () => {}, select: async () => { asked = true; return 0; } });
      assert.equal(decision.proceed, false);
      assert.equal(asked, false);
    }
    // An explicit ceiling is the caller's own limit and does not depend on the configured one.
    assert.equal(dispatcher.evaluateCostGate('fix it', { model: 'sonnet', maxTurns: 10 }, 1).allowed, true);
  });

  it('F7: a recovered network error beside a terminal error is not a network failure', () => {
    const classify = dispatcher.classifyCliFailure;
    const warn = 'warn: request failed (ECONNRESET), retrying in 1s';
    const config = 'Invalid MCP configuration: server "db" has no command';
    assert.equal(classify({ subtype: 'error_during_execution', is_error: true, errors: [warn, config] }), 'fatal');
    assert.equal(classify({ subtype: 'error_during_execution', is_error: true, errors: [config, warn] }), 'fatal');
    assert.equal(classify({ is_error: true, errors: [warn], result: config }), 'fatal');
    assert.equal(classify({ is_error: true, result: warn + '\n' + config }), 'fatal', 'the last line is the cause it stopped on');
    // Conflicting or ambiguous transient causes are not retried either.
    assert.equal(classify({ is_error: true, errors: ['API Error: 429 rate_limit_error', 'API Error: Connection error.'] }), 'fatal');
    assert.equal(classify({ is_error: true, result: 'API Error: 429 rate_limit_error after ECONNRESET' }), 'fatal');
    assert.equal(classify(null, 'API Error: 500 overloaded_error ECONNRESET'), 'fatal');
    // One cause, reported once or agreed on by every error, is still retried.
    assert.equal(classify({ is_error: true, errors: ['API Error: Connection error.', 'fetch failed'] }), 'network');
    assert.equal(classify({ is_error: true, errors: [config + '\n' + 'API Error: Connection error.'] }), 'network');
  });
});
