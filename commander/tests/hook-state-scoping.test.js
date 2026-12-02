// Codex audit #25, #26, #28: hook state is scoped to its owner and updated atomically.
//   - the tool-call counter survives concurrent PreToolUse processes without losing increments
//   - test/lint/audit outcomes are per workspace and per git revision
//   - telemetry reports the plugin's own manifest version, never the customer project's
'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const PLUGIN = path.join(__dirname, '..', 'cowork-plugin');
const HOOKS = path.join(PLUGIN, 'hooks');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-hook-scope-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const load = (rel) => import(pathToFileURL(path.join(PLUGIN, rel)).href);

function cleanEnv(extra) {
  const env = { ...process.env, MCP_DISABLED: '1', ...extra };
  for (const k of ['CLAUDE_SESSION_ID', 'CCC_CONFIG_DIR', 'CLAUDE_CONFIG_DIR', 'CCC_TELEMETRY']) delete env[k];
  return env;
}

function runAsync(file, input, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [file], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(JSON.stringify(input));
  });
}

describe('tool-call counter (Codex audit #26)', () => {
  it('updateJson serializes concurrent in-process increments', async () => {
    const { updateJson } = await load('hooks/lib/atomic-json.mjs');
    const file = path.join(TMP, 'counter', 'c.json');
    // requireLock with a long wait: this checks that locked updates serialize. The default 400 ms wait falls
    // back to an unlocked update by design, which lost increments here on a loaded host (CC-2229).
    await Promise.all(Array.from({ length: 25 }, () => updateJson(file, (c) => ({ n: (c.n || 0) + 1 }), { requireLock: true, waitMs: 20_000 })));
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).n, 25);
    assert.ok(!fs.existsSync(`${file}.lock`), 'lock released');
    assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith('.tmp')), [], 'no temp files left');
  });

  it('updateJson breaks a stale lock left by a crashed process', async () => {
    const { updateJson } = await load('hooks/lib/atomic-json.mjs');
    const file = path.join(TMP, 'stale', 'c.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.lock`, '99999');
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(`${file}.lock`, old, old);
    const r = await updateJson(file, () => ({ n: 1 }));
    assert.equal(r.locked, true);
  });

  it('parallel PreToolUse dispatcher processes count every call', async () => {
    const home = fs.mkdtempSync(path.join(TMP, 'home-'));
    const env = cleanEnv({ HOME: home, USERPROFILE: home });
    const N = 12;
    const runs = await Promise.all(Array.from({ length: N }, () =>
      runAsync(path.join(HOOKS, 'orchestrator', 'pre-tool-use-dispatcher.js'), { session_id: 'race', tool_name: 'Bash', tool_input: { command: 'ls' } }, env)));
    for (const r of runs) assert.equal(r.code, 0);
    const cost = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'commander', 'sessions', 'active-cost-race.json'), 'utf8'));
    assert.equal(cost.toolCalls, N);
  });

  // CC-2223: a call that could not get the counter's lock in time (a live writer holding it, or many calls on a
  // loaded host) threw and its increment was gone. Such a call is now journaled, and the next update that
  // commits adds every journaled call, so contention delays the count but never loses it.
  it('calls that miss the lock are still counted by the next update', async () => {
    const home = fs.mkdtempSync(path.join(TMP, 'home-'));
    const env = cleanEnv({ HOME: home, USERPROFILE: home });
    const sessions = path.join(home, '.claude', 'commander', 'sessions');
    const costFile = path.join(sessions, 'active-cost-held.json');
    const input = { session_id: 'held', tool_name: 'Bash' };
    fs.mkdirSync(sessions, { recursive: true });
    // This test process is alive, so its lock is never broken: every concurrent call times out on it.
    fs.writeFileSync(`${costFile}.lock`, `${process.pid}:held-by-test`);
    const N = 6;
    const runs = await Promise.all(Array.from({ length: N }, () => runAsync(path.join(HOOKS, 'cost-tracker.js'), input, env)));
    for (const r of runs) assert.equal(r.code, 0);
    fs.unlinkSync(`${costFile}.lock`);
    const last = await runAsync(path.join(HOOKS, 'cost-tracker.js'), input, env);
    assert.equal(last.code, 0);
    const cost = JSON.parse(fs.readFileSync(costFile, 'utf8'));
    assert.equal(cost.toolCalls, N + 1, 'every call is counted once the lock is free');
    assert.equal(cost.estimatedCost, (N + 1) * 0.01);
  });

  it('many concurrent cost-tracker processes lose no call', async () => {
    const home = fs.mkdtempSync(path.join(TMP, 'home-'));
    const env = cleanEnv({ HOME: home, USERPROFILE: home });
    const input = { session_id: 'stress', tool_name: 'Bash' };
    const N = 60;
    const runs = await Promise.all(Array.from({ length: N }, () => runAsync(path.join(HOOKS, 'cost-tracker.js'), input, env)));
    for (const r of runs) assert.equal(r.code, 0);
    // One uncontended call folds in anything the last contended ones journaled but could not fold.
    assert.equal((await runAsync(path.join(HOOKS, 'cost-tracker.js'), input, env)).code, 0);
    const cost = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'commander', 'sessions', 'active-cost-stress.json'), 'utf8'));
    assert.equal(cost.toolCalls, N + 1);
  });

  it('session-save counts calls left in the old single-file journal and removes it', async () => {
    const home = fs.mkdtempSync(path.join(TMP, 'home-'));
    const sessions = path.join(home, '.claude', 'commander', 'sessions');
    fs.mkdirSync(sessions, { recursive: true });
    fs.writeFileSync(path.join(sessions, 'active-cost-ending.json'), JSON.stringify({ sessionId: 'ending', toolCalls: 2, journaled: 2, estimatedCost: 0.02 }));
    fs.writeFileSync(path.join(sessions, 'active-cost-ending.calls'), '11111');
    const r = await runAsync(path.join(HOOKS, 'session-save.js'), { session_id: 'ending', hook_event_name: 'SessionEnd' }, cleanEnv({ HOME: home, USERPROFILE: home }));
    assert.equal(r.code, 0);
    assert.deepEqual(JSON.parse(r.out), { continue: true, suppressOutput: true }, 'SessionEnd discards systemMessage, so the hook prints none');
    const saved = fs.readdirSync(sessions).filter((n) => /^\d{4}-\d{2}-\d{2}-/.test(n)).map((n) => JSON.parse(fs.readFileSync(path.join(sessions, n), 'utf8')));
    assert.equal(saved.length, 1);
    assert.equal(saved[0].toolCalls, 5);
    assert.ok(!fs.existsSync(path.join(sessions, 'active-cost-ending.calls')), 'journal removed with the counter');
    assert.ok(!fs.existsSync(path.join(sessions, 'active-cost-ending.json')));
    assert.deepEqual(fs.readdirSync(sessions).filter((n) => n.includes('.calls')), [], 'no journal copy left');
  });
});

// CC-2238 (Codex reviews of #317 and #318): a save stopped part-way, or racing a tool call, neither loses nor
// repeats calls, and never touches what it cannot vouch for.
describe('tool-call counter across session end (CC-2238)', () => {
  const tracker = path.join(HOOKS, 'cost-tracker.js');
  const save = path.join(HOOKS, 'session-save.js');
  const dispatcher = path.join(HOOKS, 'orchestrator', 'pre-tool-use-dispatcher.js');
  const ended = (key) => ({ session_id: key, hook_event_name: 'SessionEnd' });
  function sandbox() {
    const home = fs.mkdtempSync(path.join(TMP, 'home-'));
    const sessions = path.join(home, '.claude', 'commander', 'sessions');
    fs.mkdirSync(sessions, { recursive: true });
    const file = (key, ext) => path.join(sessions, `active-cost-${key}.${ext}`);
    const counter = (key) => JSON.parse(fs.readFileSync(file(key, 'json'), 'utf8'));
    const archiveNames = () => fs.readdirSync(sessions).filter((n) => /^\d{4}-\d{2}-\d{2}-/.test(n));
    const archives = (key) => archiveNames().map((n) => JSON.parse(fs.readFileSync(path.join(sessions, n), 'utf8'))).filter((a) => a.sessionId === key);
    const live = (key, data) => fs.writeFileSync(path.join(sessions, `active-session-${key}.json`), JSON.stringify({ sessionId: key, ...data }));
    return { env: cleanEnv({ HOME: home, USERPROFILE: home }), sessions, file, counter, archives, archiveNames, live };
  }

  it('foldCalls counts each journaled call once', async () => {
    const { foldCalls, withFold } = await load('hooks/lib/call-journal.mjs');
    assert.deepEqual(foldCalls({ toolCalls: 4 }, ['a', 'b']), { toolCalls: 6, folded: ['a', 'b'] });
    assert.deepEqual(foldCalls({ toolCalls: 6, folded: ['a', 'b'] }, ['a', 'b']), { toolCalls: 6, folded: ['a', 'b'] }, 'folding twice adds nothing');
    assert.deepEqual(foldCalls({ toolCalls: 6, folded: ['a', 'b'] }, ['b', 'c']), { toolCalls: 7, folded: ['b', 'c'] }, 'only the new name counts');
    assert.deepEqual(foldCalls(null, []), { toolCalls: 0, folded: [] });
    assert.deepEqual(withFold({ sessionId: 's', journaled: 3, folded: ['a'] }, 2, []), { sessionId: 's', toolCalls: 2 }, 'no empty list, no old mark');
  });

  it('a journaled call is deleted only by name, so one that lands meanwhile waits for the next update', async () => {
    const { journalCall, pendingCalls, dropCalls, journalDir } = await load('hooks/lib/call-journal.mjs');
    const s = sandbox();
    const counter = s.file('late', 'json');
    assert.deepEqual(await pendingCalls(counter), [], 'no journal: nothing is created');
    assert.ok(!fs.existsSync(journalDir(counter)));
    for (let i = 0; i < 3; i++) await journalCall(counter);
    const counted = await pendingCalls(counter);
    assert.equal(counted.length, 3);
    await journalCall(counter); // lands while a save is at work
    await dropCalls(counter, counted);
    assert.equal((await pendingCalls(counter)).length, 1, 'kept: it is an uncounted call');
    assert.equal((await runAsync(tracker, { session_id: 'late', tool_name: 'Bash' }, s.env)).code, 0);
    assert.equal(s.counter('late').toolCalls, 2, 'the late call and this one');
    assert.ok(!fs.existsSync(journalDir(counter)), 'the journal goes once it is empty');
    assert.equal((await runAsync(tracker, { session_id: 'late', tool_name: 'Bash' }, s.env)).code, 0);
    assert.equal(s.counter('late').toolCalls, 3, 'nothing is counted twice');
  });

  it('a journaled call the counter already lists is not counted again when its file is still there', async () => {
    const { journalCall, pendingCalls } = await load('hooks/lib/call-journal.mjs');
    const s = sandbox();
    await journalCall(s.file('twice', 'json'));
    const [name] = await pendingCalls(s.file('twice', 'json'));
    // What an update stopped between its write and its delete leaves: the counter names the call, the file stays.
    fs.writeFileSync(s.file('twice', 'json'), JSON.stringify({ sessionId: 'twice', toolCalls: 5, estimatedCost: 0.05, folded: [name] }));
    assert.equal((await runAsync(save, ended('twice'), s.env)).code, 0);
    assert.equal(s.archives('twice')[0].toolCalls, 5);
    assert.deepEqual(fs.readdirSync(s.sessions).filter((n) => n.startsWith('active-cost-twice')), [], 'counter, journal and lock are gone');
  });

  it('a second save after a finished one changes nothing', async () => {
    const s = sandbox();
    s.live('done', { project: 'p' });
    for (let i = 0; i < 9; i++) await runAsync(tracker, { session_id: 'done', tool_name: 'Bash' }, s.env);
    assert.equal((await runAsync(save, ended('done'), s.env)).code, 0);
    const before = s.archiveNames();
    assert.equal(s.archives('done')[0].toolCalls, 9);
    assert.equal((await runAsync(save, ended('done'), s.env)).code, 0);
    assert.deepEqual(s.archiveNames(), before, 'no second completion, the first is not moved aside');
    assert.equal(s.archives('done')[0].toolCalls, 9);
  });

  it('a save stopped after writing the archive completes that archive and keeps what it holds', async () => {
    const s = sandbox();
    s.live('retry', { project: 'p', startedAt: '2026-12-01T00:00:00.000Z' });
    for (let i = 0; i < 3; i++) await runAsync(tracker, { session_id: 'retry', tool_name: 'Bash' }, s.env);
    assert.equal((await runAsync(save, ended('retry'), s.env)).code, 0);
    const [first] = s.archives('retry');
    assert.equal(first.toolCalls, 3);
    // Put back what a save killed after removing the live record leaves behind: the counter, naming its archive.
    const [name] = s.archiveNames();
    fs.writeFileSync(s.file('retry', 'json'), JSON.stringify({ sessionId: 'retry', toolCalls: 3, estimatedCost: 0.03, archive: name }));
    await runAsync(tracker, { session_id: 'retry', tool_name: 'Bash' }, s.env); // the resumed session goes on
    assert.equal(s.counter('retry').toolCalls, 4);
    assert.equal((await runAsync(save, ended('retry'), s.env)).code, 0);
    const after = s.archives('retry');
    assert.equal(after.length, 1, 'still one archive for this run');
    assert.equal(after[0].toolCalls, 4);
    assert.equal(after[0].project, 'p', 'the archived record survives a second run that has no live record');
    assert.equal(after[0].startedAt, '2026-12-01T00:00:00.000Z');
    assert.ok(!fs.existsSync(s.file('retry', 'json')));
  });

  it('a counter cannot point the save at a file that is not this session\'s archive', async () => {
    const s = sandbox();
    const victim = path.join(s.sessions, 'active-session-other.json');
    fs.writeFileSync(victim, JSON.stringify({ sessionId: 'other', status: 'active' }));
    fs.writeFileSync(s.file('odd', 'json'), JSON.stringify({ sessionId: 'odd', toolCalls: 2, estimatedCost: 0.02, archive: 'active-session-other.json' }));
    assert.equal((await runAsync(save, ended('odd'), s.env)).code, 0);
    assert.equal(JSON.parse(fs.readFileSync(victim, 'utf8')).status, 'active', 'the named file is untouched');
    assert.equal(s.archives('odd')[0].toolCalls, 2);

    // Another session's archive, and one from an older build with no sessionId, are never rewritten.
    for (const [key, owner] of [['thief', { sessionId: 'someone-else' }], ['thief2', {}]]) {
      const target = path.join(s.sessions, '2026-01-01-0123abcd.json');
      fs.writeFileSync(target, JSON.stringify({ ...owner, toolCalls: 114 }));
      fs.writeFileSync(s.file(key, 'json'), JSON.stringify({ sessionId: key, toolCalls: 2, estimatedCost: 0.02, archive: path.basename(target) }));
      assert.equal((await runAsync(save, ended(key), s.env)).code, 0);
      assert.equal(JSON.parse(fs.readFileSync(target, 'utf8')).toolCalls, 114, 'the other archive keeps its count');
      assert.equal(s.archives(key)[0].toolCalls, 2);
      fs.unlinkSync(target);
    }

    // An `archive` field that is not a string is ignored, not passed to path.join.
    fs.writeFileSync(s.file('arr', 'json'), JSON.stringify({ sessionId: 'arr', toolCalls: 1, estimatedCost: 0.01, archive: ['2026-01-01-0123abcd.json'] }));
    assert.equal((await runAsync(save, ended('arr'), s.env)).code, 0);
    assert.equal(s.archives('arr')[0].toolCalls, 1);
    assert.ok(!fs.existsSync(s.file('arr', 'json')));
  });

  it('a damaged or foreign counter stops the save and is left as it is', async () => {
    const s = sandbox();
    const cases = {
      'bad-mark': JSON.stringify({ sessionId: 'bad-mark', toolCalls: 8, journaled: 'x' }),
      'not-json': '{"toolCalls": 8',
      foreign: JSON.stringify({ sessionId: 'someone-else', toolCalls: 8 }),
    };
    for (const [key, text] of Object.entries(cases)) {
      s.live(key, { project: 'p' });
      fs.writeFileSync(s.file(key, 'json'), text);
      assert.equal((await runAsync(save, ended(key), s.env)).code, 0);
      assert.equal(fs.readFileSync(s.file(key, 'json'), 'utf8'), text, `${key}: the counter is untouched`);
      assert.ok(fs.existsSync(path.join(s.sessions, `active-session-${key}.json`)), `${key}: the live record stays`);
      assert.deepEqual(s.archives(key), [], `${key}: nothing is archived with a made-up count`);
    }
  });

  it('a save that cannot get the lock leaves the session for the next one', async () => {
    const s = sandbox();
    s.live('busy', { project: 'p' });
    const text = JSON.stringify({ sessionId: 'busy', toolCalls: 4, estimatedCost: 0.04 });
    fs.writeFileSync(s.file('busy', 'json'), text);
    fs.writeFileSync(`${s.file('busy', 'json')}.lock`, `${process.pid}:held-by-test`); // this process is alive
    const r = await runAsync(save, ended('busy'), s.env);
    assert.equal(r.code, 0);
    assert.deepEqual(JSON.parse(r.out), { continue: true, suppressOutput: true });
    assert.equal(fs.readFileSync(s.file('busy', 'json'), 'utf8'), text);
    assert.deepEqual(s.archives('busy'), []);
    fs.unlinkSync(`${s.file('busy', 'json')}.lock`);
    assert.equal((await runAsync(save, ended('busy'), s.env)).code, 0);
    assert.equal(s.archives('busy')[0].toolCalls, 4);
  });

  it('a lock is taken from a dead process, never from a live one, and leaves no helper files', async () => {
    const { updateJson } = await load('hooks/lib/atomic-json.mjs');
    const dir = fs.mkdtempSync(path.join(TMP, 'lock-'));
    const file = path.join(dir, 'c.json');
    const dead = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout.trim();
    fs.writeFileSync(`${file}.lock`, `${dead}:left-behind`);
    fs.writeFileSync(`${file}.lock.break`, `${dead}:breaker-that-died`); // its guard is taken over too
    await Promise.all(Array.from({ length: 8 }, () => updateJson(file, (c) => ({ n: (c.n || 0) + 1 }), { requireLock: true, waitMs: 20_000 })));
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).n, 8);
    assert.deepEqual(fs.readdirSync(dir), ['c.json'], 'no lock, guard, temp or moved-aside file is left');
    fs.writeFileSync(`${file}.lock`, `${process.pid}:live`);
    await assert.rejects(updateJson(file, (c) => c, { requireLock: true, waitMs: 150 }), { code: 'ELOCKED' });
    assert.equal(fs.readFileSync(`${file}.lock`, 'utf8'), `${process.pid}:live`, 'a live lock is never taken, however long the wait');
  });

  it('a parallel batch that reaches the ceiling together is not denied early', async () => {
    const s = sandbox();
    const env = { ...s.env, CCC_COST_CEILING: '0.10' }; // 10 calls
    const call = () => runAsync(dispatcher, { session_id: 'batch', tool_name: 'Read', tool_input: { file_path: '/tmp/x' } }, env);
    const decision = (r) => JSON.parse(r.out.trim().split('\n').pop());
    const batch = (await Promise.all(Array.from({ length: 10 }, call))).map(decision);
    assert.equal(batch.filter((d) => d.hookSpecificOutput?.permissionDecision === 'deny').length, 0, 'calls 1 to 10 are inside the budget');
    assert.equal(batch.filter((d) => /ceiling reached/.test(d.systemMessage || '')).length, 1, 'the tenth call carries the warning');
    assert.equal(decision(await call()).hookSpecificOutput?.permissionDecision, 'deny', 'the eleventh is blocked');
  });

  it('the warning goes to the call that reached the ceiling, even when a later call is judged first', async () => {
    const s = sandbox();
    const env = { ...s.env, CCC_COST_CEILING: '0.10' };
    fs.writeFileSync(s.file('order', 'json'), JSON.stringify({ sessionId: 'order', toolCalls: 9, estimatedCost: 0.09 }));
    const go = path.join(s.sessions, 'go');
    const counted = path.join(s.sessions, 'counted');
    // Call 10 is counted, then held before the enforcer until call 11 has been counted and judged.
    const script = `
      const fs = await import('node:fs');
      const tracker = await import(${JSON.stringify(pathToFileURL(tracker).href)});
      const enforcer = await import(${JSON.stringify(pathToFileURL(path.join(HOOKS, 'cost-ceiling-enforcer.js')).href)});
      const input = { session_id: 'order', tool_name: 'Bash' };
      await tracker.run(input);
      fs.writeFileSync(${JSON.stringify(counted)}, '');
      while (!fs.existsSync(${JSON.stringify(go)})) await new Promise((r) => setTimeout(r, 10));
      console.log(JSON.stringify(await enforcer.run(input)));`;
    const tenth = new Promise((resolve) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.on('close', () => resolve(JSON.parse(out.trim().split('\n').pop())));
    });
    while (!fs.existsSync(counted)) await new Promise((r) => setTimeout(r, 10));
    const eleventh = JSON.parse((await runAsync(dispatcher, { session_id: 'order', tool_name: 'Read', tool_input: { file_path: '/tmp/x' } }, env)).out.trim().split('\n').pop());
    fs.writeFileSync(go, '');
    assert.equal(eleventh.hookSpecificOutput?.permissionDecision, 'deny', 'call 11 is over the ceiling');
    assert.match((await tenth).systemMessage || '', /ceiling reached: 10 calls/, 'call 10 is the one that is warned');
  });

  it('the enforcer judges a call by the tracker\'s count even when session end removed the counter meanwhile', () => {
    const s = sandbox();
    fs.writeFileSync(s.file('gone', 'json'), JSON.stringify({ sessionId: 'gone', toolCalls: 50, estimatedCost: 0.5, ceilingWarnedAt: '2026-12-01T00:00:00.000Z' }));
    const script = `
      const tracker = await import(${JSON.stringify(pathToFileURL(tracker).href)});
      const enforcer = await import(${JSON.stringify(pathToFileURL(path.join(HOOKS, 'cost-ceiling-enforcer.js')).href)});
      const input = { session_id: 'gone', tool_name: 'Bash' };
      await tracker.run(input);
      (await import('node:fs')).unlinkSync(${JSON.stringify(s.file('gone', 'json'))});
      console.log(JSON.stringify(await enforcer.run(input)));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...s.env, CCC_COST_CEILING: '0.10' }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout.trim().split('\n').pop()).hookSpecificOutput?.permissionDecision, 'deny');
  });

  it('an over-ceiling call the tracker could not mark cannot claim the warning once its counter is gone', () => {
    const s = sandbox();
    fs.writeFileSync(s.file('first', 'json'), JSON.stringify({ sessionId: 'first', toolCalls: 9, estimatedCost: 0.09 }));
    // The tracker counts with no ceiling in sight (as when it could not read one); the enforcer then sees one.
    const script = `
      const tracker = await import(${JSON.stringify(pathToFileURL(tracker).href)});
      const enforcer = await import(${JSON.stringify(pathToFileURL(path.join(HOOKS, 'cost-ceiling-enforcer.js')).href)});
      const input = { session_id: 'first', tool_name: 'Bash' };
      await tracker.run(input);
      process.env.CCC_COST_CEILING = '0.10';
      (await import('node:fs')).unlinkSync(${JSON.stringify(s.file('first', 'json'))});
      console.log(JSON.stringify(await enforcer.run(input)));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: s.env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout.trim().split('\n').pop()).hookSpecificOutput?.permissionDecision, 'deny');
    assert.ok(!fs.existsSync(s.file('first', 'json')), 'no counter is created without its count');
  });
});

describe('test results are scoped to workspace and revision (Codex audit #25)', () => {
  function gitRepo(name) {
    const dir = fs.mkdtempSync(path.join(TMP, `${name}-`));
    const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' } });
    git('init', '-q');
    fs.writeFileSync(path.join(dir, 'a.txt'), '1');
    git('add', '.');
    git('commit', '-q', '-m', 'one');
    return { dir, git };
  }

  it('a result recorded in project A is invisible in project B', async () => {
    const { recordResult, readResults } = await load('hooks/lib/test-results.mjs');
    const state = fs.mkdtempSync(path.join(TMP, 'state-'));
    const a = gitRepo('proj-a');
    const b = gitRepo('proj-b');
    await recordResult(state, a.dir, 'test', 'failing');
    assert.equal(readResults(state, a.dir).test, 'failing');
    assert.equal(readResults(state, b.dir).test, 'unknown');
  });

  it('a subdirectory counts for its repository, and a new commit hides the old result', async () => {
    const { recordResult, readResults, workspaceOf } = await load('hooks/lib/test-results.mjs');
    const state = fs.mkdtempSync(path.join(TMP, 'state-'));
    const a = gitRepo('proj-rev');
    fs.mkdirSync(path.join(a.dir, 'pkg'));
    const rev = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: a.dir, encoding: 'utf8' }).trim();
    assert.equal(workspaceOf(path.join(a.dir, 'pkg')).revision, rev, 'revision read from .git without spawning git');
    await recordResult(state, path.join(a.dir, 'pkg'), 'lint', 'passing');
    assert.equal(readResults(state, a.dir).lint, 'passing');
    fs.writeFileSync(path.join(a.dir, 'a.txt'), '2');
    a.git('commit', '-q', '-am', 'two');
    assert.equal(readResults(state, a.dir).lint, 'unknown');
  });

  it('reads the revision of a linked worktree and of packed refs', async () => {
    const { headRevision, findGitDirs } = await load('hooks/lib/test-results.mjs');
    const a = gitRepo('proj-wt');
    const wt = path.join(TMP, `wt-${Date.now()}`);
    a.git('worktree', 'add', '-q', '-b', 'side', wt);
    a.git('pack-refs', '--all');
    const expected = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: wt, encoding: 'utf8' }).trim();
    assert.equal(headRevision(findGitDirs(wt)), expected);
    assert.equal(headRevision(findGitDirs(a.dir)), execFileSync('git', ['rev-parse', 'HEAD'], { cwd: a.dir, encoding: 'utf8' }).trim());
  });

  it('knowledge-capture records into the payload cwd, and suggest-ticker reads only that workspace', async () => {
    const home = fs.mkdtempSync(path.join(TMP, 'home-'));
    const a = gitRepo('kc-a');
    const r = spawnSync(process.execPath, [path.join(HOOKS, 'knowledge-capture.js')], {
      input: JSON.stringify({ hook_event_name: 'PostToolUse', cwd: a.dir, tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { exit_code: 1 } }),
      env: cleanEnv({ HOME: home, USERPROFILE: home }), encoding: 'utf8', timeout: 8000,
    });
    assert.equal(r.status, 0);
    const { readResults } = await load('hooks/lib/test-results.mjs');
    const state = path.join(home, '.claude', 'commander');
    assert.equal(readResults(state, a.dir).test, 'failing');
    assert.ok(!fs.existsSync(path.join(state, 'last-test-result.json')), 'no lane-wide cache');
  });
});

describe('telemetry version (Codex audit #28)', () => {
  it("reads the plugin manifest, not the customer's package.json", async () => {
    const { getPluginVersion } = await load('lib/telemetry.mjs');
    const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'));
    assert.equal(getPluginVersion(), manifest.version);
    assert.equal(getPluginVersion(fs.mkdtempSync(path.join(TMP, 'no-manifest-'))), 'unknown');
    const src = fs.readFileSync(path.join(PLUGIN, 'lib', 'telemetry.mjs'), 'utf8');
    assert.doesNotMatch(src, /4\.1\.0-beta\.2/);
    assert.doesNotMatch(src, /process\.cwd\(\),\s*'package\.json'/);
  });
});
