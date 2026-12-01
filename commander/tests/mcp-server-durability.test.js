'use strict';

// Local MCP server: notes, plans and tasks persist before success (audit #30),
// and commander_update honors CCC_OFFLINE (audit #23).
// Run: node --test commander/tests/mcp-server-durability.test.js

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Store paths and update-check's cache path resolve from HOME.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-mcp-durability-'));
const ENV_KEYS = ['HOME', 'CCC_OFFLINE', 'CC_LINEAR_TOKEN', 'LINEAR_DEV_TOKEN_PERSONAL', 'LINEAR_API_KEY_PERSONAL', 'LINEAR_API_KEY'];
const savedEnv = {};
for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
for (const k of ENV_KEYS) delete process.env[k];
process.env.HOME = TMP;

const server = require('../mcp-server/index.js');
const { HANDLERS } = server;
const STORE = path.join(TMP, '.claude', 'commander');

after(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  fs.rmSync(TMP, { recursive: true, force: true });
});

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(STORE, name), 'utf8'));
}

/** Run handleRequest and capture the JSON-RPC reply written to stdout. */
async function rpc(name, args) {
  const lines = [];
  const orig = process.stdout.write;
  process.stdout.write = (chunk) => { lines.push(String(chunk)); return true; };
  try {
    await server.handleRequest({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } });
  } finally {
    process.stdout.write = orig;
  }
  assert.equal(lines.length, 1, 'exactly one reply');
  const msg = JSON.parse(lines[0]);
  return { isError: Boolean(msg.result.isError), body: JSON.parse(msg.result.content[0].text) };
}

beforeEach(() => {
  fs.rmSync(STORE, { recursive: true, force: true });
  delete process.env.CCC_OFFLINE;
});

describe('commander_notes_pin', () => {
  it('persists the note and returns its id', async () => {
    const { isError, body } = await rpc('commander_notes_pin', { content: 'remember this', tags: ['a'] });
    assert.equal(isError, false);
    assert.equal(body.pinned, true);
    assert.match(body.id, /^note-/);
    const notes = readJson('pinned-notes.json');
    assert.equal(notes.length, 1);
    assert.equal(notes[0].id, body.id);
    assert.equal(notes[0].content, 'remember this');
  });

  it('returns a tool error, not success, when the store cannot be written', async () => {
    fs.mkdirSync(path.dirname(STORE), { recursive: true });
    fs.writeFileSync(STORE, 'a file where the store directory should be');
    const { isError, body } = await rpc('commander_notes_pin', { content: 'lost?' });
    assert.equal(isError, true);
    const { error } = body;
    assert.match(error, /Could not (read|save)/);
    fs.rmSync(STORE);
  });

  it('refuses to overwrite an unreadable store', () => {
    fs.mkdirSync(STORE, { recursive: true });
    fs.writeFileSync(path.join(STORE, 'pinned-notes.json'), '{ not json');
    assert.throws(() => HANDLERS.commander_notes_pin({ content: 'x' }), /unreadable store/);
    assert.equal(fs.readFileSync(path.join(STORE, 'pinned-notes.json'), 'utf8'), '{ not json');
  });

  it('rejects a missing content field', () => {
    assert.throws(() => HANDLERS.commander_notes_pin({}), /content is required/);
  });
});

describe('commander_plan_integrate', () => {
  it('persists the plan and returns its id', async () => {
    const { isError, body } = await rpc('commander_plan_integrate', { plan: '1. do it', title: 'P' });
    assert.equal(isError, false);
    assert.equal(body.integrated, true);
    assert.match(body.id, /^plan-/);
    assert.equal(readJson('plans.json')[0].id, body.id);
  });

  it('returns a tool error for a malformed store and leaves it intact', async () => {
    fs.mkdirSync(STORE, { recursive: true });
    fs.writeFileSync(path.join(STORE, 'plans.json'), '{"not":"an array"}');
    const { isError } = await rpc('commander_plan_integrate', { plan: 'x' });
    assert.equal(isError, true);
    assert.equal(fs.readFileSync(path.join(STORE, 'plans.json'), 'utf8'), '{"not":"an array"}');
  });
});

describe('commander_tasks_push', () => {
  let origLinear;
  beforeEach(() => { origLinear = server.deps.linear; });
  afterEach(() => { server.deps.linear = origLinear; });

  it('persists locally and reports linear not_configured without a token', async () => {
    const { isError, body } = await rpc('commander_tasks_push', { title: 'Ship it', description: 'd' });
    assert.equal(isError, false);
    assert.equal(body.queued, true);
    assert.match(body.id, /^task-/);
    assert.equal(body.linear.status, 'not_configured');
    const tasks = readJson('tasks.json');
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].id, body.id);
    assert.equal(tasks[0].title, 'Ship it');
  });

  it('reports not_configured under CCC_OFFLINE and never calls Linear', async () => {
    process.env.CCC_OFFLINE = '1';
    server.deps.linear = () => ({ validateAuth: () => null, quickCreateIssue: () => assert.fail('no network in offline mode') });
    const { body } = await rpc('commander_tasks_push', { title: 'Offline' });
    assert.equal(body.linear.status, 'not_configured');
    assert.equal(readJson('tasks.json')[0].id, body.id);
  });

  it('pushes to Linear when available and records the issue on the local record', async () => {
    server.deps.linear = () => ({
      validateAuth: () => null,
      quickCreateIssue: async (title) => ({ id: 'iss_1', identifier: 'CC-42', url: 'https://linear.app/x/CC-42', title }),
    });
    const { isError, body } = await rpc('commander_tasks_push', { title: 'Remote' });
    assert.equal(isError, false);
    assert.equal(body.linear.status, 'pushed');
    assert.equal(body.linear.identifier, 'CC-42');
    assert.equal(readJson('tasks.json')[0].linear.identifier, 'CC-42');
  });

  it('keeps the local record and reports failed when the Linear push fails', async () => {
    server.deps.linear = () => ({ validateAuth: () => null, quickCreateIssue: async () => { throw new Error('401'); } });
    const { body } = await rpc('commander_tasks_push', { title: 'Nope' });
    assert.deepEqual(body.linear, { status: 'failed', error: '401' });
    const saved = readJson('tasks.json')[0];
    assert.equal(saved.id, body.id);
    assert.equal(saved.linear.status, 'failed');
  });

  it('returns a tool error when the task cannot be saved', async () => {
    fs.mkdirSync(path.dirname(STORE), { recursive: true });
    fs.writeFileSync(STORE, 'blocker');
    const { isError } = await rpc('commander_tasks_push', { title: 'x' });
    assert.equal(isError, true);
    fs.rmSync(STORE);
  });
});

describe('commander_update offline guard', () => {
  let origFetch;
  let fetchCalls;
  before(() => {
    origFetch = globalThis.fetch;
    globalThis.fetch = async () => { fetchCalls++; throw new Error('network'); };
  });
  after(() => { globalThis.fetch = origFetch; });
  beforeEach(() => { fetchCalls = 0; });

  it('makes no request under CCC_OFFLINE=1', async () => {
    process.env.CCC_OFFLINE = '1';
    const { isError, body } = await rpc('commander_update', {});
    assert.equal(isError, false);
    assert.equal(fetchCalls, 0);
    assert.equal(body.offline, true);
    assert.equal(body.status, 'unknown');
    assert.match(body.note, /Offline mode/);
  });

  it('makes no request when ~/.commander/config.json sets offline', async () => {
    fs.mkdirSync(path.join(TMP, '.commander'), { recursive: true });
    fs.writeFileSync(path.join(TMP, '.commander', 'config.json'), JSON.stringify({ offline: true }));
    try {
      const { body } = await rpc('commander_update', {});
      assert.equal(fetchCalls, 0);
      assert.equal(body.offline, true);
    } finally {
      fs.rmSync(path.join(TMP, '.commander'), { recursive: true, force: true });
    }
  });

  it('does fetch when online', async () => {
    await rpc('commander_update', {});
    assert.equal(fetchCalls, 1);
  });
});

// M5: the dispatch hint is structured data, never a shell string, and only names a shipped agent.
describe('commander_invoke_agent dispatch hint', () => {
  it('returns {command, argv} with the task as one literal argument', async () => {
    const task = 'fix "it"; rm -rf ~ $(whoami) `id`';
    const { isError, body } = await rpc('commander_invoke_agent', { name: 'reviewer', task });
    assert.equal(isError, false);
    assert.deepEqual(body.dispatch, { command: 'ccc', argv: ['--dispatch', '--agent', 'reviewer', '--', task] });
    assert.equal(body.dispatchHint, undefined, 'no shell-string hint');
  });

  it('rejects a name that is not a shipped agent', async () => {
    for (const name of ['nope', '../reviewer', 'reviewer; id', '']) {
      const { isError } = await rpc('commander_invoke_agent', { name, task: 't' });
      assert.equal(isError, true, JSON.stringify(name));
    }
  });
});

describe('record stores: lane dir and locking', () => {
  // Codex #302 delta2 MEDIUM 3: a slow writer whose lock was broken never saves its older snapshot.
  it('a writer whose lock was taken over does not save, and leaves the new owner\'s lock alone', async () => {
    const file = path.join(STORE, 'pinned-notes.json');
    const lock = file + '.lock';
    server.deps.storeWriteHook = () => {
      // Another server broke this writer's lock as stale, took it and saved a record.
      server.deps.storeWriteHook = null;
      fs.rmSync(lock);
      fs.writeFileSync(lock, 'other-owner');
      const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
      current.push({ id: 'note-from-other-writer' });
      fs.writeFileSync(file, JSON.stringify(current));
    };
    try {
      const { isError, body } = await rpc('commander_notes_pin', { content: 'slow writer' });
      assert.equal(isError, true, 'the slow writer reports failure');
      assert.match(body.error, /lock|changed/);
      const ids = readJson('pinned-notes.json').map((r) => r.id);
      assert.ok(ids.includes('note-from-other-writer'), 'the other writer\'s record survives');
      assert.equal(fs.readFileSync(lock, 'utf8'), 'other-owner', 'the new owner\'s lock is not released');
    } finally {
      server.deps.storeWriteHook = null;
      fs.rmSync(lock, { force: true });
    }
  });

  it('a store changed under a held lock is not overwritten (compare-and-swap)', async () => {
    const file = path.join(STORE, 'pinned-notes.json');
    server.deps.storeWriteHook = () => {
      server.deps.storeWriteHook = null;
      const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
      current.push({ id: 'note-sneaked-in' });
      fs.writeFileSync(file, JSON.stringify(current));
    };
    try {
      const { isError } = await rpc('commander_notes_pin', { content: 'cas loser' });
      assert.equal(isError, true);
      assert.ok(readJson('pinned-notes.json').some((r) => r.id === 'note-sneaked-in'));
    } finally {
      server.deps.storeWriteHook = null;
    }
  });

  it('a lock that keeps vanishing still respects the wait deadline', () => {
    const file = path.join(STORE, 'deadline.json');
    const lock = file + '.lock';
    const realOpen = fs.openSync;
    const realLink = fs.linkSync;
    const realStat = fs.statSync;
    // Every create finds the lock (the lock is published with link(2), O_EXCL open where links are unsupported);
    // every stat finds it gone: the loop must still stop at the deadline.
    const exists = () => { const e = new Error('exists'); e.code = 'EEXIST'; return e; };
    fs.openSync = (p, ...rest) => { if (p === lock) throw exists(); return realOpen(p, ...rest); };
    fs.linkSync = (from, to) => { if (to === lock) throw exists(); return realLink(from, to); };
    fs.statSync = (p, ...rest) => { if (p === lock) { const e = new Error('gone'); e.code = 'ENOENT'; throw e; } return realStat(p, ...rest); };
    const started = Date.now();
    try {
      assert.throws(() => server._store.withStoreLock(file, () => 'never'), /locked/);
    } finally {
      fs.openSync = realOpen;
      fs.linkSync = realLink;
      fs.statSync = realStat;
    }
    assert.ok(Date.now() - started < 10000, 'gave up near the deadline');
    assert.deepEqual(fs.readdirSync(STORE).filter((f) => f.endsWith('.tmp')), [], 'no publish temp files left');
  });

  it('writes under the lane named by CCC_CONFIG_DIR', async () => {
    const lane = path.join(TMP, '.claude-ai9');
    process.env.CCC_CONFIG_DIR = lane;
    try {
      const { isError, body } = await rpc('commander_notes_pin', { content: 'lane note' });
      assert.equal(isError, false);
      // macOS tmpdirs sit under /var -> /private/var: compare physical paths on both sides.
      const real = (p) => path.join(fs.realpathSync(path.dirname(p)), path.basename(p));
      assert.equal(real(body.store), real(path.join(lane, 'commander', 'pinned-notes.json')));
    } finally {
      delete process.env.CCC_CONFIG_DIR;
    }
  });

  it('waits out a held lock and breaks a stale one', async () => {
    fs.mkdirSync(STORE, { recursive: true });
    const lock = path.join(STORE, 'pinned-notes.json.lock');
    fs.writeFileSync(lock, 'other');
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(lock, old, old);
    const { isError } = await rpc('commander_notes_pin', { content: 'after stale lock' });
    assert.equal(isError, false, 'a stale lock is broken');
    assert.equal(fs.existsSync(lock), false, 'the lock is released after the write');

    fs.writeFileSync(lock, 'held');
    const held = await rpc('commander_notes_pin', { content: 'blocked' });
    assert.equal(held.isError, true, 'a fresh lock held by another writer is not overridden');
    assert.match(held.body.error, /locked/);
    fs.rmSync(lock);
    assert.equal(readJson('pinned-notes.json').length, 1);
  });
});

// CC-2226 (ex CC-2207, L302-09): an old lock is broken only when its holder is gone. A live writer paused past
// LOCK_STALE_MS (SIGSTOP, sleep, swap) keeps its lock, so no second writer saves and acknowledges a record that the
// paused writer's later rename would overwrite. A lock without a readable pid still ages out.
describe('record stores: stale locks and live holders', () => {
  it('never breaks an old lock whose holder is still running; breaks one whose holder is gone', async () => {
    fs.mkdirSync(STORE, { recursive: true });
    const lock = path.join(STORE, 'pinned-notes.json.lock');
    const old = new Date(Date.now() - 60_000);
    fs.writeFileSync(lock, `${process.ppid}:0123456789abcdef`);   // the test runner's parent: alive
    fs.utimesSync(lock, old, old);
    const held = await rpc('commander_notes_pin', { content: 'blocked by a live holder' });
    assert.equal(held.isError, true, 'a live holder keeps its lock however old it looks');
    assert.match(held.body.error, /locked/);
    assert.equal(fs.readFileSync(lock, 'utf8'), `${process.ppid}:0123456789abcdef`);

    const { spawnSync } = require('node:child_process');
    const deadPid = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout.trim();
    fs.writeFileSync(lock, `${deadPid}:0123456789abcdef`);
    fs.utimesSync(lock, old, old);
    const ok = await rpc('commander_notes_pin', { content: 'after a dead holder' });
    assert.equal(ok.isError, false, 'a lock whose holder exited is broken');
    assert.equal(fs.existsSync(lock), false);
  });
});

// Review of PR #308 (High 3, Medium 7). Stale-lock reclamation is serialized by an exclusive reclaim guard, and the
// reclaimer re-reads the lock under it, so a reclaimer acting on an old observation never removes a lock another
// writer has just created. The writer's ownership check and its store rename run under the same guard. A lock
// records its holder's start time, so a pid reused by an unrelated live process no longer blocks writes forever;
// when the identity cannot be read the holder is treated as live (never break a lock that may be in use).
describe('stale lock reclamation', () => {
  const lock = () => path.join(STORE, 'pinned-notes.json.lock');
  const old = () => new Date(Date.now() - 60_000);
  const { spawnSync } = require('node:child_process');
  const deadPid = () => spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout.trim();
  afterEach(() => { server.deps.processIdentity = null; server.deps.storeWriteHook = null; });

  it('two interleaved reclaimers: the second one never removes the first one\'s fresh lock', () => {
    fs.mkdirSync(STORE, { recursive: true });
    const stale = `${deadPid()}:0123456789abcdef`;
    fs.writeFileSync(lock(), stale);
    fs.utimesSync(lock(), old(), old());
    // Both reclaimers observed the same stale lock. A reclaims first, then a writer creates its fresh lock.
    assert.equal(server.reclaimStaleLock(lock(), stale), true, 'A removes the stale lock');
    assert.equal(fs.existsSync(lock()), false);
    fs.writeFileSync(lock(), `${process.pid}:fresh-token`);
    // B acts on its earlier observation of the stale lock: it must leave the fresh one alone.
    assert.equal(server.reclaimStaleLock(lock(), stale), false, 'B finds a different lock and backs off');
    assert.equal(fs.readFileSync(lock(), 'utf8'), `${process.pid}:fresh-token`);
    assert.equal(fs.existsSync(lock() + '.reclaim'), false, 'the reclaim guard is released');
  });

  // Second review pass (High): a breaker paused after its last read of a dead guard could later unlink the live guard
  // that replaced it, letting two reclaimers act at once. An abandoned guard is now never removed automatically:
  // only its creator removes it (by its own token), and a dead or over-age guard fails the write with a fixed
  // recovery message naming the file.
  const RECOVERY = /lock guard .*pinned-notes\.json\.lock\.reclaim was left behind.*delete that file/;

  it('a dead holder\'s reclaim guard is never removed automatically; the write names it for recovery', async () => {
    fs.mkdirSync(STORE, { recursive: true });
    const guardFile = lock() + '.reclaim';
    const deadGuard = `${deadPid()}:dead-guard`;
    const stale = `${deadPid()}:0123456789abcdef`;
    fs.writeFileSync(lock(), stale);
    fs.utimesSync(lock(), old(), old());
    fs.writeFileSync(guardFile, deadGuard);
    // Breakers A and B both see the dead guard: neither removes it, so neither can later remove a replacement.
    assert.throws(() => server.reclaimStaleLock(lock(), stale), RECOVERY);
    assert.throws(() => server.reclaimStaleLock(lock(), stale), RECOVERY);
    assert.equal(fs.readFileSync(guardFile, 'utf8'), deadGuard, 'the dead guard is left for the operator');
    assert.equal(fs.readFileSync(lock(), 'utf8'), stale, 'no reclaimer acted on the stale lock');
    const r = await rpc('commander_notes_pin', { content: 'blocked by an abandoned guard' });
    assert.equal(r.isError, true);
    assert.match(r.body.error, RECOVERY);
    assert.doesNotMatch(r.body.error, /busy/);
    // The operator removes it with writers stopped; a replacement guard held by a live reclaimer is then respected.
    fs.rmSync(guardFile);
    fs.writeFileSync(guardFile, `${process.ppid}:live-guard`);
    assert.equal(server.reclaimStaleLock(lock(), stale), false, 'a live, fresh guard means busy');
    assert.equal(fs.readFileSync(guardFile, 'utf8'), `${process.ppid}:live-guard`, 'never removed by anyone but its creator');
    assert.equal(fs.readFileSync(lock(), 'utf8'), stale);
    fs.rmSync(guardFile);
  });

  it('an empty aged guard (a crash before its token was written) gives the recovery error, not a busy timeout', async () => {
    fs.mkdirSync(STORE, { recursive: true });
    const guardFile = lock() + '.reclaim';
    fs.writeFileSync(guardFile, '');
    fs.utimesSync(guardFile, old(), old());
    const started = Date.now();
    const r = await rpc('commander_notes_pin', { content: 'blocked by an empty guard' });
    assert.equal(r.isError, true);
    assert.match(r.body.error, RECOVERY);
    assert.ok(Date.now() - started < 1500, 'fails at once instead of waiting out the busy timeout');
    assert.equal(fs.readFileSync(guardFile, 'utf8'), '', 'left for the operator');
    fs.rmSync(guardFile);
  });

  it('the guard and the lock are published with their token already written, and only the creator removes its guard', async () => {
    const seen = {};
    server.deps.storeWriteHook = (file) => {
      seen.lock = fs.readFileSync(file + '.lock', 'utf8');
      seen.guard = fs.readFileSync(file + '.lock.reclaim', 'utf8');
      seen.tmp = fs.readdirSync(path.dirname(file)).filter((f) => /\.tmp$/.test(f) && /lock/.test(f));
      fs.writeFileSync(file + '.lock.reclaim', `${process.ppid}:someone-else`);   // not ours any more
    };
    const r = await rpc('commander_notes_pin', { content: 'published' });
    assert.equal(r.isError, false, JSON.stringify(r.body));
    assert.match(seen.lock, new RegExp(`^${process.pid}:[0-9a-f]{16}`));
    assert.match(seen.guard, new RegExp(`^${process.pid}:[0-9a-f]{16}`));
    assert.deepEqual(seen.tmp, [], 'no publish temp files linger');
    assert.equal(fs.readFileSync(lock() + '.reclaim', 'utf8'), `${process.ppid}:someone-else`, 'a guard that is not ours is left alone');
    fs.rmSync(lock() + '.reclaim');
  });

  it('a reclaimer waits while another live process holds the reclaim guard', () => {
    fs.mkdirSync(STORE, { recursive: true });
    const stale = `${deadPid()}:0123456789abcdef`;
    fs.writeFileSync(lock(), stale);
    fs.utimesSync(lock(), old(), old());
    fs.writeFileSync(lock() + '.reclaim', `${process.ppid}:other-reclaimer`);
    assert.equal(server.reclaimStaleLock(lock(), stale), false, 'no reclaim without the guard');
    assert.equal(fs.readFileSync(lock(), 'utf8'), stale);
    fs.rmSync(lock() + '.reclaim');
  });

  it('the ownership check and the store rename run under the reclaim guard', async () => {
    let guardHeld = null;
    server.deps.storeWriteHook = (file) => { guardHeld = fs.existsSync(file + '.lock.reclaim'); };
    const r = await rpc('commander_notes_pin', { content: 'guarded write' });
    assert.equal(r.isError, false, JSON.stringify(r.body));
    assert.equal(guardHeld, true, 'no reclaimer can remove the lock between assertOwned and rename');
    assert.equal(fs.existsSync(lock() + '.reclaim'), false);
  });

  it('a live pid whose start time differs from the lock\'s (pid reuse) does not block writes', async () => {
    fs.mkdirSync(STORE, { recursive: true });
    const recorded = Buffer.from('ps:Thu Jan  1 00:00:00 1970').toString('base64url');
    fs.writeFileSync(lock(), `${process.ppid}:0123456789abcdef:${recorded}`);
    fs.utimesSync(lock(), old(), old());
    server.deps.processIdentity = (pid) => (Number(pid) === process.ppid ? { startTime: 'ps:Mon Nov 30 01:00:00 2026', command: 'x' } : null);
    const ok = await rpc('commander_notes_pin', { content: 'after a reused pid' });
    assert.equal(ok.isError, false, 'the recorded holder is gone even though its pid is live');
  });

  it('a live pid whose identity cannot be read keeps its lock (safe fallback)', async () => {
    fs.mkdirSync(STORE, { recursive: true });
    const recorded = Buffer.from('ps:Thu Jan  1 00:00:00 1970').toString('base64url');
    const content = `${process.ppid}:0123456789abcdef:${recorded}`;
    fs.writeFileSync(lock(), content);
    fs.utimesSync(lock(), old(), old());
    server.deps.processIdentity = () => null;
    const held = await rpc('commander_notes_pin', { content: 'unverifiable holder' });
    assert.equal(held.isError, true);
    assert.match(held.body.error, /locked/);
    assert.equal(fs.readFileSync(lock(), 'utf8'), content);
  });

  it('a lock written by this server records its start time', async () => {
    let seen = null;
    server.deps.processIdentity = (pid) => (Number(pid) === process.pid ? { startTime: 'ps:me', command: 'node' } : null);
    server.deps.storeWriteHook = (file) => { seen = fs.readFileSync(file + '.lock', 'utf8'); };
    const r = await rpc('commander_notes_pin', { content: 'identity recorded' });
    assert.equal(r.isError, false);
    const parts = seen.split(':');
    assert.equal(Number(parts[0]), process.pid);
    assert.equal(Buffer.from(parts[2], 'base64url').toString('utf8'), 'ps:me');
  });
});

describe('JSON-RPC notifications', () => {
  it('never replies to a message without an id', async () => {
    const lines = [];
    const orig = process.stdout.write;
    process.stdout.write = (chunk) => { lines.push(String(chunk)); return true; };
    try {
      await server.handleRequest({ jsonrpc: '2.0', method: 'notifications/initialized' });
      await server.handleRequest({ jsonrpc: '2.0', method: 'notifications/cancelled', params: {} });
      await server.handleRequest({ jsonrpc: '2.0', method: 'some/unknown' });
    } finally {
      process.stdout.write = orig;
    }
    assert.deepEqual(lines, []);
  });
});
