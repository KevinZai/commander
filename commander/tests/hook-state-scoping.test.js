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
  // loaded host) threw and its increment was gone. Each call is now journaled before the lock, and the next
  // locked update folds every journaled call in, so contention delays the count but never loses it.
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

  it('session-save counts journaled calls not yet folded in and removes the journal', async () => {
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

// CC-2238 (Codex review of #317): a save stopped part-way, or racing a tool call, neither loses nor repeats calls.
describe('tool-call counter across session end (CC-2238)', () => {
  const tracker = path.join(HOOKS, 'cost-tracker.js');
  const save = path.join(HOOKS, 'session-save.js');
  function sandbox() {
    const home = fs.mkdtempSync(path.join(TMP, 'home-'));
    const sessions = path.join(home, '.claude', 'commander', 'sessions');
    fs.mkdirSync(sessions, { recursive: true });
    const file = (key, ext) => path.join(sessions, `active-cost-${key}.${ext}`);
    const counter = (key) => JSON.parse(fs.readFileSync(file(key, 'json'), 'utf8'));
    const archives = (key) => fs.readdirSync(sessions).filter((n) => /^\d{4}-\d{2}-\d{2}-/.test(n))
      .map((n) => JSON.parse(fs.readFileSync(path.join(sessions, n), 'utf8'))).filter((a) => a.sessionId === key);
    return { env: cleanEnv({ HOME: home, USERPROFILE: home }), sessions, file, counter, archives };
  }

  it('foldCalls counts each journaled call once and starts after the last seal without an offset', async () => {
    const { foldCalls } = await load('hooks/lib/call-journal.mjs');
    const j = (s) => Buffer.from(s);
    assert.deepEqual(foldCalls({ toolCalls: 4, journaled: 2 }, j('11111')), { toolCalls: 7, journaled: 5 });
    assert.deepEqual(foldCalls({ toolCalls: 7, journaled: 5 }, j('11111')), { toolCalls: 7, journaled: 5 }, 'folding twice adds nothing');
    assert.deepEqual(foldCalls(null, j('111S')), { toolCalls: 0, journaled: 4 }, 'sealed calls were archived');
    assert.deepEqual(foldCalls(null, j('111S11')), { toolCalls: 2, journaled: 6 }, 'calls after the seal are new');
    assert.deepEqual(foldCalls({ toolCalls: 10, journaled: 2 }, j('11111S')), { toolCalls: 13, journaled: 6 }, 'a seal after the offset is not a call');
    assert.deepEqual(foldCalls({ toolCalls: 3, journaled: 9 }, j('1S1')), { toolCalls: 4, journaled: 3 }, 'a journal shorter than the offset was replaced');
    assert.deepEqual(foldCalls({ toolCalls: 1, journaled: 0 }, j('11S1'), 2), { toolCalls: 3, journaled: 2 }, 'end limits the fold');
    assert.deepEqual(foldCalls(null, j('')), { toolCalls: 0, journaled: 0 });
  });

  it('a save stopped after removing the counter does not count its archived calls again', async () => {
    const s = sandbox();
    fs.writeFileSync(s.file('orphan', 'calls'), '111S'); // sealed journal, counter already gone
    assert.equal((await runAsync(tracker, { session_id: 'orphan', tool_name: 'Bash' }, s.env)).code, 0);
    assert.equal(s.counter('orphan').toolCalls, 1, 'only the new call');
  });

  it('a save stopped after writing the archive rewrites that archive instead of adding a second one', async () => {
    const s = sandbox();
    const input = { session_id: 'retry', hook_event_name: 'SessionEnd' };
    for (let i = 0; i < 3; i++) await runAsync(tracker, { session_id: 'retry', tool_name: 'Bash' }, s.env);
    assert.equal((await runAsync(save, input, s.env)).code, 0);
    const [first] = s.archives('retry');
    assert.equal(first.toolCalls, 3);
    // Put back what a save killed right after its archive write leaves behind: the counter, naming its archive.
    const name = fs.readdirSync(s.sessions).find((n) => /^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.json$/.test(n));
    fs.writeFileSync(s.file('retry', 'json'), JSON.stringify({ sessionId: 'retry', toolCalls: 3, journaled: 0, estimatedCost: 0.03, archive: name }));
    await runAsync(tracker, { session_id: 'retry', tool_name: 'Bash' }, s.env); // the resumed session goes on
    assert.equal(s.counter('retry').toolCalls, 4);
    assert.equal((await runAsync(save, input, s.env)).code, 0);
    const after = s.archives('retry');
    assert.equal(after.length, 1, 'still one archive for this run');
    assert.equal(after[0].toolCalls, 4);
    assert.ok(!fs.existsSync(s.file('retry', 'json')));
  });

  it('a counter cannot point the save at a file outside its own archives', async () => {
    const s = sandbox();
    const victim = path.join(s.sessions, 'active-session-other.json');
    fs.writeFileSync(victim, JSON.stringify({ sessionId: 'other', status: 'active' }));
    fs.writeFileSync(s.file('odd', 'json'), JSON.stringify({ sessionId: 'odd', toolCalls: 2, estimatedCost: 0.02, archive: 'active-session-other.json' }));
    assert.equal((await runAsync(save, { session_id: 'odd', hook_event_name: 'SessionEnd' }, s.env)).code, 0);
    assert.equal(JSON.parse(fs.readFileSync(victim, 'utf8')).status, 'active', 'the named file is untouched');
    assert.equal(s.archives('odd')[0].toolCalls, 2);
  });

  it('a call journaled after the seal stays for the next run', async () => {
    const { sealJournal, removeSealedJournal, journalCall, readJournal } = await load('hooks/lib/call-journal.mjs');
    const dir = fs.mkdtempSync(path.join(TMP, 'seal-'));
    const counter = path.join(dir, 'active-cost-x.json');
    assert.equal(await sealJournal(counter), null, 'no journal: nothing is created');
    assert.ok(!fs.existsSync(path.join(dir, 'active-cost-x.calls')));
    for (let i = 0; i < 3; i++) await journalCall(counter);
    const sealed = await sealJournal(counter);
    assert.equal(sealed.toString(), '111S');
    await journalCall(counter); // lands during the save
    await removeSealedJournal(counter, sealed.length);
    assert.equal((await readJournal(counter)).toString(), '111S1', 'kept: it holds an uncounted call');
    const env = cleanEnv({ HOME: dir, USERPROFILE: dir });
    const sessions = path.join(dir, '.claude', 'commander', 'sessions');
    fs.mkdirSync(sessions, { recursive: true });
    fs.renameSync(path.join(dir, 'active-cost-x.calls'), path.join(sessions, 'active-cost-x.calls'));
    await runAsync(tracker, { session_id: 'x', tool_name: 'Bash' }, env);
    assert.equal(JSON.parse(fs.readFileSync(path.join(sessions, 'active-cost-x.json'), 'utf8')).toolCalls, 2, 'the late call and this one');
  });

  it('a parallel batch that reaches the ceiling together is not denied early', async () => {
    const s = sandbox();
    const env = { ...s.env, CCC_COST_CEILING: '0.10' }; // 10 calls
    const dispatcher = path.join(HOOKS, 'orchestrator', 'pre-tool-use-dispatcher.js');
    const call = () => runAsync(dispatcher, { session_id: 'batch', tool_name: 'Read', tool_input: { file_path: '/tmp/x' } }, env);
    const decision = (r) => JSON.parse(r.out.trim().split('\n').pop());
    const batch = (await Promise.all(Array.from({ length: 10 }, call))).map(decision);
    assert.equal(batch.filter((d) => d.hookSpecificOutput?.permissionDecision === 'deny').length, 0, 'calls 1 to 10 are inside the budget');
    assert.equal(batch.filter((d) => /ceiling reached/.test(d.systemMessage || '')).length, 1, 'the tenth call carries the warning');
    assert.equal(decision(await call()).hookSpecificOutput?.permissionDecision, 'deny', 'the eleventh is blocked');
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

  it('an over-ceiling call whose counter is gone cannot claim the warning', () => {
    const s = sandbox();
    fs.writeFileSync(s.file('first', 'json'), JSON.stringify({ sessionId: 'first', toolCalls: 9, estimatedCost: 0.09 }));
    const script = `
      const tracker = await import(${JSON.stringify(pathToFileURL(tracker).href)});
      const enforcer = await import(${JSON.stringify(pathToFileURL(path.join(HOOKS, 'cost-ceiling-enforcer.js')).href)});
      const input = { session_id: 'first', tool_name: 'Bash' };
      await tracker.run(input);
      (await import('node:fs')).unlinkSync(${JSON.stringify(s.file('first', 'json'))});
      console.log(JSON.stringify(await enforcer.run(input)));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...s.env, CCC_COST_CEILING: '0.10' }, encoding: 'utf8' });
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
