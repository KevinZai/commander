'use strict';

// CC-2258: a queued task records where it was queued and with what permission mode, and the daemon runs
// it there, with that mode, instead of in its own directory with auto permissions.
// Run: node --test commander/tests/queue-origin.test.js

const { describe, it, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// daemon.js and queue.js resolve their paths from HOME at require time.
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-queue-origin-')));
const saved = {};
for (const key of ['HOME', 'CCC_DAEMON_QUIET', 'CCC_CONFIG_DIR', 'CLAUDE_CONFIG_DIR', 'CLAUDECODE', 'PATH', 'FAKE_CLAUDE_LOG', 'FAKE_CLAUDE_MODE']) saved[key] = process.env[key];
process.env.HOME = TMP;
process.env.CCC_DAEMON_QUIET = '1';
process.env.CCC_CONFIG_DIR = path.join(TMP, '.claude');
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.CLAUDECODE;

const BIN = path.join(TMP, 'bin');
const LOG = path.join(TMP, 'claude-calls.jsonl');
const QUEUE_DIR = path.join(TMP, '.claude', 'commander', 'queue');
const PROJECT = path.join(TMP, 'project');
const KC = path.join(__dirname, '..', '..', 'bin', 'kc.js');
fs.mkdirSync(BIN);
fs.mkdirSync(PROJECT);
fs.copyFileSync(path.join(__dirname, 'fixtures', 'fake-claude.js'), path.join(BIN, 'claude'));
fs.chmodSync(path.join(BIN, 'claude'), 0o755);
process.env.PATH = BIN + path.delimiter + process.env.PATH;
process.env.FAKE_CLAUDE_LOG = LOG;
process.env.FAKE_CLAUDE_MODE = 'ok';

const queue = require('../queue');
const dispatcher = require('../dispatcher');
const daemon = require('../daemon');
const fakeCli = { skip: process.platform === 'win32' ? 'the fake claude CLI is a shebang script' : false };

after(() => {
  for (const key of Object.keys(saved)) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  fs.rmSync(TMP, { recursive: true, force: true });
});

function readItem(id) {
  return JSON.parse(fs.readFileSync(path.join(QUEUE_DIR, id + '.json'), 'utf8'));
}

/** Why the queue recorded item `id` as failed, or null when it did not fail. */
function failureReason(id) {
  const { status, error: reason } = readItem(id);
  return status === 'failed' ? reason : null;
}

function calls() {
  try { return fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)); } catch { return []; }
}

function flagValue(args, flag) {
  return args.indexOf(flag) === -1 ? undefined : args[args.indexOf(flag) + 1];
}

/** Run `fn` with stderr captured (the cost gate's estimate line). stdout carries the test report. */
async function quiet(fn) {
  const err = process.stderr.write;
  process.stderr.write = () => true;
  try { return await fn(); } finally { process.stderr.write = err; }
}

beforeEach(() => {
  fs.rmSync(QUEUE_DIR, { recursive: true, force: true });
  fs.rmSync(LOG, { force: true });
  daemon._resetForTests();
});

describe('queue.addTask records where and how the task may run', () => {
  it('records the queuing directory and the permission mode', () => {
    const item = queue.addTask('tidy the docs', 2, { cwd: PROJECT, permissionMode: 'acceptEdits' });
    assert.equal(item.cwd, PROJECT);
    assert.equal(item.permissionMode, 'acceptEdits');
    assert.deepEqual(readItem(item.id), item);
    assert.deepEqual(queue.runContext(readItem(item.id)), { cwd: PROJECT, permissionMode: 'acceptEdits' });
  });

  it('defaults to the directory of the process that queues', () => {
    assert.equal(queue.addTask('here', 1).cwd, process.cwd());
    assert.equal(queue.addTask('relative', 1, { cwd: '.' }).cwd, process.cwd());
  });

  it('defaults to auto at a terminal and to default inside a Claude Code session', () => {
    assert.equal(queue.defaultPermissionMode({}), 'auto');
    assert.equal(queue.defaultPermissionMode({ CLAUDECODE: '' }), 'auto');
    assert.equal(queue.defaultPermissionMode({ CLAUDECODE: '1' }), 'default');
    assert.equal(queue.addTask('terminal', 1, { cwd: PROJECT, env: {} }).permissionMode, 'auto');
    assert.equal(queue.addTask('agent', 1, { cwd: PROJECT, env: { CLAUDECODE: '1' } }).permissionMode, 'default');
    assert.equal(queue.addTask('agent, stated', 1, { cwd: PROJECT, env: { CLAUDECODE: '1' }, permissionMode: 'plan' }).permissionMode, 'plan');
  });

  it('refuses a mode broader than auto, or one it does not know', () => {
    for (const mode of ['bypassPermissions', 'dangerously-skip-permissions', 'AUTO', '', 7]) {
      assert.throws(() => queue.addTask('nope', 1, { cwd: PROJECT, permissionMode: mode }), /Unknown permission mode/, String(mode));
    }
    assert.deepEqual(queue.listTasks(), []);
  });

  it('runContext refuses an item that records no directory or no usable mode', () => {
    assert.throws(() => queue.runContext({ id: 'task-old', task: 'legacy' }), /task-old has no recorded working directory/);
    assert.throws(() => queue.runContext({ id: 'task-rel', cwd: 'project', permissionMode: 'auto' }), /no recorded working directory/);
    assert.throws(() => queue.runContext({ id: 'task-mode', cwd: PROJECT }), /no usable permission mode/);
    assert.throws(() => queue.runContext({ id: 'task-wide', cwd: PROJECT, permissionMode: 'bypassPermissions' }), /no usable permission mode/);
  });
});

describe('daemon runs a queued task where it was queued', () => {
  let origDispatchAsync;
  beforeEach(() => { origDispatchAsync = dispatcher.dispatchAsync; });
  afterEach(() => { dispatcher.dispatchAsync = origDispatchAsync; });

  it('passes the recorded directory and mode to the dispatcher', async () => {
    const item = queue.addTask('tidy the docs', 1, { cwd: PROJECT, permissionMode: 'acceptEdits' });
    let seen = null;
    dispatcher.dispatchAsync = (task, opts) => { seen = { task, opts }; return { result: 'ok', cost_usd: 0 }; };
    const out = await daemon.tick({ budget: 15000 });
    assert.equal(out.status, 'done');
    assert.notEqual(process.cwd(), PROJECT, 'the daemon itself is somewhere else');
    assert.equal(seen.task, 'tidy the docs');
    assert.equal(seen.opts.cwd, PROJECT);
    assert.equal(seen.opts.permissionMode, 'acceptEdits');
    assert.ok(!seen.opts.skipPermissions);
    assert.equal(readItem(item.id).status, 'done');
  });

  it('starts claude in the queuing directory with the recorded mode', fakeCli, async () => {
    queue.addTask('tidy the docs', 1, { cwd: PROJECT, permissionMode: 'plan' });
    const out = await quiet(() => daemon.tick({ budget: 15000 }));
    assert.equal(out.status, 'done');
    const ran = calls();
    assert.equal(ran.length, 1);
    assert.equal(ran[0].cwd, PROJECT);
    assert.equal(flagValue(ran[0].args, '--permission-mode'), 'plan');
    assert.ok(!ran[0].args.includes('--dangerously-skip-permissions'));
  });

  it('a task queued from inside a Claude Code session does not run with auto', fakeCli, async () => {
    queue.addTask('tidy the docs', 1, { cwd: PROJECT, env: { CLAUDECODE: '1' } });
    await quiet(() => daemon.tick({ budget: 15000 }));
    assert.equal(flagValue(calls()[0].args, '--permission-mode'), 'default');
  });

  it('fails an item queued without a directory instead of running it in its own', fakeCli, async () => {
    fs.mkdirSync(QUEUE_DIR, { recursive: true });
    const legacy = { id: 'task-1-old', task: 'queued by an older version', priority: 3, status: 'pending', created: new Date().toISOString(), started: null, completed: null, result: null, cost: 0, error: null };
    fs.writeFileSync(path.join(QUEUE_DIR, legacy.id + '.json'), JSON.stringify(legacy));
    const out = await daemon.tick({ budget: 15000 });
    assert.equal(out.status, 'failed');
    assert.match(failureReason(legacy.id), /no recorded working directory/);
    assert.equal(calls().length, 0);
  });

  it('fails an item whose recorded mode was widened by hand', fakeCli, async () => {
    const item = queue.addTask('tidy the docs', 1, { cwd: PROJECT, permissionMode: 'plan' });
    fs.writeFileSync(path.join(QUEUE_DIR, item.id + '.json'), JSON.stringify(Object.assign({}, item, { permissionMode: 'bypassPermissions' })));
    const out = await daemon.tick({ budget: 15000 });
    assert.equal(out.status, 'failed');
    assert.match(failureReason(item.id), /no usable permission mode/);
    assert.equal(calls().length, 0);
  });

  it('fails a task whose directory is gone, once, without running it elsewhere', fakeCli, async () => {
    const gone = path.join(TMP, 'removed-project');
    fs.mkdirSync(gone);
    const item = queue.addTask('tidy the docs', 1, { cwd: gone, permissionMode: 'auto' });
    fs.rmdirSync(gone);
    const out = await quiet(() => daemon.tick({ budget: 15000 }));
    assert.equal(out.status, 'failed');
    assert.match(failureReason(item.id), /must be an existing directory/);
    assert.equal(calls().length, 0);
  });
});

describe('ccc --queue', () => {
  function kc(args, env) {
    return spawnSync(process.execPath, [KC].concat(args), {
      cwd: PROJECT, encoding: 'utf8', timeout: 20000,
      env: Object.assign({}, process.env, { CLAUDECODE: '' }, env || {}),
    });
  }

  it('queues from the directory it is run in and says where the task will run', () => {
    const r = kc(['--queue', 'tidy the docs', '--priority', '2', '--permission-mode', 'acceptEdits']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^Queued: task-\S+ \(priority 2\)$/m);
    assert.ok(r.stdout.includes('Runs in ' + PROJECT + ' with permission mode acceptEdits.'), r.stdout);
    const tasks = queue.listTasks();
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].cwd, PROJECT);
    assert.equal(tasks[0].permissionMode, 'acceptEdits');
  });

  it('records auto from a terminal and default from inside a Claude Code session', () => {
    assert.equal(kc(['--queue', 'from a terminal']).status, 0);
    assert.equal(kc(['--queue', 'from an agent session'], { CLAUDECODE: '1' }).status, 0);
    const byTask = Object.fromEntries(queue.listTasks().map((t) => [t.task, t.permissionMode]));
    assert.deepEqual(byTask, { 'from a terminal': 'auto', 'from an agent session': 'default' });
  });

  it('refuses a permission mode it will not run with', () => {
    for (const mode of ['bypassPermissions', 'nonsense']) {
      const r = kc(['--queue', 'tidy the docs', '--permission-mode', mode]);
      assert.equal(r.status, 1, mode);
      assert.match(r.stderr, /--permission-mode for a queued task must be one of: plan, default, dontAsk, acceptEdits, auto/);
    }
    const missing = kc(['--queue', 'tidy the docs', '--permission-mode']);
    assert.equal(missing.status, 1);
    assert.deepEqual(queue.listTasks(), []);
  });
});
