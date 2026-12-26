'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(
  __dirname,
  '..',
  'cowork-plugin',
  'hooks',
  'intent-classifier.js'
);

// HOME isolated: the hook writes route state, content-free route events and
// the Fable-nudge marker under ~/.claude/commander/ — never let a test write
// into the real home directory.
function runHook(payload, env = {}) {
  const home = env.HOME || fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-route-'));
  const cleanEnv = { ...process.env };
  for (const key of ['PLUGIN_ROOT', 'CCC_SOURCE_APP', 'CCC_ROUTE_MODE', 'CCC_ROUTE_NEXT', 'CCC_ROUTE_NEXT_COOLDOWN_MIN', 'CCC_ROUTE_MENU']) delete cleanEnv[key];
  const result = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 20000, // only guards against a hang; a busy machine can take over 5 s to start node
    env: { ...cleanEnv, HOME: home, USERPROFILE: home, CCC_TELEMETRY: '0', ...env },
  });
  assert.strictEqual(result.status, 0, 'classifier should exit 0');
  return { out: JSON.parse(result.stdout.trim()), home };
}

function classify(prompt, env) {
  return runHook({ hook_event_name: 'UserPromptSubmit', session_id: 'test', prompt }, env).out;
}

// auto mode: the older high / medium / hint tiers. The default is ask mode,
// covered by its own tests below.
const AUTO = { CCC_ROUTE_MODE: 'auto' };

function routeContext(out) {
  return out.hookSpecificOutput && out.hookSpecificOutput.additionalContext;
}

test('routes to the MODEL via additionalContext, not a user systemMessage', function () {
  const r = classify('can you review my changes before I open the PR');
  const ctx = routeContext(r);
  assert.ok(ctx && ctx.includes('<ccc-route'), 'expected <ccc-route> block, got: ' + JSON.stringify(r));
  assert.strictEqual(r.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.ok(!r.systemMessage, 'route must not render as a user systemMessage');
  assert.ok(ctx.includes('/ccc-review'));
});

test('high tier: clear winner tells the model to run the skill and say so', function () {
  const ctx = routeContext(classify('please do a code review, review my changes', AUTO));
  assert.match(ctx, /tier="high"/);
  assert.match(ctx, /Skill commander:ccc-review/);
  assert.match(ctx, /one line/);
});

test('repo audit requests suggest ccc-xray without ccc-research', function () {
  for (const prompt of ['audit this repo', 'audit the codebase', 'do a full audit of the codebase', 'run a repo health check', 'give me a health check of this repo']) {
    const ctx = routeContext(classify(prompt));
    assert.match(ctx, /<ccc-route/);
    assert.match(ctx, /\/ccc-xray/);
    assert.doesNotMatch(ctx, /\/ccc-research/);
  }
});

test('security-qualified audits still suggest ccc-security', function () {
  for (const prompt of ['audit this repo for security', 'audit the codebase for security', 'do a full audit of the codebase for security', 'run a security audit please']) {
    const ctx = routeContext(classify(prompt));
    assert.match(ctx, /candidates="\/ccc-security /);
    assert.doesNotMatch(ctx, /\/ccc-xray|\/ccc-research/);
  }
});

test('topic mentions and requests to edit related artifacts never auto-run a skill', function () {
  for (const prompt of [
    "what's new in the latest react release",
    'explain how code review works at google',
    'the code review bot keeps timing out',
    'address the code review feedback on my PR',
    'update the implementation plan doc with the new dates',
  ]) {
    assert.doesNotMatch(routeContext(classify(prompt)) || '', /tier="high"/, prompt);
  }
});

test('medium tier: AskUserQuestion menu with recommended first and "Just answer"', function () {
  const ctx = routeContext(classify('should I deploy this branch now or wait', AUTO));
  assert.match(ctx, /tier="medium"/);
  assert.match(ctx, /AskUserQuestion once/);
  assert.match(ctx, /🟢/);
  assert.match(ctx, /Just answer/);
});

// CC-2112: hidden (disable-model-invocation) skills are offered, never invoked.
test('hidden-skill match: AskUserQuestion offer, no direct Skill invocation', function () {
  const ctx = routeContext(classify('write my standup for today', AUTO));
  assert.match(ctx, /tier="medium"/);
  assert.match(ctx, /Hidden skill/);
  assert.match(ctx, /AskUserQuestion once/);
  assert.match(ctx, /🟢 first/);
  assert.match(ctx, /Just answer/);
  assert.match(ctx, /\/ccc-standup: [^;]*\*/);
  assert.match(ctx, /never invoke it/);
  assert.doesNotMatch(ctx, /invoke Skill commander:/);
});

test('visible-skill match keeps the direct Skill instruction', function () {
  const ctx = routeContext(classify('plan this feature before we write any code: team invites', AUTO));
  assert.match(ctx, /tier="high"/);
  assert.match(ctx, /invoke Skill commander:ccc-plan now/);
  assert.doesNotMatch(ctx, /Hidden skill/);
});

test('Codex host (PLUGIN_ROOT set) uses request_user_input and $ccc-* names', function () {
  const ctx = routeContext(classify('should I deploy this branch now or wait', { PLUGIN_ROOT: '/tmp/codex-plugin' }));
  assert.match(ctx, /request_user_input/);
  assert.match(ctx, /\(Recommended\)/);
  assert.match(ctx, /\$ccc-deploy-check/);
  assert.ok(!ctx.includes('AskUserQuestion'));
});

test('CCC_ROUTE_MENU=list falls back to a numbered list', function () {
  const ctx = routeContext(classify('should I deploy this branch now or wait', { CCC_ROUTE_MENU: 'list' }));
  assert.match(ctx, /numbered list/);
});

test('injected block stays under 600 characters', function () {
  for (const prompt of ['please do a code review, review my changes', 'should I deploy this branch now or wait', 'why is the dashboard so slow to load']) {
    const ctx = routeContext(classify(prompt, AUTO));
    assert.ok(ctx && ctx.length <= 600, `${ctx && ctx.length} chars for: ${prompt}`);
  }
});

test('CCC_ROUTE_MODE=off is silent', function () {
  const r = classify('please do a code review, review my changes', { CCC_ROUTE_MODE: 'off' });
  assert.strictEqual(r.suppressOutput, true);
  assert.ok(!r.hookSpecificOutput);
});

test('CCC_ROUTE_MODE=suggest never auto-runs: high becomes a menu', function () {
  const ctx = routeContext(classify('please do a code review, review my changes', { CCC_ROUTE_MODE: 'suggest' }));
  assert.match(ctx, /tier="medium"/);
  assert.match(ctx, /AskUserQuestion/);
});

function laneWithConfig(config) {
  const lane = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-lane-'));
  fs.mkdirSync(path.join(lane, 'commander'));
  fs.writeFileSync(path.join(lane, 'commander', 'config.json'), typeof config === 'string' ? config : JSON.stringify(config));
  return lane;
}

const REVIEW_PROMPT = 'please do a code review, review my changes';

test('saved routeMode=off in the lane config silences routing and the next menu', function () {
  const lane = laneWithConfig({ name: 'x', routeMode: 'off' });
  const r = classify(REVIEW_PROMPT, { CLAUDE_CONFIG_DIR: lane });
  assert.strictEqual(r.suppressOutput, true);
  assert.ok(!r.hookSpecificOutput);
  const transcript = path.join(lane, 't.jsonl');
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'user', message: { content: 'build me an app' } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Skill', input: { skill: 'commander:ccc-build' } }, { type: 'text', text: 'Done.' }] } }),
  ].join('\n'));
  const stop = runHook({ hook_event_name: 'Stop', session_id: 'test', transcript_path: transcript }, { CLAUDE_CONFIG_DIR: lane }).out;
  assert.ok(!stop.decision);
});

test('saved routeMode=suggest turns a high-tier match into a menu', function () {
  const ctx = routeContext(classify(REVIEW_PROMPT, { CLAUDE_CONFIG_DIR: laneWithConfig({ routeMode: 'suggest' }) }));
  assert.match(ctx, /tier="medium"/);
});

test('CCC_ROUTE_MODE overrides the saved routeMode both ways', function () {
  const off = laneWithConfig({ routeMode: 'off' });
  assert.match(routeContext(classify(REVIEW_PROMPT, { CLAUDE_CONFIG_DIR: off, CCC_ROUTE_MODE: 'auto' })), /tier="high"/);
  const auto = laneWithConfig({ routeMode: 'auto' });
  assert.ok(!classify(REVIEW_PROMPT, { CLAUDE_CONFIG_DIR: auto, CCC_ROUTE_MODE: 'off' }).hookSpecificOutput);
});

test('unknown or unreadable saved routeMode falls back to ask (the default)', function () {
  for (const config of [{ routeMode: 'sometimes' }, { routeMode: 3 }, '{not json', '[]']) {
    assert.match(routeContext(classify(REVIEW_PROMPT, { CLAUDE_CONFIG_DIR: laneWithConfig(config) })), /tier="ask"/, JSON.stringify(config));
  }
});

test('a junk CCC_ROUTE_MODE keeps the saved routeMode', function () {
  const r = classify(REVIEW_PROMPT, { CLAUDE_CONFIG_DIR: laneWithConfig({ routeMode: 'off' }), CCC_ROUTE_MODE: 'loud' });
  assert.ok(!r.hookSpecificOutput);
});

test('the lane config wins over the legacy ~/.claude copy, which is read until the lane has one', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-route-'));
  fs.mkdirSync(path.join(home, '.claude', 'commander'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'commander', 'config.json'), JSON.stringify({ routeMode: 'off' }));
  const freshLane = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-lane-'));
  assert.ok(!classify(REVIEW_PROMPT, { HOME: home, CLAUDE_CONFIG_DIR: freshLane }).hookSpecificOutput);
  const ownLane = laneWithConfig({ routeMode: 'auto' });
  assert.match(routeContext(classify(REVIEW_PROMPT, { HOME: home, CLAUDE_CONFIG_DIR: ownLane })), /tier="high"/);
});

test('routeMode(): env, then saved preference, then ask', async function () {
  const { routeMode } = await import(path.join(__dirname, '..', 'cowork-plugin', 'hooks', 'lib', 'route-scorer.mjs'));
  assert.strictEqual(routeMode({}, null), 'ask');
  assert.strictEqual(routeMode({}, ' Suggest '), 'suggest');
  assert.strictEqual(routeMode({}, 'auto'), 'auto');
  assert.strictEqual(routeMode({ CCC_ROUTE_MODE: 'OFF' }, 'auto'), 'off');
  assert.strictEqual(routeMode({ CCC_ROUTE_MODE: 'nope' }, 'nope'), 'ask');
});

test('explicit /ccc-* and $ccc-* prompts are not routed', function () {
  for (const prompt of ['/ccc-review quick', '$ccc-plan add invites', '/commander:ccc-review']) {
    const r = classify(prompt);
    assert.ok(!r.hookSpecificOutput, 'expected no routing for ' + prompt);
  }
});

test('non-human turns (task notifications, system notices, sub-agents) are not routed', function () {
  assert.ok(!classify('<task-notification><status>completed</status> review my changes</task-notification>').hookSpecificOutput);
  assert.ok(!classify('[SYSTEM NOTIFICATION - NOT USER INPUT] review my changes').hookSpecificOutput);
  const sub = runHook({ hook_event_name: 'UserPromptSubmit', prompt: 'review my changes', agent_id: 'a1' }).out;
  assert.ok(!sub.hookSpecificOutput);
});

test('whole-word matching: postgres is not post, preview is not review', function () {
  assert.ok(!classify('add a postgres index on users.email', AUTO).hookSpecificOutput);
  assert.ok(!classify('preview the image before uploading', AUTO).hookSpecificOutput);
  // ask mode: no keyword route either; a work request gets only the check line.
  assert.doesNotMatch(routeContext(classify('add a postgres index on users.email')), /tier="ask"/);
  assert.ok(!classify('preview the image before uploading').hookSpecificOutput);
});

test('control: "write a for loop in python" produces no routing in auto mode', function () {
  const r = classify('write a for loop in python', AUTO);
  assert.strictEqual(r.suppressOutput, true, 'expected suppressOutput=true on no match');
  assert.ok(!r.systemMessage && !r.hookSpecificOutput, 'expected silence, got: ' + JSON.stringify(r));
});

test('telemetry is content-free: route events never contain the prompt', function () {
  const secretish = 'review my changes before the zebra-umbrella-42 launch';
  const { home } = runHook({ hook_event_name: 'UserPromptSubmit', session_id: 's', prompt: secretish }, AUTO);
  const log = fs.readFileSync(path.join(home, '.claude', 'commander', 'route-events.jsonl'), 'utf8');
  assert.ok(!log.includes('zebra-umbrella-42'));
  const entry = JSON.parse(log.trim().split('\n').pop());
  assert.deepStrictEqual(Object.keys(entry).sort(), ['event', 'host', 'route', 'score', 'session_id', 'tier', 'ts']);
  // ask mode adds a reason made of signal counts only: no terms, no prompt text.
  for (const env of [{}, { CCC_HEADLESS: '1' }]) {
    const ask = runHook({ hook_event_name: 'UserPromptSubmit', session_id: 's', prompt: secretish }, env).home;
    const askLog = fs.readFileSync(path.join(ask, '.claude', 'commander', 'route-events.jsonl'), 'utf8');
    assert.ok(!askLog.includes('zebra-umbrella-42'));
    assert.ok(!askLog.includes('review my changes'));
    const askEntry = JSON.parse(askLog.trim().split('\n').pop());
    assert.deepStrictEqual(Object.keys(askEntry.reason).sort(), ['desc', 'path', 'pattern', 'score', 'trigger']);
  }
});

// ── Stop: "what next" ─────────────────────────────────────────────────────

function transcript(dir, entries) {
  const file = path.join(dir, 'transcript.jsonl');
  fs.writeFileSync(file, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return file;
}

function skillTurn(skill, finalText = 'Review done. Findings are in tasks/reviews/.', runId = 'tu_1') {
  return [
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'please review my changes' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: runId, name: 'Skill', input: { skill: `commander:${skill}` } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: runId, content: 'loaded' }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: finalText }] } },
  ];
}

function stop(home, file, extra = {}, env = {}) {
  return runHook({ hook_event_name: 'Stop', session_id: 'stop-test', transcript_path: file, stop_hook_active: false, ...extra }, { HOME: home, ...env }).out;
}

test('Stop: after a skill ran, offers its next[] steps once via decision:block', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const file = transcript(home, skillTurn('ccc-review'));
  const first = stop(home, file);
  assert.strictEqual(first.decision, 'block');
  assert.match(first.reason, /<ccc-next after="\/ccc-review">/);
  assert.match(first.reason, /AskUserQuestion once/);
  assert.match(first.reason, /Stop suggesting next steps/);
  assert.ok(first.reason.length <= 600);
  const second = stop(home, file);
  assert.ok(!second.decision, 'must not ask twice for the same skill run');
});

test('Stop: silent when no skill ran this turn', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const file = transcript(home, [
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'rename this variable' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Renamed.' }] } },
  ]);
  assert.ok(!stop(home, file).decision);
});

test('Stop: silent while stop_hook_active (at most once per turn)', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const file = transcript(home, skillTurn('ccc-review'));
  assert.ok(!stop(home, file, { stop_hook_active: true }).decision);
});

test('Stop: silent when the turn already ends with a question', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const file = transcript(home, skillTurn('ccc-review', 'Want me to fix the two findings?'));
  assert.ok(!stop(home, file).decision);
});

test('Stop: "Stop suggesting next steps" mutes the menu for the session', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const muted = transcript(home, [
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'ok' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu_q', name: 'AskUserQuestion', input: {} }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu_q', content: 'User answered: "Stop suggesting next steps"' }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Okay.' }] } },
  ]);
  stop(home, muted);
  const file = transcript(home, skillTurn('ccc-review'));
  assert.ok(!stop(home, file).decision, 'muted session must not get a next-step menu');
});

test('Stop: CCC_ROUTE_NEXT=off disables the menu', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const file = transcript(home, skillTurn('ccc-review'));
  const out = runHook({ hook_event_name: 'Stop', session_id: 'x', transcript_path: file }, { HOME: home, CCC_ROUTE_NEXT: 'off' }).out;
  assert.ok(!out.decision);
});

test('Stop: skills without next[] stay silent', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const file = transcript(home, skillTurn('ccc-console'));
  assert.ok(!stop(home, file).decision);
});

test('Stop: offered route that then ran is logged accepted=true', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  runHook({ hook_event_name: 'UserPromptSubmit', session_id: 'stop-test', prompt: 'please review my changes' }, { HOME: home });
  stop(home, transcript(home, skillTurn('ccc-review')));
  const events = fs.readFileSync(path.join(home, '.claude', 'commander', 'route-events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const outcome = events.find((e) => e.event === 'outcome');
  assert.ok(outcome && outcome.accepted === true && outcome.route === 'ccc-review');
});

test('SubagentStop is a silent pass-through', function () {
  const out = runHook({ hook_event_name: 'SubagentStop', session_id: 'x' }).out;
  assert.deepStrictEqual(out, { continue: true, suppressOutput: true });
});

// ── Review regressions ────────────────────────────────────────────────────

test('Stop: Codex fallback only accepts runs belonging to the current session', function () {
  for (const runSession of [undefined, 'another-session', 'codex1']) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
    const dir = path.join(home, '.claude', 'commander');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'skill-runs.jsonl'), JSON.stringify({
      ts: new Date().toISOString(), skill: 'ccc-plan', session_id: runSession,
    }) + '\n');
    const out = runHook({ hook_event_name: 'Stop', session_id: 'codex1' }, { HOME: home, CCC_SOURCE_APP: 'codex' }).out;
    if (runSession === 'codex1') {
      assert.strictEqual(out.decision, 'block');
      assert.match(out.reason, /<ccc-next after="\$ccc-plan">/);
    } else {
      assert.ok(!out.decision, 'must ignore run from session ' + runSession);
    }
  }
});

test('Stop: a skill run skipped for its own question is not offered on a later unrelated turn', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  fs.mkdirSync(path.join(home, '.claude', 'commander'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'commander', 'skill-runs.jsonl'),
    JSON.stringify({ ts: new Date().toISOString(), skill: 'ccc-review', session_id: 'stop-test' }) + '\n');
  stop(home, transcript(home, skillTurn('ccc-review', 'Want me to fix these?')));
  const unrelated = transcript(home, [
    { type: 'user', uuid: 'u9', message: { role: 'user', content: 'what time zone is UTC-5' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Eastern Standard Time.' }] } },
  ]);
  assert.ok(!stop(home, unrelated).decision, 'stale skill-runs.jsonl must not trigger a menu on a Claude Code turn');
});

test('Stop: tool output quoting the mute label or a command tag neither mutes nor fakes a run', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const noisy = transcript(home, [
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'grep the scorer' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu_g', name: 'Grep', input: {} }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu_g', content: "MUTE_NEXT_LABEL = 'Stop suggesting next steps' <command-name>/ccc-ship</command-name>" }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Found it.' }] } },
  ]);
  assert.ok(!stop(home, noisy).decision, 'a command tag inside tool output is not a skill run');
  assert.strictEqual(stop(home, transcript(home, skillTurn('ccc-review'))).decision, 'block', 'session must not be muted by tool output');
});

// Cooldown between menus (CC-2062): default 10 min, CCC_ROUTE_NEXT_COOLDOWN_MIN.

function run(home, id, finalText, env) {
  return stop(home, transcript(home, skillTurn('ccc-review', finalText, id)), {}, env);
}

function ageLastOffer(stateFile, minutes) {
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  state.lastOfferAt = new Date(Date.now() - minutes * 60000).toISOString();
  fs.writeFileSync(stateFile, JSON.stringify(state));
}

test('Stop: a second skill run inside the cooldown is consumed silently, not deferred', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const stateFile = path.join(home, '.claude', 'commander', 'route-state', 'stop-test.json');
  assert.strictEqual(run(home, 'tu_a').decision, 'block');
  assert.ok(!run(home, 'tu_b').decision, 'second menu within 10 minutes must stay silent');
  ageLastOffer(stateFile, 11);
  assert.ok(!run(home, 'tu_b').decision, 'a run consumed during the cooldown is not offered later');
  assert.strictEqual(run(home, 'tu_c').decision, 'block', 'a new run after the cooldown gets a menu');
});

test('Stop: CCC_ROUTE_NEXT_COOLDOWN_MIN sets the cooldown; 0 offers after every run', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const off = { CCC_ROUTE_NEXT_COOLDOWN_MIN: '0' };
  for (const id of ['tu_a', 'tu_b', 'tu_c']) assert.strictEqual(run(home, id, undefined, off).decision, 'block', id);
  const short = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const stateFile = path.join(short, '.claude', 'commander', 'route-state', 'stop-test.json');
  const two = { CCC_ROUTE_NEXT_COOLDOWN_MIN: '2' };
  assert.strictEqual(run(short, 'tu_a', undefined, two).decision, 'block');
  ageLastOffer(stateFile, 3);
  assert.strictEqual(run(short, 'tu_b', undefined, two).decision, 'block', '2-minute cooldown has passed');
});

test('Stop: a junk or negative cooldown falls back to 10 minutes', function () {
  for (const value of ['soon', '-5', '']) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
    const env = { CCC_ROUTE_NEXT_COOLDOWN_MIN: value };
    assert.strictEqual(run(home, 'tu_a', undefined, env).decision, 'block');
    assert.ok(!run(home, 'tu_b', undefined, env).decision, `"${value}" must not disable the cooldown`);
  }
});

test('Stop: a run skipped for its own question does not start the cooldown', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  assert.ok(!run(home, 'tu_a', 'Want me to fix the two findings?').decision);
  assert.strictEqual(run(home, 'tu_b').decision, 'block');
});

test('Stop: cooldown state lives in the lane config dir, never ~/.claude', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-next-'));
  const lane = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-lane-'));
  const env = { CLAUDE_CONFIG_DIR: lane };
  assert.strictEqual(run(home, 'tu_a', undefined, env).decision, 'block');
  const state = JSON.parse(fs.readFileSync(path.join(lane, 'commander', 'route-state', 'stop-test.json'), 'utf8'));
  assert.ok(Date.parse(state.lastOfferAt) <= Date.now());
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'commander', 'route-state')), 'nothing written under ~/.claude');
  assert.ok(!run(home, 'tu_b', undefined, env).decision);
});

test('CCC_ROUTE_MENU=list keeps Codex skill naming', function () {
  const ctx = routeContext(classify('should I deploy this branch now or wait', { PLUGIN_ROOT: '/tmp/codex-plugin', CCC_ROUTE_MENU: 'list' }));
  assert.match(ctx, /numbered list/);
  assert.match(ctx, /\$ccc-deploy-check/);
});

test('Codex Fable nudge recommends the registry deep model (CODEX_ROUTING.deep)', async function () {
  const { CODEX_ROUTING } = await import(path.join(__dirname, '..', 'adapters', 'codex', 'models.js'));
  const r = runHook(
    { hook_event_name: 'UserPromptSubmit', session_id: 'nudge', prompt: 'plan the architecture and migration for the billing service' },
    { PLUGIN_ROOT: '/tmp/codex-plugin' }
  ).out;
  const text = JSON.stringify(r);
  const m = text.match(/\/model ([\w.-]+)/);
  assert.ok(m, 'expected a /model nudge, got: ' + text);
  assert.strictEqual(m[1], CODEX_ROUTING.deep);
});

// ── Launcher environments, end to end ───────────────────────────────────────
// The suite preload pins CCC_HEADLESS=0; these runs drop that pin and the CI
// keys, then pass the environment each launcher really gives its child, so a
// launcher that forgets to mark its run headless fails here.

function launcherHook(payload, launcherEnv, home) {
  const base = { ...process.env };
  for (const key of ['CCC_HEADLESS', 'CI', 'CONTINUOUS_INTEGRATION', 'GITHUB_ACTIONS', 'CLAUDE_CODE_ENTRYPOINT', 'PLUGIN_ROOT', 'CCC_SOURCE_APP', 'CCC_ROUTE_MODE', 'CCC_ROUTE_NEXT', 'CCC_ROUTE_MENU']) delete base[key];
  const result = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 5000,
    env: { ...launcherEnv, HOME: home, USERPROFILE: home, CCC_TELEMETRY: '0', PATH: base.PATH },
  });
  assert.strictEqual(result.status, 0);
  return JSON.parse(result.stdout.trim());
}

function capturedDispatchEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-spawn-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const out = path.join(dir, 'env.json');
  const fake = path.join(bin, 'claude');
  fs.writeFileSync(fake, '#!' + process.execPath + '\nrequire("fs").writeFileSync(process.env.CCC_TEST_ENV_OUT, JSON.stringify(process.env));\nprocess.stdout.write(JSON.stringify({ result: "ok" }));\n', { mode: 0o755 });
  const script = 'require(' + JSON.stringify(path.join(__dirname, '..', 'dispatcher.js')) + ').dispatch("noop", { stream: false, cwd: ' + JSON.stringify(dir) + ' })';
  const env = { PATH: bin + path.delimiter + process.env.PATH, HOME: dir, USERPROFILE: dir, CCC_TELEMETRY: '0', CCC_TEST_ENV_OUT: out, CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' };
  const r = spawnSync(process.execPath, ['-e', script], { env: env, encoding: 'utf8', timeout: 15000 });
  assert.strictEqual(r.status, 0, r.stderr);
  const child = JSON.parse(fs.readFileSync(out, 'utf8'));
  delete child.CCC_TEST_ENV_OUT; delete child.PATH; delete child.HOME; delete child.USERPROFILE;
  return child;
}

const LAUNCHERS = {
  // commander/dispatcher.js: the env a real dispatch hands its `claude` child,
  // captured at the spawn by a stand-in `claude` on PATH.
  'dispatcher claude -p': capturedDispatchEnv,
  'CI runner': () => ({ CI: 'true' }),
  // A fleet lane once its settings env sets CCC_HEADLESS=1 (see the fleet prompt).
  'fleet lane': () => ({ CLAUDE_CODE_ENTRYPOINT: 'cli', CCC_HEADLESS: '1' }),
};

for (const [name, envOf] of Object.entries(LAUNCHERS)) {
  test(`${name}: no picker at prompt submission and no menu at Stop`, function () {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-launch-'));
    const prompt = launcherHook({ hook_event_name: 'UserPromptSubmit', session_id: 'l', prompt: 'can you look over the diff before I push' }, envOf(), home);
    assert.doesNotMatch(JSON.stringify(prompt), /AskUserQuestion|request_user_input/);
    const out = launcherHook({ hook_event_name: 'Stop', session_id: 'l', transcript_path: transcript(home, skillTurn('ccc-review')), stop_hook_active: false }, envOf(), home);
    assert.ok(!out.decision, `${name}: Stop must not block for a menu`);
  });
}

test('attended Remote Control (sdk-cli, no flag) stays interactive', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-launch-'));
  const env = { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' };
  const prompt = launcherHook({ hook_event_name: 'UserPromptSubmit', session_id: 'rc', prompt: 'can you look over the diff before I push' }, env, home);
  assert.match(JSON.stringify(prompt), /AskUserQuestion/);
  const out = launcherHook({ hook_event_name: 'Stop', session_id: 'rc', transcript_path: transcript(home, skillTurn('ccc-review')), stop_hook_active: false }, env, home);
  assert.strictEqual(out.decision, 'block');
});

// ── ask mode (default): propose with a reason, ask, then run ──────────────

function askTurn(answer, ranSkill = null) {
  const entries = [
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'please do a code review, review my changes' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'ask1', name: 'AskUserQuestion', input: { questions: [{ question: 'Use /ccc-review?' }] } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'ask1', content: `User has answered your questions: "Use /ccc-review?"="${answer}".` }] } },
  ];
  if (ranSkill) {
    entries.push({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'sk1', name: 'Skill', input: { skill: `commander:${ranSkill}` } }] } });
    entries.push({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'sk1', content: 'loaded' }] } });
  }
  entries.push({ type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } });
  return entries;
}

function events(home) {
  return fs.readFileSync(path.join(home, '.claude', 'commander', 'route-events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}

test('ask (default): proposes the top pick and a runner-up, each with a reason, and asks before running', function () {
  const ctx = routeContext(classify('please do a code review, review my changes'));
  assert.match(ctx, /tier="ask"/);
  assert.match(ctx, /CCC pick: \/ccc-review, [^.]*; the request asks for this job/);
  assert.match(ctx, /Runner-up: reviewer agent, /);
  assert.match(ctx, /AskUserQuestion "Use \/ccc-review\?"/);
  assert.match(ctx, /"No, just answer"/);
  // Each option carries its own action, so picking the runner-up never runs the top pick.
  assert.match(ctx, /Run only the option the user picked \(\/ccc-review: invoke Skill commander:ccc-review; reviewer agent: spawn the reviewer agent\)/);
  assert.match(ctx, /Never run one before the answer/);
  assert.doesNotMatch(ctx, /Clear match|now \(/, 'ask mode never auto-runs a clear match');
  assert.ok(ctx.length <= 1000, `${ctx.length} chars`);
});

test('ask: weak matches below the old 0.55 menu floor are proposed too', async function () {
  const { scoreRoutes, loadRoutes, tierFor, MEDIUM_THRESHOLD } = await import(path.join(__dirname, '..', 'cowork-plugin', 'hooks', 'lib', 'route-scorer.mjs'));
  const prompt = 'help me with the stripe webhook';
  const [top] = scoreRoutes(prompt, loadRoutes());
  assert.ok(top && top.score >= 0.3 && top.score < MEDIUM_THRESHOLD, `expected a 0.3-0.55 top score, got ${top && top.score}`);
  assert.strictEqual(tierFor(scoreRoutes(prompt, loadRoutes()), 'auto'), 'low');
  assert.match(routeContext(classify(prompt)), /tier="ask"/);
});

test('ask: on-demand (hidden) and side-effect skills are proposed, run only after a yes', function () {
  const hidden = routeContext(classify('write my standup for today'));
  assert.match(hidden, /CCC pick: \/ccc-standup, /);
  const standupPath = path.join(__dirname, '..', 'cowork-plugin', 'skills', 'ccc-standup', 'SKILL.md');
  const action = `/ccc-standup: read ${standupPath} and follow it`;
  assert.ok(hidden.includes(action), `Expected "${action}" in ${hidden}`);
  assert.doesNotMatch(hidden, /<id>|never invoke it|user types it/i);
  const deploy = routeContext(classify('should I deploy this branch now or wait'));
  assert.match(deploy, /CCC pick: \/ccc-deploy-check/);
  assert.match(deploy, /Never run one before the answer/);
});

test('ask: Codex uses request_user_input and $ccc-* names; list mode uses a numbered list', function () {
  const codex = routeContext(classify('please do a code review, review my changes', { PLUGIN_ROOT: '/tmp/codex-plugin' }));
  assert.match(codex, /request_user_input "Use \$ccc-review\?"/);
  assert.match(codex, /\(Recommended\)/);
  assert.ok(!codex.includes('AskUserQuestion'));
  assert.match(routeContext(classify('please do a code review, review my changes', { CCC_ROUTE_MENU: 'list' })), /numbered list/);
});

test('ask: a yes that runs the pick is logged accepted', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  runHook({ hook_event_name: 'UserPromptSubmit', session_id: 'stop-test', prompt: 'please do a code review, review my changes' }, { HOME: home });
  stop(home, transcript(home, askTurn('Use /ccc-review', 'ccc-review')));
  const outcome = events(home).find((e) => e.event === 'outcome');
  assert.strictEqual(outcome.accepted, true);
  assert.strictEqual(outcome.route, 'ccc-review');
  assert.strictEqual(outcome.declined, undefined);
});

test('ask: "No, just answer" declines; the route is not proposed again this session', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  const prompt = { hook_event_name: 'UserPromptSubmit', session_id: 'stop-test', prompt: 'please do a code review, review my changes' };
  assert.match(routeContext(runHook(prompt, { HOME: home }).out), /CCC pick: \/ccc-review/);
  stop(home, transcript(home, askTurn('No, just answer')));
  const outcome = events(home).find((e) => e.event === 'outcome');
  assert.strictEqual(outcome.accepted, false);
  assert.strictEqual(outcome.declined, true);
  const again = routeContext(runHook(prompt, { HOME: home }).out) || '';
  assert.doesNotMatch(again, /\/ccc-review|reviewer agent/);
  // Another session still gets the proposal.
  assert.match(routeContext(runHook({ ...prompt, session_id: 'other' }, { HOME: home }).out), /CCC pick: \/ccc-review/);
});

test('ask: tool output quoting the decline label does not decline', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  runHook({ hook_event_name: 'UserPromptSubmit', session_id: 'stop-test', prompt: 'please do a code review, review my changes' }, { HOME: home });
  stop(home, transcript(home, [
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'please do a code review, review my changes' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'cat notes' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'b1', content: 'No, just answer' }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } },
  ]));
  assert.strictEqual(events(home).find((e) => e.event === 'outcome'), undefined);
  assert.match(routeContext(runHook({ hook_event_name: 'UserPromptSubmit', session_id: 'stop-test', prompt: 'please do a code review, review my changes' }, { HOME: home }).out), /CCC pick: \/ccc-review/);
});

test('ask headless: records the pick and reason, proceeds without a menu', function () {
  const { out, home } = runHook({ hook_event_name: 'UserPromptSubmit', session_id: 'h', prompt: 'please do a code review, review my changes' }, { CCC_HEADLESS: '1' });
  const ctx = routeContext(out);
  assert.match(ctx, /Headless, no menu\. CCC pick \(recorded\): \/ccc-review/);
  assert.match(ctx, /invoke Skill commander:ccc-review first and follow it/);
  assert.match(ctx, /Do not ask/);
  assert.doesNotMatch(ctx, /AskUserQuestion|request_user_input/);
  const picked = events(home).find((e) => e.event === 'picked');
  assert.strictEqual(picked.route, 'ccc-review');
  assert.strictEqual(picked.headless, true);
  assert.strictEqual(picked.used, true);
  assert.ok(picked.reason.pattern >= 1);
});

test('ask headless: a pick that needs a person is recorded, not run', function () {
  const { out, home } = runHook({ hook_event_name: 'UserPromptSubmit', session_id: 'h', prompt: 'should I deploy this branch now or wait' }, { CCC_HEADLESS: '1' });
  const ctx = routeContext(out);
  assert.match(ctx, /needs a person's yes, so it is recorded, not run\. Just do the task/);
  assert.doesNotMatch(ctx, /AskUserQuestion|invoke Skill|read .*SKILL\.md/);
  const picked = events(home).find((e) => e.event === 'picked');
  assert.strictEqual(picked.route, 'ccc-deploy-check');
  assert.strictEqual(picked.used, false);
});

test('ask: a work request with no keyword match gets the check-then-ask line; chat stays silent', function () {
  const ctx = routeContext(classify('write a for loop in python'));
  assert.match(ctx, /tier="check"/);
  assert.match(ctx, /one-line reason and ask before using it/);
  assert.doesNotMatch(ctx, /Headless/);
  assert.ok(!classify('what time is it in tokyo').hookSpecificOutput);
});

test('ask headless: a work request with no keyword match gets a check line that never asks; chat stays silent', function () {
  const { out, home } = runHook({ hook_event_name: 'UserPromptSubmit', session_id: 'h', prompt: 'write a for loop in python' }, { CCC_HEADLESS: '1' });
  const ctx = routeContext(out);
  assert.match(ctx, /tier="check"/);
  assert.match(ctx, /Headless, no menu\..*commander:ccc-\* skill.*load it first and follow it/);
  assert.match(ctx, /one that deploys, pushes, publishes, sends messages or writes to a tracker/);
  assert.match(ctx, /needs a person's approval, skip that step and report it/);
  // Every side-effect skill the model can see is named in the exclusion.
  const { routes } = JSON.parse(fs.readFileSync(path.join(__dirname, '../cowork-plugin/hooks/lib/ccc-routes.json'), 'utf8'));
  const barred = routes.filter((r) => r.kind === 'skill' && !r.manual && r.sideEffect).map((r) => r.id);
  assert.ok(barred.includes('ccc-fleet') && barred.includes('ccc-makeover'));
  const never = ctx.match(/Never load ([^.]*)\./)[1].split(/, (?:or )?/);
  for (const id of barred) assert.ok(never.includes(id), id);
  assert.match(ctx, /Do not ask\./);
  assert.doesNotMatch(ctx, /ask before using|No, just answer|AskUserQuestion|request_user_input/);
  const offered = events(home).find((e) => e.event === 'offered');
  assert.strictEqual(offered.route, 'check');
  assert.strictEqual(offered.headless, true);
  assert.ok(!classify('what time is it in tokyo', { CCC_HEADLESS: '1' }).hookSpecificOutput);
});

test('ask headless: the check line bars every workflow the install ships; the Codex build ships none', function () {
  const shipped = fs.readdirSync(path.join(__dirname, '../cowork-plugin/workflows'))
    .filter((f) => f.endsWith('.workflow.js')).map((f) => f.replace('.workflow.js', '')).sort();
  const line = (env) => routeContext(runHook({ hook_event_name: 'UserPromptSubmit', session_id: 'h', prompt: 'write a for loop in python' }, env).out);
  const named = line({ CCC_HEADLESS: '1' }).match(/Never load [^.]*a workflow \(([^)]*)\), or one that/);
  assert.deepStrictEqual(named[1].split(', '), shipped);
  const built = spawnSync(process.execPath, [path.join(__dirname, '../cowork-plugin-codex/hooks/intent-classifier.js')], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'h', prompt: 'write a for loop in python' }),
    env: { ...process.env, HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-route-')), CCC_SOURCE_APP: 'codex', CCC_HEADLESS: '1', CCC_ROUTE_MODE: 'ask' },
    encoding: 'utf8',
  });
  const codex = routeContext(JSON.parse(built.stdout));
  assert.match(codex, /\$ccc-\* skill.*Never load ccc-consensus, ccc-fleet/);
  assert.doesNotMatch(codex, /workflow/);
  assert.doesNotMatch(line({}), /workflow/);
});

test('ask headless: the check line honours declines and needs a written record', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  const stateDir = path.join(home, '.claude', 'commander', 'route-state');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, 'h.json'), JSON.stringify({ declined: ['ccc-review', 'reviewer'] }));
  assert.match(ask(home, 'write a for loop in python', 'h', { CCC_HEADLESS: '1' }), /Do not load ccc-review, reviewer \(declined this session\)/);
  const blocked = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  fs.mkdirSync(path.join(blocked, '.claude', 'commander', 'route-events.jsonl'), { recursive: true });
  assert.strictEqual(ask(blocked, 'write a for loop in python', 'h', { CCC_HEADLESS: '1' }), '');
});

// ── ask mode: Codex review fixes (PR #332 round 1) ─────────────────────────

const REVIEW = 'please do a code review, review my changes';

function ask(home, prompt, session = 'stop-test', env = {}) {
  return routeContext(runHook({ hook_event_name: 'UserPromptSubmit', session_id: session, prompt }, { HOME: home, ...env }).out) || '';
}

function claudeAsk(question, answer, id = 'ask1') {
  return [
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'prompt' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: [{ question, options: [{ label: 'Yes' }, { label: 'No, just answer' }] }] } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: `User has answered your questions: "${question}"="${answer}".` }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } },
  ];
}

test('ask headless: a hidden skill is recorded, never read and followed', function () {
  const { out, home } = runHook({ hook_event_name: 'UserPromptSubmit', session_id: 'h', prompt: 'brainstorm some onboarding ideas' }, { CCC_HEADLESS: '1' });
  const ctx = routeContext(out);
  assert.match(ctx, /\/ccc-brainstorm .*needs a person's yes, so it is recorded, not run/);
  assert.doesNotMatch(ctx, /SKILL\.md|invoke Skill/);
  assert.strictEqual(events(home).find((e) => e.event === 'picked').used, false);
});

test('ask headless: when the record cannot be written, no skill is used', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  fs.mkdirSync(path.join(home, '.claude', 'commander', 'route-events.jsonl'), { recursive: true });
  const ctx = ask(home, REVIEW, 'h', { CCC_HEADLESS: '1' });
  assert.match(ctx, /could not record its skill pick, so use no CCC skill/);
  assert.doesNotMatch(ctx, /invoke Skill|recorded\)/);
});

test('ask: an unrelated question that quotes the decline label does not decline', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  stop(home, transcript(home, claudeAsk('Retain the label No, just answer in documentation?', 'Yes')));
  assert.match(ask(home, REVIEW), /CCC pick: \/ccc-review/);
});

test('ask: overlapping turns decline the route whose question was answered', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  ask(home, 'write my standup for today');
  stop(home, transcript(home, claudeAsk('Use /ccc-review?', 'No, just answer')));
  assert.doesNotMatch(ask(home, REVIEW), /\/ccc-review/);
  assert.match(ask(home, 'write my standup for today'), /CCC pick: \/ccc-standup/);
});

test('ask: a typed reply (the label or the decline number) declines the pending question', function () {
  for (const reply of ['No, just answer', '3']) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
    assert.match(ask(home, REVIEW, 'stop-test', { CCC_ROUTE_MENU: 'list' }), /numbered list/);
    stop(home, transcript(home, [
      { type: 'user', uuid: 'u1', message: { role: 'user', content: REVIEW } },
      { type: 'assistant', message: { content: [{ type: 'text', text: 'Use /ccc-review?\n1. /ccc-review\n2. reviewer agent\n3. No, just answer\nWhich one?' }] } },
    ]));
    assert.strictEqual(ask(home, reply), '', `reply ${reply} gets no routing`);
    assert.doesNotMatch(ask(home, REVIEW), /\/ccc-review/, `reply ${reply} declined`);
  }
  // Any other prompt clears the pending question instead.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  stop(home, transcript(home, [{ type: 'user', uuid: 'u1', message: { role: 'user', content: REVIEW } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'Pick one?' }] } }]));
  ask(home, 'what time is it in tokyo');
  ask(home, 'No, just answer');
  assert.match(ask(home, REVIEW), /CCC pick: \/ccc-review/);
  // A bare "no" may answer another question, so it never declines.
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(other, REVIEW);
  stop(other, transcript(other, [{ type: 'user', uuid: 'u1', message: { role: 'user', content: REVIEW } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'Should I continue?' }] } }]));
  ask(other, 'no');
  assert.match(ask(other, REVIEW), /CCC pick: \/ccc-review/);
});

test('ask: Codex request_user_input output declines', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  const env = { PLUGIN_ROOT: '/tmp/codex-plugin' };
  assert.match(ask(home, REVIEW, 'stop-test', env), /request_user_input "Use \$ccc-review\?" \(if it is unavailable, a numbered list\)/);
  const file = transcript(home, [
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: REVIEW }] } },
    { type: 'response_item', payload: { type: 'function_call', name: 'request_user_input', call_id: 'c1', arguments: JSON.stringify({ questions: [{ question: 'Use $ccc-review?' }] }) } },
    { type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: JSON.stringify({ answers: { 'Use $ccc-review?': 'No, just answer' } }) } },
  ]);
  runHook({ hook_event_name: 'Stop', session_id: 'stop-test', transcript_path: file, stop_hook_active: false }, { HOME: home, ...env });
  assert.doesNotMatch(ask(home, REVIEW, 'stop-test', env), /\$ccc-review/);
});

test('ask: no session id keeps no decline state; distinct ids never share a file', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  runHook({ hook_event_name: 'UserPromptSubmit', prompt: REVIEW }, { HOME: home });
  runHook({ hook_event_name: 'Stop', transcript_path: transcript(home, claudeAsk('Use /ccc-review?', 'No, just answer')), stop_hook_active: false }, { HOME: home });
  assert.match(routeContext(runHook({ hook_event_name: 'UserPromptSubmit', prompt: REVIEW }, { HOME: home }).out), /CCC pick: \/ccc-review/);
  ask(home, REVIEW, 'a.b');
  stop(home, transcript(home, claudeAsk('Use /ccc-review?', 'No, just answer')), { session_id: 'a.b' });
  assert.doesNotMatch(ask(home, REVIEW, 'a.b'), /\/ccc-review/);
  assert.match(ask(home, REVIEW, 'ab'), /CCC pick: \/ccc-review/);
});

test('ask: once every match is declined, no check line re-opens it', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  stop(home, transcript(home, claudeAsk('Use /ccc-review?', 'No, just answer')));
  assert.strictEqual(ask(home, REVIEW), '');
  // A genuine miss still gets the check line, naming what was declined.
  assert.match(ask(home, 'write a for loop in python'), /Do not propose ccc-review, agent:reviewer \(declined this session\)/);
});

test('ask: long blocks shorten reasons, never the actions or skill paths', async function () {
  const s = await import(path.join(__dirname, '..', 'cowork-plugin', 'hooks', 'lib', 'route-scorer.mjs'));
  const routes = s.loadRoutes();
  const prompt = 'adopt commander and commander conventions and reply to the review comments and reply to review comments';
  const ctx = s.renderRouteContext(s.scoreRoutes(prompt, routes), 'ask', 'claude-code', 'ask', {});
  assert.ok(ctx.length <= s.ASK_CONTEXT_CHARS);
  assert.match(ctx, /skills\/ccc-pr-comments\/SKILL\.md and follow it\)/);
  assert.match(ctx, /Never run one before the answer\.\n<\/ccc-route>$/);
  // A label far past the budget still keeps the whole action.
  const long = { ...routes.find((r) => r.id === 'ccc-review'), label: 'x'.repeat(2000) };
  const huge = s.renderAskContext([{ route: long, score: 1, patternHits: 1, terms: ['review'], signals: {} }], 'claude-code', {});
  assert.match(huge, /invoke Skill commander:ccc-review\)\. On "No, just answer"/);
});

// ── ask mode: Codex review fixes (PR #332 round 2) ─────────────────────────

function stateOf(home, session = 'stop-test') {
  return JSON.parse(fs.readFileSync(path.join(home, '.claude', 'commander', 'route-state', `${session}.json`), 'utf8'));
}

test('ask: two prompts submitted at once both keep their offers', async function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  const { spawn } = require('node:child_process');
  const clean = { ...process.env };
  for (const key of ['PLUGIN_ROOT', 'CCC_SOURCE_APP', 'CCC_ROUTE_MODE', 'CCC_ROUTE_MENU']) delete clean[key];
  const runAsync = (prompt) => new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK], { env: { ...clean, HOME: home, USERPROFILE: home, CCC_TELEMETRY: '0' } });
    child.on('exit', resolve);
    child.stdin.end(JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'stop-test', prompt }));
  });
  for (let i = 0; i < 3; i += 1) {
    await Promise.all([runAsync(REVIEW), runAsync('write my standup for today')]);
    const offers = Object.keys(stateOf(home).offers || {});
    assert.ok(offers.includes('Use /ccc-review?') && offers.includes('Use /ccc-standup?'), JSON.stringify(offers));
  }
});

test('ask: answers are matched by exact question and selected label only', function () {
  for (const [question, answer] of [
    ["Do the docs show 'Use /ccc-review?' correctly?", 'No, just answer'],
    ['Use /ccc-review?', 'Keep reviewing; do not choose No, just answer'],
  ]) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
    ask(home, REVIEW);
    stop(home, transcript(home, claudeAsk(question, answer)));
    assert.match(ask(home, REVIEW), /CCC pick: \/ccc-review/, `${question} = ${answer}`);
  }
  // The structured toolUseResult answer is preferred when present.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  const turn = claudeAsk('Use /ccc-review?', 'ignored text');
  turn[2].toolUseResult = { answers: { 'Use /ccc-review?': 'No, just answer' } };
  stop(home, transcript(home, turn));
  assert.doesNotMatch(ask(home, REVIEW), /\/ccc-review/);
});

test('ask: an explicit Codex decline wins over an earlier run of the same skill', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  const env = { PLUGIN_ROOT: '/tmp/codex-plugin' };
  fs.mkdirSync(path.join(home, '.claude', 'commander'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'commander', 'skill-runs.jsonl'), JSON.stringify({ ts: new Date(Date.now() - 60000).toISOString(), session_id: 'stop-test', skill: 'ccc-review' }) + '\n');
  ask(home, REVIEW, 'stop-test', env);
  const file = transcript(home, [
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: REVIEW }] } },
    { type: 'response_item', payload: { type: 'function_call', name: 'request_user_input', call_id: 'c1', arguments: JSON.stringify({ questions: [{ id: 'q1', question: 'Use $ccc-review?' }] }) } },
    { type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: JSON.stringify({ answers: { q1: { answers: ['No, just answer'] } } }) } },
  ]);
  runHook({ hook_event_name: 'Stop', session_id: 'stop-test', transcript_path: file, stop_hook_active: false }, { HOME: home, ...env });
  const outcome = events(home).find((e) => e.event === 'outcome');
  assert.strictEqual(outcome.declined, true);
  assert.strictEqual(outcome.accepted, false);
  assert.doesNotMatch(ask(home, REVIEW, 'stop-test', env), /\$ccc-review/);
});

test('ask: a typed decline needs a live menu shown as text, and is consumed once', function () {
  const menu = [{ type: 'user', uuid: 'u1', message: { role: 'user', content: REVIEW } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'Use /ccc-review?\n1. /ccc-review\n2. reviewer agent\n3. No, just answer' }] } }];
  const plain = [{ type: 'user', uuid: 'u2', message: { role: 'user', content: 'hello' } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'What number would you like?' }] } }];
  // Re-armed by a later Stop? No: the pending menu is consumed by "hello".
  let home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  stop(home, transcript(home, menu));
  ask(home, 'hello');
  stop(home, transcript(home, plain));
  ask(home, '3');
  assert.match(ask(home, REVIEW), /CCC pick: \/ccc-review/);
  // A reply that never showed the menu does not arm the number.
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  stop(home, transcript(home, plain));
  ask(home, '3');
  assert.match(ask(home, REVIEW), /CCC pick: \/ccc-review/);
  // An offer past its 30-minute life no longer takes a typed decline.
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  stop(home, transcript(home, menu));
  const file = path.join(home, '.claude', 'commander', 'route-state', 'stop-test.json');
  const st = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const o of Object.values(st.offers)) o.at = new Date(Date.now() - 31 * 60000).toISOString();
  fs.writeFileSync(file, JSON.stringify(st));
  ask(home, '3');
  assert.match(ask(home, REVIEW), /CCC pick: \/ccc-review/);
});

test('ask: the runner-up dropped to fit is not shown or remembered', async function () {
  const s = await import(path.join(__dirname, '..', 'cowork-plugin', 'hooks', 'lib', 'route-scorer.mjs'));
  const routes = s.loadRoutes();
  const top = { route: { ...routes.find((r) => r.id === 'ccc-review'), label: 'y'.repeat(300) }, score: 1, patternHits: 1, terms: [], signals: {} };
  // A hidden runner-up whose SKILL.md path alone is past the budget (a deep install path).
  const deep = `ccc-standup-${'z'.repeat(900)}`;
  const second = { route: { ...routes.find((r) => r.id === 'ccc-standup'), id: deep, invoke: `/${deep}`, manual: true }, score: 0.9, patternHits: 1, terms: [], signals: {} };
  const block = s.renderAskBlock([top, second], 'claude-code', {});
  assert.deepStrictEqual(block.shown.map((c) => c.route.id), ['ccc-review']);
  assert.doesNotMatch(block.text, /ccc-standup/);
  assert.match(block.text, /\/ccc-review \/ "No, just answer"/);
});

test('ask: a literal id equal to another id\'s hashed file name gets its own state', function () {
  const { createHash } = require('node:crypto');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW, 'a.b');
  stop(home, transcript(home, claudeAsk('Use /ccc-review?', 'No, just answer')), { session_id: 'a.b' });
  const twin = `ab-${createHash('sha256').update('a.b').digest('hex').slice(0, 16)}`;
  assert.match(ask(home, REVIEW, twin), /CCC pick: \/ccc-review/);
});

test('ask: the check line names every declined route', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, 'hi');
  const file = path.join(home, '.claude', 'commander', 'route-state', 'stop-test.json');
  const ids = Array.from({ length: 12 }, (_, i) => `ccc-x${i}`);
  fs.writeFileSync(file, JSON.stringify({ declined: ids }));
  const ctx = ask(home, 'write a for loop in python');
  for (const id of ids) assert.ok(ctx.includes(id), id);
});

test('ask headless: a record-only pick whose record failed does not claim a record', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  fs.mkdirSync(path.join(home, '.claude', 'commander', 'route-events.jsonl'), { recursive: true });
  const ctx = ask(home, 'brainstorm some onboarding ideas', 'h', { CCC_HEADLESS: '1' });
  assert.match(ctx, /could not record its skill pick/);
  assert.doesNotMatch(ctx, /is recorded|SKILL\.md/);
});

// ── ask mode: Codex review fixes (PR #332 round 3) ─────────────────────────

function routeStateDir(home) {
  return path.join(home, '.claude', 'commander', 'route-state');
}

test('ask: a hook that cannot take the session lock still routes but writes no state; a dead lock is reclaimed', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  const lock = path.join(routeStateDir(home), 'stop-test.json.lock');
  fs.mkdirSync(lock, { recursive: true });
  fs.writeFileSync(path.join(lock, 'owner'), 'someone-else');
  const started = Date.now();
  assert.match(ask(home, REVIEW), /CCC pick: \/ccc-review/);
  assert.ok(Date.now() - started < 4500, 'waits at most about 1.5 s for the lock');
  assert.ok(!fs.existsSync(path.join(routeStateDir(home), 'stop-test.json')), 'no write without the lock');
  assert.strictEqual(fs.readFileSync(path.join(lock, 'owner'), 'utf8'), 'someone-else', 'the live holder keeps its lock');
  // Older than any hook can live: reclaimed, and the offer is saved.
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(path.join(lock, 'owner'), old, old);
  ask(home, REVIEW);
  assert.ok(stateOf(home).offers['Use /ccc-review?']);
  assert.ok(!fs.existsSync(lock), 'released after use');
});

test('ask: a Codex numbered menu shown as text takes a typed decline', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  const env = { PLUGIN_ROOT: '/tmp/codex-plugin' };
  ask(home, REVIEW, 'stop-test', env);
  const file = transcript(home, [
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: REVIEW }] } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Use $ccc-review?\n1. $ccc-review\n2. reviewer agent\n3. No, just answer' }] } },
  ]);
  runHook({ hook_event_name: 'Stop', session_id: 'stop-test', transcript_path: file, stop_hook_active: false }, { HOME: home, ...env });
  ask(home, '3', 'stop-test', env);
  assert.doesNotMatch(ask(home, REVIEW, 'stop-test', env), /\$ccc-review/);
});

test('ask: a text menu arms only the offer it shows; a sentence quoting the label arms none', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  ask(home, 'write my standup for today');
  stop(home, transcript(home, [{ type: 'user', uuid: 'u1', message: { role: 'user', content: REVIEW } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'Use /ccc-review?\n1. /ccc-review\n2. reviewer agent\n3. No, just answer' }] } }]));
  ask(home, 'No, just answer');
  assert.doesNotMatch(ask(home, REVIEW), /\/ccc-review/);
  assert.match(ask(home, 'write my standup for today'), /CCC pick: \/ccc-standup/);

  const doc = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(doc, REVIEW);
  stop(doc, transcript(doc, [{ type: 'user', uuid: 'u1', message: { role: 'user', content: REVIEW } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'The docs call the last option "No, just answer". How many copies do you need?' }] } }]));
  ask(doc, '3');
  assert.match(ask(doc, REVIEW), /CCC pick: \/ccc-review/);
});

test('ask: prose that quotes the question and the label, without the numbered menu, arms nothing', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, 'write my standup for today');
  stop(home, transcript(home, [{ type: 'user', uuid: 'u1', message: { role: 'user', content: 'write my standup for today' } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'The documentation for /ccc-standup says "Use /ccc-standup?" ends with "No, just answer". How many examples should I include?' }] } }]));
  ask(home, '2');
  assert.match(ask(home, 'write my standup for today'), /CCC pick: \/ccc-standup/);
});

test('ask: a text menu with code-formatted names still takes a typed decline (Claude and Codex)', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, 'write my standup for today');
  stop(home, transcript(home, [{ type: 'user', uuid: 'u1', message: { role: 'user', content: 'write my standup for today' } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'Use `/ccc-standup`?\n1. `/ccc-standup`\n   Drafts today\'s update from recent work:\n   1. Read recent work.\n   2. Draft the update.\n2. **No, just answer**' }] } }]));
  ask(home, '2');
  assert.doesNotMatch(ask(home, 'write my standup for today'), /\/ccc-standup/);

  const codex = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  const env = { PLUGIN_ROOT: '/tmp/codex-plugin' };
  ask(codex, 'write my standup for today', 'stop-test', env);
  const file = transcript(codex, [
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'write my standup for today' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Use `$ccc-standup`?\n\n1. `$ccc-standup`\n   Drafts today\'s update from recent work.\n2. No, just answer' }] } },
  ]);
  runHook({ hook_event_name: 'Stop', session_id: 'stop-test', transcript_path: file, stop_hook_active: false }, { HOME: codex, ...env });
  ask(codex, '2', 'stop-test', env);
  assert.doesNotMatch(ask(codex, 'write my standup for today', 'stop-test', env), /ccc-standup/);
});

test('ask: other turns\' Stops never drop an open offer before its own answer', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  ask(home, 'write my standup for today');
  stop(home, transcript(home, claudeAsk('Use /ccc-review?', 'No, just answer')));
  stop(home, transcript(home, [{ type: 'user', uuid: 'u9', message: { role: 'user', content: 'hello' } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'Hi.' }] } }]));
  stop(home, transcript(home, claudeAsk('Use /ccc-standup?', 'No, just answer', 'ask2')));
  assert.doesNotMatch(ask(home, 'write my standup for today'), /\/ccc-standup/);
});

test('ask: a Claude skill run timed before the offer does not accept it', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  ask(home, REVIEW);
  const before = new Date(Date.now() - 120000).toISOString();
  const turn = skillTurn('ccc-review').map((e) => ({ ...e, timestamp: before }));
  stop(home, transcript(home, turn));
  assert.strictEqual(events(home).find((e) => e.event === 'outcome'), undefined);
  assert.ok(stateOf(home).offers['Use /ccc-review?'], 'offer still open');
});

test('Stop: pruning removes old state files and dead locks, keeps other entries, and survives a bad entry', function () {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-'));
  const dir = routeStateDir(home);
  fs.mkdirSync(path.join(dir, 'a-old.json.lock'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'q-agents'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'b-old.json'), '{}');
  const ancient = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000);
  for (const name of ['a-old.json.lock', 'q-agents', 'b-old.json']) fs.utimesSync(path.join(dir, name), ancient, ancient);
  stop(home, transcript(home, skillTurn('ccc-review')));
  assert.ok(!fs.existsSync(path.join(dir, 'b-old.json')), 'expired state file removed');
  assert.ok(!fs.existsSync(path.join(dir, 'a-old.json.lock')), 'dead lock removed');
  assert.ok(fs.existsSync(path.join(dir, 'q-agents')), 'subagent queue left alone');
});
