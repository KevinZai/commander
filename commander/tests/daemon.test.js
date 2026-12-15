'use strict';

// Daemon job lifecycle (audit #12) and stop identity check (audit #36).
// Run: node --test commander/tests/daemon.test.js

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

// daemon.js and queue.js resolve their paths from HOME at require time.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-daemon-test-'));
const savedHome = process.env.HOME;
const savedQuiet = process.env.CCC_DAEMON_QUIET;
process.env.HOME = TMP;
process.env.CCC_DAEMON_QUIET = '1';

const queue = require('../queue');
const dispatcher = require('../dispatcher');
const daemon = require('../daemon');

after(() => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  if (savedQuiet === undefined) delete process.env.CCC_DAEMON_QUIET;
  else process.env.CCC_DAEMON_QUIET = savedQuiet;
  fs.rmSync(TMP, { recursive: true, force: true });
});

function readItem(id) {
  return JSON.parse(fs.readFileSync(path.join(TMP, '.claude', 'commander', 'queue', id + '.json'), 'utf8'));
}

describe('daemon tick: claim, dispatch, settle', () => {
  let origDispatchAsync;
  let origUpdateStatus;
  let statusCalls;

  beforeEach(() => {
    fs.rmSync(path.join(TMP, '.claude', 'commander', 'queue'), { recursive: true, force: true });
    daemon._resetForTests();
    origDispatchAsync = dispatcher.dispatchAsync;
    origUpdateStatus = queue.updateStatus;
    statusCalls = [];
    queue.updateStatus = function (id, status, extra) {
      statusCalls.push({ id, status });
      return origUpdateStatus.call(queue, id, status, extra);
    };
  });

  afterEach(() => {
    dispatcher.dispatchAsync = origDispatchAsync;
    queue.updateStatus = origUpdateStatus;
  });

  it('a synchronous dispatch result marks the job done (not left running)', async () => {
    const item = queue.addTask('sync job', 1);
    dispatcher.dispatchAsync = (task, opts) => {
      assert.equal(task, 'sync job');
      assert.equal(opts.stream, false);
      return { result: 'all good', cost_usd: 0.25 }; // plain object, not a thenable
    };
    const out = await daemon.tick({ budget: 15000 });
    assert.equal(out.status, 'done');
    const saved = readItem(item.id);
    assert.equal(saved.status, 'done');
    assert.equal(saved.result, 'all good');
    assert.equal(saved.cost, 0.25);
    assert.deepEqual(statusCalls.map((c) => c.status), ['running', 'done']);
  });

  it('a synchronous throw from dispatch marks the job failed exactly once', async () => {
    const item = queue.addTask('throws', 1);
    dispatcher.dispatchAsync = () => { throw new Error('cli missing'); };
    const out = await daemon.tick({ budget: 15000 });
    assert.equal(out.status, 'failed');
    const saved = readItem(item.id);
    const { status, error } = saved;
    assert.deepEqual({ status, error }, { status: 'failed', error: 'cli missing' });
    assert.deepEqual(statusCalls.map((c) => c.status), ['running', 'failed']);
  });

  it('a rejected dispatch marks the job failed exactly once', async () => {
    const item = queue.addTask('rejects', 1);
    dispatcher.dispatchAsync = () => Promise.reject(new Error('exit 1'));
    await daemon.tick({ budget: 15000 });
    assert.equal(readItem(item.id).status, 'failed');
    assert.deepEqual(statusCalls.map((c) => c.status), ['running', 'failed']);
  });

  it('a failed terminal write is not reported done, and a later tick reconciles it without rerunning', async () => {
    const item = queue.addTask('persist me', 1);
    const second = queue.addTask('next job', 2);
    let dispatches = 0;
    dispatcher.dispatchAsync = () => { dispatches++; return { result: 'ok', cost_usd: 0 }; };
    let failTerminal = true;
    queue.updateStatus = function (id, status, extra) {
      statusCalls.push({ id, status });
      if (failTerminal && status === 'done') throw new Error('ENOSPC: no space left on device');
      return origUpdateStatus.call(queue, id, status, extra);
    };
    const first = await daemon.tick({ budget: 60000 });
    assert.strictEqual(first.status, 'unrecorded');
    assert.strictEqual(readItem(item.id).status, 'running', 'the queue file still says running');
    const blocked = await daemon.tick({ budget: 60000 });
    assert.strictEqual(blocked.skipped, 'unrecorded', 'no new job while a status is unrecorded');
    assert.strictEqual(readItem(second.id).status, 'pending');
    failTerminal = false;
    const third = await daemon.tick({ budget: 60000 });
    assert.strictEqual(readItem(item.id).status, 'done', 'reconciled');
    assert.strictEqual(third.job && third.job.id, second.id, 'the next job runs after reconciliation');
    assert.strictEqual(dispatches, 2, 'the first job was not rerun');
  });

  it('an over-budget tick claims nothing and leaves the job pending', async () => {
    const item = queue.addTask('later', 1);
    let called = false;
    dispatcher.dispatchAsync = () => { called = true; return {}; };
    const out = await daemon.tick({ budget: -1 });
    assert.equal(out.skipped, 'budget');
    assert.equal(called, false);
    assert.equal(readItem(item.id).status, 'pending');
    assert.deepEqual(statusCalls, []);
  });

  it('does not claim a second job while one is in flight', async () => {
    const first = queue.addTask('first', 1);
    const second = queue.addTask('second', 2);
    let release;
    dispatcher.dispatchAsync = () => new Promise((resolve) => { release = resolve; });
    const firstTick = daemon.tick({ budget: 15000 });
    const busy = await daemon.tick({ budget: 15000 });
    assert.equal(busy.skipped, 'busy');
    assert.equal(readItem(second.id).status, 'pending');
    release({ result: 'ok', cost_usd: 0 });
    assert.equal((await firstTick).status, 'done');
    assert.equal(readItem(first.id).status, 'done');
  });
});

describe('dispatcher.dispatchAsync', () => {
  it('resolves a synchronous result', async () => {
    const out = await dispatcher.dispatchAsync('t', {}, { dispatch: () => ({ result: 'x', cost_usd: 0 }) });
    assert.equal(out.result, 'x');
  });

  it('resolves an async result', async () => {
    const out = await dispatcher.dispatchAsync('t', {}, { dispatch: () => Promise.resolve({ result: 'y' }) });
    assert.equal(out.result, 'y');
  });

  it('turns a non-throwing { error } result into a rejection', async () => {
    await assert.rejects(
      dispatcher.dispatchAsync('t', {}, { dispatch: () => ({ error: 'Estimated cost exceeds ceiling', kind: 'cost-gate' }) }),
      (e) => e.message === 'Estimated cost exceeds ceiling' && e.kind === 'cost-gate'
    );
  });

  it('rejects a synchronous throw once, without rerunning the task', async () => {
    let calls = 0;
    await assert.rejects(
      dispatcher.dispatchAsync('t', {}, { dispatch: () => { calls++; throw new Error('boom'); }, sleep: async () => {} }),
      /boom/
    );
    assert.equal(calls, 1);
  });

  it('retries a transient failure, then rejects once', async () => {
    let calls = 0;
    const origWrite = process.stderr.write;
    process.stderr.write = () => true;
    try {
      await assert.rejects(
        dispatcher.dispatchAsync('t', {}, { dispatch: () => { calls++; throw Object.assign(new Error('overloaded'), { kind: 'server', costUsd: 0 }); }, sleep: async () => {} }),
        /overloaded/
      );
    } finally {
      process.stderr.write = origWrite;
    }
    assert.equal(calls, 3);
  });
});

describe('daemon stop verifies process identity', () => {
  let child;
  let pidFile;

  before(async () => {
    child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'ccc-daemon-test-marker'], { stdio: 'ignore' });
    for (let i = 0; i < 50; i++) {
      const id = daemon.processIdentity(child.pid);
      if (id && id.command.includes('setInterval')) break;
      await new Promise((r) => setTimeout(r, 20));
    }
  });

  after(() => {
    try { child.kill('SIGKILL'); } catch { /* gone */ }
  });

  beforeEach(() => {
    pidFile = path.join(TMP, 'daemon-' + Math.random().toString(36).slice(2) + '.pid');
  });

  function alive(pid) {
    try { process.kill(pid, 0); return true; } catch { return false; }
  }

  // processIdentity reads /proc on Linux and runs `ps` elsewhere (macOS). Every case below needs a readable
  // identity, so fail on that precondition with a clear message instead of on a later null (CC-2215).
  function liveIdentity(pid) {
    const id = daemon.processIdentity(pid);
    assert.ok(id, `no process identity for pid ${pid}: processIdentity returned null (neither /proc nor `
      + '`ps -o lstart= -p` / `ps -o command= -p` gave a usable identity; possible causes: ps missing from PATH '
      + 'or blocked by a sandbox); daemon stop refuses to signal without an identity');
    return id;
  }

  it('reads an identity for a live process', () => {
    const id = liveIdentity(child.pid);
    assert.ok(id, 'identity available on this platform');
    assert.ok(id.startTime);
    assert.match(id.command, /ccc-daemon-test-marker/);
  });

  it('does not signal a recycled pid whose start time differs', () => {
    const id = liveIdentity(child.pid);
    fs.writeFileSync(pidFile, JSON.stringify({ pid: child.pid, startTime: id.startTime + '-other', command: id.command }));
    let signalled = false;
    const origErr = process.stderr.write;
    process.stderr.write = () => true;
    try {
      assert.equal(daemon.stop({ pidFile, kill: () => { signalled = true; } }), false);
    } finally {
      process.stderr.write = origErr;
    }
    assert.equal(signalled, false);
    assert.equal(daemon.isRunning({ pidFile }), false);
    assert.ok(alive(child.pid));
  });

  it('does not signal a pid whose command line differs', () => {
    const id = liveIdentity(child.pid);
    fs.writeFileSync(pidFile, JSON.stringify({ pid: child.pid, startTime: id.startTime, command: 'node bin/kc.js --daemon' }));
    const origErr = process.stderr.write;
    process.stderr.write = () => true;
    try {
      assert.equal(daemon.stop({ pidFile, kill: () => assert.fail('must not signal') }), false);
    } finally {
      process.stderr.write = origErr;
    }
    assert.ok(alive(child.pid));
  });

  it('does not signal from a legacy bare-pid file', () => {
    fs.writeFileSync(pidFile, String(child.pid));
    const origErr = process.stderr.write;
    process.stderr.write = () => true;
    try {
      assert.equal(daemon.stop({ pidFile, kill: () => assert.fail('must not signal') }), false);
    } finally {
      process.stderr.write = origErr;
    }
    assert.ok(alive(child.pid));
  });

  it('signals the recorded process when start time and command match', async () => {
    const id = liveIdentity(child.pid);
    fs.writeFileSync(pidFile, JSON.stringify({ pid: child.pid, startTime: id.startTime, command: id.command }));
    assert.equal(daemon.isRunning({ pidFile }), child.pid);
    const exited = new Promise((r) => child.once('exit', (_code, signal) => r(signal)));
    assert.equal(daemon.stop({ pidFile }), true);
    assert.equal(await exited, 'SIGTERM');
  });

  it('startBlocker refuses to start beside a live process from a legacy bare-pid file', () => {
    const pidFile = path.join(TMP, 'legacy.pid');
    fs.writeFileSync(pidFile, '424242');
    const live = daemon.startBlocker({ pidFile, isAlive: () => true });
    assert.deepStrictEqual(live, { pid: 424242, reason: 'unverifiable-live' });
    assert.strictEqual(daemon.startBlocker({ pidFile, isAlive: () => false }), null, 'a dead legacy pid does not block');
    assert.strictEqual(daemon.startBlocker({ pidFile: path.join(TMP, 'absent.pid') }), null);
  });

  it('writePidFile records this process identity', () => {
    liveIdentity(process.pid);
    const rec = daemon.writePidFile(pidFile);
    assert.equal(rec.pid, process.pid);
    assert.deepEqual(daemon.readPidFile(pidFile), { pid: process.pid, startTime: rec.startTime, command: rec.command, legacy: false });
    assert.equal(daemon.isRunning({ pidFile }), process.pid);
  });

  it('writePidFile creates the file exclusively and never replaces a live daemon\'s (Codex #341 round 3, F2)', () => {
    liveIdentity(process.pid);
    const first = daemon.writePidFile(pidFile);
    const held = fs.readFileSync(pidFile, 'utf8');
    // A second starter that passed its own startBlocker() check before the file existed still loses.
    assert.throws(() => daemon.writePidFile(pidFile), (e) => e.blocker && e.blocker.reason === 'running' && e.blocker.pid === first.pid);
    assert.equal(fs.readFileSync(pidFile, 'utf8'), held);
    assert.equal(fs.statSync(pidFile).mode & 0o777, 0o600);
    assert.ok(!fs.existsSync(pidFile + '.lock'), 'the lock is released');
    // A stale record (a process that is gone) is replaced.
    fs.writeFileSync(pidFile, JSON.stringify({ pid: 999999, startTime: '1', command: 'gone' }));
    assert.equal(daemon.writePidFile(pidFile, { identity: () => null }).pid, process.pid);
    // While another starter holds the lock, nothing is written.
    fs.rmSync(pidFile);
    fs.mkdirSync(pidFile + '.lock');
    assert.throws(() => daemon.writePidFile(pidFile), /Another daemon is starting/);
    assert.ok(!fs.existsSync(pidFile));
    fs.rmdirSync(pidFile + '.lock');
  });

  it('a start lock left by a starter that died is reclaimed; a live owner\'s is not (Codex #341 round 4, F3)', () => {
    const me = liveIdentity(process.pid);
    const lock = pidFile + '.lock';
    // Killed right after taking the lock: no PID file, a lock naming a process that is gone.
    fs.writeFileSync(lock, JSON.stringify({ pid: 999999, startTime: '1', nonce: 'dead' }));
    const rec = daemon.writePidFile(pidFile, { identity: (pid) => (pid === 999999 ? null : me) });
    assert.equal(rec.pid, process.pid);
    assert.equal(daemon.readPidFile(pidFile).pid, process.pid);
    assert.ok(!fs.existsSync(lock), 'released after use');
    assert.deepEqual(fs.readdirSync(path.dirname(pidFile)).filter((f) => f.startsWith(path.basename(lock) + '.')), [], 'no temp or stale files left');
    // A lock whose owner is alive blocks, and is left as it is.
    fs.rmSync(pidFile);
    const live = JSON.stringify({ pid: process.pid, startTime: me.startTime, nonce: 'other-starter' });
    fs.writeFileSync(lock, live);
    assert.throws(() => daemon.writePidFile(pidFile), /Another daemon is starting/);
    assert.equal(fs.readFileSync(lock, 'utf8'), live);
    assert.ok(!fs.existsSync(pidFile));
    // A recycled pid (same number, another start time) is a dead owner.
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, startTime: 'earlier', nonce: 'recycled' }));
    assert.equal(daemon.writePidFile(pidFile).pid, process.pid);
    assert.ok(!fs.existsSync(lock));
  });

  it('an owner whose identity cannot be read but may be alive keeps its lock and its PID file (Codex #341 round 5)', () => {
    const me = liveIdentity(process.pid);
    const lock = pidFile + '.lock';
    const noIdentity = () => null; // `ps` failed or timed out
    // The other starter is this test runner's parent process: alive, but its identity is unavailable.
    const ownerLock = JSON.stringify({ pid: process.ppid, startTime: 'x', nonce: 'live-owner' });
    fs.writeFileSync(lock, ownerLock);
    assert.throws(() => daemon.writePidFile(pidFile, { identity: noIdentity }), /Another daemon is starting/);
    assert.equal(fs.readFileSync(lock, 'utf8'), ownerLock, 'the lock is not reclaimed');
    assert.ok(!fs.existsSync(pidFile), 'no PID file is published');
    // Liveness unknown (we may not signal it) is not gone either.
    assert.throws(() => daemon.writePidFile(pidFile, { identity: noIdentity, isAlive: () => true }), /Another daemon is starting/);
    fs.rmSync(lock);

    // The same rule for a stale-looking PID file: a live daemon whose identity cannot be read is not replaced.
    const daemonRecord = JSON.stringify({ pid: process.ppid, startTime: 'proc:1', command: 'node daemon' });
    fs.writeFileSync(pidFile, daemonRecord);
    assert.deepEqual(daemon.startBlocker({ pidFile, identity: noIdentity }), { pid: process.ppid, reason: 'identity-unavailable' });
    // The message names the unreadable identity, not an older CC Commander (#341 follow-up).
    const msg = daemon.blockerMessage({ pid: 42, reason: 'identity-unavailable' }, pidFile).join(' ');
    assert.match(msg, /could not be read/);
    assert.doesNotMatch(msg, /older CC Commander/);
    assert.match(daemon.blockerMessage({ pid: 42, reason: 'unverifiable-live' }, pidFile).join(' '), /older CC Commander/);
    assert.match(daemon.blockerMessage({ pid: 42, reason: 'running' }, pidFile)[0], /already running \(PID 42\)/);
    assert.deepEqual(daemon.blockerMessage(null, pidFile), []);
    assert.throws(() => daemon.writePidFile(pidFile, { identity: noIdentity }), (e) => e.blocker && e.blocker.reason === 'identity-unavailable');
    assert.equal(fs.readFileSync(pidFile, 'utf8'), daemonRecord);
    // #341 follow-up (three-starter race): a record another starter writes after this one judged the file
    // stale is put back, not deleted.
    const winner = JSON.stringify({ pid: 999999, startTime: 'proc:w', command: 'node daemon' });
    let swapped = false;
    const racingIdentity = () => {
      if (!swapped) { swapped = true; fs.writeFileSync(pidFile, winner); }
      return { startTime: 'proc:2', command: 'node daemon' }; // judged stale
    };
    assert.throws(() => daemon.writePidFile(pidFile, { identity: racingIdentity }), /Another daemon started meanwhile/);
    assert.equal(fs.readFileSync(pidFile, 'utf8'), winner, 'the winner keeps its PID file');
    assert.deepEqual(fs.readdirSync(path.dirname(pidFile)).filter((f) => f.includes('.stale-')), [], 'nothing is left aside');
    fs.writeFileSync(pidFile, daemonRecord);
    // Gone (ESRCH), or a start time that positively differs, is still replaced.
    assert.equal(daemon.startBlocker({ pidFile, identity: noIdentity, isAlive: () => false }), null);
    assert.equal(daemon.startBlocker({ pidFile, identity: () => ({ startTime: 'proc:2', command: 'node daemon' }) }), null);
    assert.equal(daemon.writePidFile(pidFile, { identity: noIdentity, isAlive: () => false }).pid, process.pid);
    assert.equal(daemon.readPidFile(pidFile).startTime, me.startTime);
  });
});
