'use strict';

// Codex #302 delta2 HIGH 3 and the imported-project cwd finding: a session is
// bound to the absolute root of the project it was dispatched for. Headless
// builds, resume and the YOLO loop run there; a missing or relative root stops
// the dispatch instead of silently running in the launch directory, and the
// project context and the cwd always come from the same root.

var test = require('node:test');
var assert = require('node:assert');
var EventEmitter = require('node:events');
var readline = require('node:readline');
var { PassThrough } = require('node:stream');
var fs = require('fs');
var os = require('os');
var path = require('path');

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-project-root-'));
process.env.CCC_CONFIG_DIR = path.join(tmp, 'config');
process.env.HOME = tmp; // modules that still write ~/.claude/commander write the temp home
process.env.USERPROFILE = tmp;
delete process.env.CCC_TMUX_SESSION;
// These builds are power-level and run with no terminal, where the cost gate refuses instead of asking
// (CC-2257). The gate is not what this file tests, so it is off except in the one test that turns it on.
process.env.CC_COST_GATE = 'off';

// Codex #302 delta3 NH3: no credential may reach the real Linear API from this suite. Every
// variable the integration reads is cleared, and any outbound request is recorded and refused,
// so a request that slips through fails the last test instead of being swallowed by the engine.
['CC_LINEAR_TOKEN', 'LINEAR_DEV_TOKEN_PERSONAL', 'LINEAR_API_KEY_PERSONAL', 'LINEAR_API_KEY',
  'KC_LINEAR_PROJECT', 'KC_LINEAR_TEAM'].forEach(function(k) { delete process.env[k]; });
var outbound = [];
function refuse(label) {
  return function() {
    outbound.push(label);
    throw new Error('project-root.test: outbound network refused (' + label + ')');
  };
}
['http', 'https'].forEach(function(name) {
  var mod = require(name);
  mod.request = refuse(name + '.request');
  mod.get = refuse(name + '.get');
});
require('net').connect = require('net').createConnection = refuse('net.connect');
require('tls').connect = refuse('tls.connect');
globalThis.fetch = function() { outbound.push('fetch'); return Promise.reject(new Error('outbound network refused (fetch)')); };
// The Linear integration itself is replaced by a recorder before the engine loads it.
var linearCalls = [];
var syncStatuses = [];
(function stubLinear() {
  var Module = require('module');
  var file = require.resolve('../integrations/linear');
  var stub = new Proxy({}, {
    get: function(_t, name) {
      if (typeof name !== 'string' || name === 'then') return undefined;
      return function() {
        linearCalls.push(name);
        if (name === 'syncSession') syncStatuses.push(arguments[1]);
        return Promise.resolve(null);
      };
    }
  });
  var m = new Module(file, module);
  m.filename = file;
  m.loaded = true;
  m.exports = stub;
  require.cache[file] = m;
})();

var projectRoot = require('../lib/project-root');
var state = require('../state');
var dispatcher = require('../dispatcher');
var Engine = require('../engine');
var knowledge = require('../knowledge');
var replay = require('../session-replay');

function mkProject(name) {
  var dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# ' + name + '\n');
  return fs.realpathSync(dir);
}

var dirA = mkProject('project-a');
var dirB = mkProject('project-b');

function stubDispatch() {
  var calls = [];
  var fake = function(task, options) {
    calls.push({ task: task, options: options || {} });
    var p = Promise.resolve({ result: 'ok', session_id: 'claude-1', cost_usd: 0 });
    return p;
  };
  dispatcher.dispatch = fake;
  dispatcher.dispatchWithRetry = fake;
  return calls;
}

function quietEngine() {
  var e = new Engine();
  e.rl = { close: function() {} }; // never open a readline on the runner's stdin
  e.ask = async function() { return ''; };
  e.pause = async function() {};
  return e;
}

async function quietly(fn) {
  var write = process.stdout.write;
  var out = '';
  process.stdout.write = function(chunk) {
    // node --test also sends binary test events over stdout while the build is awaiting input.
    if (typeof chunk !== 'string') return write.apply(this, arguments);
    out += chunk;
    return true;
  };
  try { await fn(); } finally { process.stdout.write = write; }
  return out;
}

test('normalizeRoot returns the absolute real path and rejects a missing directory', function() {
  assert.strictEqual(projectRoot.normalizeRoot('project-a', tmp), dirA);
  assert.throws(function() { projectRoot.normalizeRoot(path.join(tmp, 'gone')); }, /does not exist/);
});

// Codex #302 delta3 NH2: `..` after a symlink is resolved physically (the link target's parent),
// never collapsed lexically first (on macOS /var/.. is /private, not /).
test('normalizeRoot resolves .. after a symlink physically, as supplied', { skip: process.platform === 'win32' }, function() {
  var parent = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'physical-')));
  fs.mkdirSync(path.join(parent, 'real', 'inner'), { recursive: true });
  var link = path.join(tmp, 'link-to-inner');
  fs.symlinkSync(path.join(parent, 'real', 'inner'), link);
  var expected = path.join(parent, 'real');
  assert.strictEqual(projectRoot.normalizeRoot(link + '/..'), expected);
  assert.strictEqual(projectRoot.normalizeRoot('link-to-inner/..', tmp), expected);
  // A stored root must already be canonical (review of PR #308, High 2): a non-canonical one is refused, not re-resolved.
  assert.strictEqual(projectRoot.checkStoredRoot(link + '/..').dir, null);
  assert.strictEqual(projectRoot.checkStoredRoot(expected).dir, expected);
});

// Codex #302 delta4 M-windows: on win32 `C:repo` is relative to drive C's current directory, not to the
// base; joining it to C:\\work gave C:\\work\\C:repo. A drive-relative path or base is refused with a clear
// error. process.platform is stubbed to win32 so the path.win32 branch runs on any host.
test('a Windows drive-relative project path or base is refused, never joined to the base', function(t) {
  var real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  t.after(function() { Object.defineProperty(process, 'platform', real); });
  // CC-2226 (ex CC-2207, L302-20): on the base's own drive `C:repo` means <base>\\repo, as before #302; only a
  // drive-relative path on another drive (whose current directory is unknown) is refused.
  assert.throws(function() { projectRoot.normalizeRoot('C:repo', 'C:\\work'); }, /does not exist: C:\\work\\repo$/);
  assert.throws(function() { projectRoot.normalizeRoot('c:repo', 'C:\\work'); }, /does not exist: C:\\work\\repo$/);
  assert.throws(function() { projectRoot.normalizeRoot('D:repo', 'C:\\work'); }, /drive-relative/);
  assert.throws(function() { projectRoot.normalizeRoot('d:', 'C:\\work'); }, /drive-relative/);
  assert.throws(function() { projectRoot.normalizeRoot('repo', 'C:work'); }, /drive-relative/);
  // A fully qualified path is not drive-relative; here it simply does not exist.
  assert.throws(function() { projectRoot.normalizeRoot('C:\\no-such-ccc-dir'); }, /does not exist: C:\\no-such-ccc-dir$/);
  assert.throws(function() { projectRoot.normalizeRoot('repo', 'C:\\work'); }, /does not exist: C:\\work\\repo$/);
});

test('a relative stored root is refused, never re-resolved against the current directory', function() {
  var r = projectRoot.activeRoot({ activeProject: { dir: 'project-a', name: 'a' } });
  assert.strictEqual(r.dir, null);
  assert.match(r.error, /not absolute/);
});

test('a missing stored root is an error, not a fallback to the launch directory', function() {
  var r = projectRoot.activeRoot({ activeProject: { dir: path.join(tmp, 'gone'), name: 'gone' } });
  assert.strictEqual(r.dir, null);
  assert.match(r.error, /unavailable/);
  assert.deepStrictEqual(projectRoot.activeRoot({}), { dir: null, error: null });
});

test('headless build binds the session to the project root and sends that project\'s context', async function() {
  state.updateState({ activeProject: { dir: dirA, name: 'project-a' }, user: { level: 'power' } });
  var calls = stubDispatch();
  await quietly(function() { return quietEngine().executeBuild('add a health endpoint'); });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].options.cwd, dirA);
  assert.ok(calls[0].task.indexOf('(' + dirA + ')') !== -1, 'project context names the same root as the cwd');
  var session = state.listSessions().find(function(s) { return /health endpoint/.test(s.task); });
  assert.strictEqual(session.projectDir, dirA);
});

test('each build scans plugins once and keeps the pipeline out of the system prompt', async function(t) {
  state.updateState({ activeProject: { dir: dirA, name: 'project-a' }, user: { level: 'power' } });
  var calls = stubDispatch();
  var engine = quietEngine();
  engine.ask = async function() { return 'build a report'; };
  var plugins = require('../plugins');
  var detection = {
    installed: ['gstack'],
    phaseTools: {
      plan: { tools: [], fallback: 'local planner' },
      test: { tools: [{ package: 'gstack', skill: 'fixture-qa' }] },
    },
  };
  var detect = t.mock.method(plugins, 'detectPlugins', function() { return detection; });
  var plan = t.mock.method(plugins, 'buildDispatchPlan');

  var out = require('../tui').stripAnsi(await quietly(function() { return engine.nightBuild(); }));
  assert.match(out, /Build Pipeline/);
  assert.match(out, /o Research-driven planning -> local planner/);
  assert.match(out, /v QA testing -> \/fixture-qa \(gstack\)/);
  assert.ok(out.includes(plugins.getAttribution(detection.installed)));
  assert.strictEqual(detect.mock.callCount(), 1);
  assert.strictEqual(plan.mock.callCount(), 1);

  detection = { installed: [], phaseTools: {} };
  var plain = await quietly(function() { return engine.executeBuild('build a report'); });
  assert.doesNotMatch(plain, /Build Pipeline|Powered by:/);
  assert.strictEqual(detect.mock.callCount(), 2);
  assert.strictEqual(calls.length, 2);
  assert.match(calls[0].options.systemPrompt, /^## CCC Project Manager/);
  assert.doesNotMatch(calls[0].options.systemPrompt, /fixture-qa|local planner/);
  assert.strictEqual(calls[0].options.systemPrompt, calls[1].options.systemPrompt);
});

// CC-2257: the menu's budget is picked for the person, so it never lifts the cost ceiling; with nobody to
// ask, a build over the ceiling is refused and nothing claims to have been built.
test('headless build over the cost ceiling dispatches nothing and says why', async function() {
  state.updateState({ activeProject: { dir: dirA, name: 'project-a' }, user: { level: 'power' } });
  var calls = stubDispatch();
  delete process.env.CC_COST_GATE;
  var out;
  try {
    out = await quietly(function() { return quietEngine().executeBuild('add a metrics endpoint'); });
  } finally {
    process.env.CC_COST_GATE = 'off';
  }
  assert.strictEqual(calls.length, 0, 'the build was not dispatched');
  assert.match(out, /Not started: estimated cost \$[\d.]+-\$[\d.]+ .* is over your \$2 cost ceiling/);
  assert.match(out, /The \$10 budget was picked for this run, not by you/);
  assert.doesNotMatch(out, /BUILD COMPLETE|Claude is working/);
  var session = state.listSessions().find(function(s) { return /metrics endpoint/.test(s.task); });
  assert.strictEqual(session.outcome, 'cancelled', 'recorded as not run, not as a success or an error');
});

test('cancelling either interactive build stops dispatch and never reports success', async function(t) {
  state.updateState({ activeProject: { dir: dirA }, user: { level: 'power' } });
  var original = Object.getOwnPropertyDescriptor(process, 'stdin');
  var input = Object.assign(new EventEmitter(), {
    isTTY: true, isRaw: false, resume() {}, pause() {},
    setRawMode(raw) { this.isRaw = raw; },
  });
  Object.defineProperty(process, 'stdin', { configurable: true, value: input });
  t.after(function() { Object.defineProperty(process, 'stdin', original); });
  var lessons = t.mock.method(knowledge, 'extractAndStore', function() {});
  var replays = t.mock.method(replay, 'saveReplay', function() {});
  var keys = [Buffer.from('q'), '\x1b'];
  var signals = [];
  t.mock.method(dispatcher, 'dispatchWithRetry', async function(_task, opts) {
    signals.push(opts.signal);
    await new Promise(function(resolve) { setImmediate(resolve); });
    input.emit('data', keys.shift());
    if (opts.signal && opts.signal.aborted) throw opts.signal.reason;
    return { result: 'unexpected success' };
  });
  var before = syncStatuses.length;
  var engine = quietEngine();
  var out = await quietly(async function() {
    await engine.executeBuild('cancel a build');
    await engine.executeBuildFromIssue({ title: 'cancel an issue', id: 'fixture', identifier: 'TEST-1' });
  });
  assert.strictEqual(signals.length, 2);
  assert.ok(signals.every(function(signal) { return signal && signal.aborted; }));
  assert.strictEqual(input.isRaw, false);
  assert.strictEqual(input.listenerCount('data'), 0);
  assert.doesNotMatch(out, /BUILD COMPLETE|Session replay saved/);
  assert.deepStrictEqual(syncStatuses.slice(before), ['started']);
  assert.strictEqual(lessons.mock.callCount(), 0);
  assert.strictEqual(replays.mock.callCount(), 0);
  var sessions = state.listSessions().filter(function(s) { return /^cancel a/.test(s.task); });
  assert.deepStrictEqual(sessions.map(function(s) { return s.outcome; }), ['cancelled', 'cancelled']);
  assert.match(fs.readFileSync(path.join(state.COMMANDER_DIR, 'yolo-status.txt'), 'utf8'), /^CANCELLED:/);
});

for (const [name, key] of [['Ctrl+C', '\x03'], ['q', 'q'], ['Escape', '\x1b']]) {
  test(name + ' cancels both builds without closing readline or consuming the next answer', { timeout: 5000 }, async function(t) {
    state.updateState({ activeProject: { dir: dirA }, user: { level: 'power' } });
    var original = Object.getOwnPropertyDescriptor(process, 'stdin');
    var input = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode(raw) { this.isRaw = raw; },
    });
    var output = new PassThrough();
    var engine = new Engine();
    engine.rl = readline.createInterface({ input, output, terminal: true });
    Object.defineProperty(process, 'stdin', { configurable: true, value: input });
    t.after(function() {
      Object.defineProperty(process, 'stdin', original);
      engine.rl.close();
    });
    var keypressListeners = input.listeners('keypress');
    var dataListeners = input.listeners('data');
    var enterLines = [];
    output.on('data', function(chunk) {
      if (chunk.includes('Press Enter...')) {
        enterLines.push(engine.rl.line);
        setImmediate(function() { input.write('\r'); });
      }
    });
    var signals = [];
    t.mock.method(dispatcher, 'dispatchWithRetry', async function(_task, opts) {
      signals.push(opts.signal);
      input.write(key);
      opts.signal.throwIfAborted();
      return { result: 'unexpected success' };
    });
    await quietly(async function() {
      await engine.executeBuild('interrupt a build');
      // The issue picker and cost confirmation both release raw mode and pause stdin.
      input.setRawMode(false);
      input.pause();
      await engine.executeBuildFromIssue({ title: 'interrupt an issue', id: 'fixture', identifier: 'TEST-2' });
    });
    assert.strictEqual(signals.length, 2);
    assert.ok(signals.every(function(signal) { return signal.aborted; }));
    assert.deepStrictEqual(enterLines, ['', '']);
    assert.deepStrictEqual(input.listeners('keypress'), keypressListeners);
    assert.deepStrictEqual(input.listeners('data'), dataListeners);
    assert.strictEqual(input.isRaw, true);
    assert.strictEqual(input.readableFlowing, true);
    var answer = engine.ask('Next task? ');
    input.write('new task\r');
    assert.strictEqual(await answer, 'new task');
  });
}

test('headless build with a missing imported project dispatches nothing', async function() {
  state.updateState({ activeProject: { dir: path.join(tmp, 'gone'), name: 'gone' }, user: { level: 'power' } });
  var calls = stubDispatch();
  var out = await quietly(function() { return quietEngine().executeBuild('add a ready endpoint'); });
  assert.strictEqual(calls.length, 0, 'no dispatch into the launch directory');
  assert.match(out, /unavailable/);
});

test('resume runs in the session\'s bound root even after another project is imported', async function() {
  state.updateState({ activeProject: { dir: dirB, name: 'project-b' } });
  var session = state.createSession({ task: 'resume me', project: null });
  state.updateSession(session.id, { projectDir: dirA, claudeSessionId: 'abc-123' });
  var calls = stubDispatch();
  await quietly(function() { return quietEngine().resumeSession(state.getSession(session.id)); });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].options.cwd, dirA);
  assert.strictEqual(calls[0].options.resume, 'abc-123');
});

test('resume refuses when the bound root is gone', async function() {
  var session = state.createSession({ task: 'resume gone', project: null });
  state.updateSession(session.id, { projectDir: path.join(tmp, 'gone'), claudeSessionId: 'abc-124' });
  var calls = stubDispatch();
  var out = await quietly(function() { return quietEngine().resumeSession(state.getSession(session.id)); });
  assert.strictEqual(calls.length, 0);
  assert.match(out, /unavailable/);
});

test('a legacy session without a bound root resumes in the active project', async function() {
  state.updateState({ activeProject: { dir: dirB, name: 'project-b' } });
  var session = state.createSession({ task: 'legacy', project: null });
  state.updateSession(session.id, { claudeSessionId: 'abc-125' });
  var calls = stubDispatch();
  await quietly(function() { return quietEngine().resumeSession(state.getSession(session.id)); });
  assert.strictEqual(calls[0].options.cwd, dirB);
});

// CC-2226 (ex CC-2207, L302-02): a session saved before binding with no Claude session id would start a fresh,
// editable "Continue:" run in whatever project is active now. It is refused instead.
test('a legacy session with neither a bound root nor a Claude session id is refused', async function() {
  state.updateState({ activeProject: { dir: dirB, name: 'project-b' } });
  var session = state.createSession({ task: 'legacy unbound', project: null });
  var calls = stubDispatch();
  var out = await quietly(function() { return quietEngine().resumeSession(state.getSession(session.id)); });
  assert.strictEqual(calls.length, 0, 'nothing dispatched into the active project');
  assert.match(out, /predates project binding/);
});

// CC-2226 (ex CC-2207, L302-02): "Start fresh with a summary" restarts the task where the session ran, not in the
// project that happens to be active now.
test('a summary restart runs in the session\'s bound root, not the active project', async function() {
  state.updateState({ activeProject: { dir: dirB, name: 'project-b' }, user: { level: 'power' } });
  var session = state.createSession({ task: 'summary restart', project: null });
  state.updateSession(session.id, { projectDir: dirA });
  state.updateState({ activeSession: session.id });
  var calls = stubDispatch();
  var actions = require('../actions/session');
  await quietly(function() { return actions.resume_with_summary(quietEngine(), require('../tui'), state); });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].options.cwd, dirA);
  var restarted = state.listSessions().find(function(s) { return /Continue: summary restart/.test(s.task); });
  assert.strictEqual(restarted.projectDir, dirA);
});

// CC-2226 (ex CC-2207, L302-02): a stored root is canonical when it is saved; one that is now a symlink was
// replaced after the fact and is refused instead of being rebound to the link's target.
test('a stored root that has become a symlink is refused', { skip: process.platform === 'win32' }, function() {
  var stored = mkProject('swapped');
  var elsewhere = mkProject('elsewhere');
  fs.rmSync(stored, { recursive: true, force: true });
  fs.symlinkSync(elsewhere, stored);
  var r = projectRoot.checkStoredRoot(stored, 'Session project');
  assert.strictEqual(r.dir, null);
  assert.match(r.error, /symlink/);
});

// Review of PR #308 (High 2): checking only the last component let a session resume in another project after a
// PARENT directory was swapped for a symlink. A stored root is the canonical path saved at import or dispatch, so
// it must resolve to itself; anything else (a swapped parent, or a non-canonical value an older release stored,
// such as /var/tmp on macOS) is refused with a re-import message instead of silently rebinding.
test('a stored root whose parent has become a symlink is refused', { skip: process.platform === 'win32' }, function() {
  var base = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'parent-swap-')));
  fs.mkdirSync(path.join(base, 'a', 'proj'), { recursive: true });
  fs.mkdirSync(path.join(base, 'b', 'proj'), { recursive: true });
  var stored = path.join(base, 'a', 'proj');
  assert.strictEqual(projectRoot.checkStoredRoot(stored).dir, stored, 'canonical and untouched: accepted');
  fs.renameSync(path.join(base, 'a'), path.join(base, 'a-moved'));
  fs.symlinkSync(path.join(base, 'b'), path.join(base, 'a'));
  var r = projectRoot.checkStoredRoot(stored, 'Session project');
  assert.strictEqual(r.dir, null);
  assert.match(r.error, /resolves to .*b[\\/]proj.*re-import/i);
});

test('a stored root saved in a non-canonical form is refused', { skip: process.platform !== 'darwin' }, function() {
  var r = projectRoot.checkStoredRoot('/var/tmp', 'Imported project');
  assert.strictEqual(r.dir, null);
  assert.match(r.error, /\/private\/var\/tmp/);
});

// Review of PR #308 (second pass, Medium): the stored root is compared with its realpath exactly. Trimming a trailing
// separator refused a POSIX directory whose name ends in a literal backslash, a Windows drive root (C:\) and a UNC
// share root (\\server\share\). BS is a backslash, built at runtime.
var BS = String.fromCharCode(92);

test('a canonical POSIX root whose name ends in a backslash is accepted', { skip: process.platform === 'win32' }, function() {
  var dir = path.join(fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'bs-'))), 'odd' + BS);
  fs.mkdirSync(dir);
  var imported = projectRoot.normalizeRoot(dir);
  assert.strictEqual(imported, dir, 'import keeps the literal backslash');
  var r = projectRoot.checkStoredRoot(imported);
  assert.strictEqual(r.error, null);
  assert.strictEqual(r.dir, dir);
});

test('canonical Windows drive and UNC share roots are accepted (simulated win32 filesystem)', function(t) {
  var realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
  var native = fs.realpathSync.native;
  var stat = fs.statSync;
  var lstat = fs.lstatSync;
  var roots = ['C:' + BS, BS + BS + 'server' + BS + 'share' + BS, 'C:' + BS + 'work' + BS + 'repo'];
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  fs.realpathSync.native = function(p) { if (roots.indexOf(p) !== -1) return p; throw new Error('ENOENT: ' + p); };
  fs.statSync = function() { return { isDirectory: function() { return true; } }; };
  fs.lstatSync = function() { return { isSymbolicLink: function() { return false; } }; };
  t.after(function() {
    Object.defineProperty(process, 'platform', realPlatform);
    fs.realpathSync.native = native;
    fs.statSync = stat;
    fs.lstatSync = lstat;
  });
  roots.forEach(function(root) {
    var r = projectRoot.checkStoredRoot(root);
    assert.strictEqual(r.error, null, root + ': ' + r.error);
    assert.strictEqual(r.dir, root);
  });
});

test('the YOLO loop and open-project store and use the absolute root', function() {
  var src = fs.readFileSync(path.join(__dirname, '..', 'engine.js'), 'utf8');
  var yolo = src.slice(src.indexOf('async yoloLoop()'));
  assert.match(yolo, /var yoloRoot = dispatchRoot\(\);/, 'YOLO resolves the project root once');
  assert.match(yolo, /cwd: yoloRoot\.dir/, 'YOLO cycles run in the project root');
  var infra = fs.readFileSync(path.join(__dirname, '..', 'actions', 'infra.js'), 'utf8');
  assert.match(infra, /normalizeRoot\(project\.dir\)/, 'open_project stores the absolute root');
});

test('no test in this file made an outbound network request', function() {
  assert.ok(linearCalls.indexOf('syncSession') !== -1, 'the engine used the stubbed Linear integration');
  assert.deepStrictEqual(outbound, []);
});
