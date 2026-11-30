#!/usr/bin/env node
'use strict';

/**
 * CC Commander — Local MCP Server (v4.0 Beta)
 *
 * Implements MCP stdio transport (JSON-RPC 2.0 over stdin/stdout).
 * No external dependencies. Uses the Node.js range declared in package.json.
 *
 * Usage:
 *   node commander/mcp-server/index.js
 *
 * Or via package.json bin (after npm link):
 *   cc-commander mcp
 *
 * Wire into Claude Code / Cursor / Windsurf:
 *   .claude/mcp.json:
 *   {
 *     "commander": {
 *       "command": "node",
 *       "args": ["/path/to/commander/mcp-server/index.js"],
 *       "env": { "COMMANDER_LICENSE": "free" }
 *     }
 *   }
 */

var readline = require('readline');
var TOOLS = require('./tools');
var loader = require('./skills-loader');
var translator = require('./translator');
var path = require('path');
var fs = require('fs');
var os = require('os');
var crypto = require('crypto');

var pkg = require('../../package.json');
var isOffline = require('../cowork-plugin/lib/network-mode').isOffline;
var BRAND = require('../branding');
var lane = require('../lib/lane');
var processIdentity = require('../lib/process-identity').processIdentity;

var SERVER_INFO = {
  name: 'commander',
  version: pkg.version,
};

var CAPABILITIES = {
  tools: {},
};

// ─── JSON-RPC helpers ──────────────────────────────────────────

function reply(id, result) {
  var msg = JSON.stringify({ jsonrpc: '2.0', id: id, result: result });
  process.stdout.write(msg + '\n');
}

function replyError(id, code, message) {
  var msg = JSON.stringify({ jsonrpc: '2.0', id: id, error: { code: code, message: message } });
  process.stdout.write(msg + '\n');
}

// ─── Tool Handlers ─────────────────────────────────────────────

function handleListSkills(args) {
  return loader.listSkills(args);
}

function handleGetSkill(args) {
  var skill = loader.getSkill(args.name);
  if (!skill) return { error: 'Skill not found: ' + args.name };
  return skill;
}

function handleSearch(args) {
  return { results: loader.searchSkills(args.query, args.limit) };
}

function handleSuggestFor(args) {
  return { suggestions: loader.suggestFor(args.task) };
}

function handleInvokeSkill(args) {
  var skill = loader.getSkill(args.name);
  if (!skill) return { error: 'Skill not found: ' + args.name, confidence: 0 };
  if (skill.error) return { error: skill.error, confidence: 0 };
  return {
    skill: args.name,
    content: skill.content,
    ...(skill.license ? { license: skill.license } : {}),
    context: args.context || '',
    confidence: 0.85,
    note: 'Local mode: skill content returned. Claude Code handles execution.',
  };
}

function handleListAgents(_args) {
  var agentsDir = path.join(__dirname, '..', 'cowork-plugin', 'agents');
  var agents = [];
  try {
    var entries = fs.readdirSync(agentsDir, { withFileTypes: true });
    for (var entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      var name = entry.name.replace('.md', '');
      var tier = ['reviewer', 'builder', 'researcher', 'debugger', 'fleet-worker'].includes(name) ? 'pro' : 'free';
      agents.push({ name: name, tier: tier, path: path.join(agentsDir, entry.name) });
    }
  } catch (_) {}
  var args = _args || {};
  if (args.tier) agents = agents.filter(function(a) { return a.tier === args.tier; });
  return { agents: agents.map(function(a) { return { name: a.name, tier: a.tier }; }) };
}

function handleGetAgent(args) {
  var agentsDir = path.join(__dirname, '..', 'cowork-plugin', 'agents');
  var agentsDirResolved = path.resolve(agentsDir);
  var resolved = path.resolve(agentsDir, args.name + '.md');
  if (!resolved.startsWith(agentsDirResolved + path.sep)) {
    return { error: 'Agent not found: ' + args.name };
  }
  var agentPath = resolved;
  try {
    var content = fs.readFileSync(agentPath, 'utf8');
    return { name: args.name, content: content };
  } catch (_) {
    return { error: 'Agent not found: ' + args.name };
  }
}

/**
 * A dispatch hint for a shipped agent: the command and its argv as data, so no
 * caller pastes the task into a shell line. The name must be a plain token that
 * names a file in the plugin's agents dir.
 */
function handleInvokeAgent(args) {
  var name = args && args.name;
  var task = requireString(args && args.task, 'task');
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error('Unknown agent: ' + String(name));
  var agentsDir = path.join(__dirname, '..', 'cowork-plugin', 'agents');
  if (!fs.existsSync(path.join(agentsDir, name + '.md'))) throw new Error('Unknown agent: ' + name);
  return {
    agent: name,
    task: task,
    note: 'Local mode: use Claude Code /ccc-' + name + ' with the task context below.',
    // The task follows "--", so a task that starts with "-" is never read as a ccc option.
    dispatch: { command: 'ccc', argv: ['--dispatch', '--agent', name, '--', task] },
  };
}

function handleStatus(_args) {
  var configDir = path.join(os.homedir(), '.claude', 'commander');
  var license = 'free';
  var usage = 0;
  try { license = process.env.COMMANDER_LICENSE || 'free'; } catch (_) {}
  try {
    var usageFile = path.join(configDir, 'usage.json');
    if (fs.existsSync(usageFile)) {
      var data = JSON.parse(fs.readFileSync(usageFile, 'utf8'));
      usage = data.callsThisMonth || 0;
    }
  } catch (_) {}

  return {
    version: pkg.version,
    license: license,
    usageThisMonth: usage,
    usageCap: license === 'pro' ? null : 1000,
    mode: 'local',
    skillCount: loader.listSkills({}).total,
  };
}

function handleUpdate(_args) {
  var checkPath = path.join(__dirname, '..', 'update-check.js');
  var checker;
  try {
    checker = require(checkPath);
  } catch (_) {
    return { currentVersion: pkg.version, latestVersion: null, note: 'Run: npm view cc-commander version' };
  }
  if (typeof checker.checkForUpdate !== 'function') {
    return { currentVersion: pkg.version, latestVersion: null, note: 'Run: npm view cc-commander version' };
  }
  // checkForUpdate() is async and applies the shared CCC_OFFLINE guard
  // (cowork-plugin/lib/network-mode.js) before any request; the router (see
  // handleRequest) awaits it before replying.
  return checker.checkForUpdate({ localVersion: pkg.version }).then(function (result) {
    var note;
    if (result.offline && result.status === 'unknown') note = 'Offline mode (CCC_OFFLINE or "offline": true): update check skipped, no request made.';
    else if (result.status === 'outdated') note = checker.remediationText();
    else if (result.status === 'unknown') note = 'Could not reach the update server — offline or rate-limited. Try again later.';
    else note = 'Up to date.';
    var out = {
      currentVersion: result.installed,
      latestVersion: result.latest,
      status: result.status,
      note: note,
    };
    if (result.offline) out.offline = true;
    return out;
  }).catch(function () {
    return { currentVersion: pkg.version, latestVersion: null, note: 'Update check failed.' };
  });
}

function handleInit(args) {
  var templatePath = path.join(__dirname, '..', '..', 'CLAUDE.md.template');
  var template = '';
  try { template = fs.readFileSync(templatePath, 'utf8'); } catch (_) { template = '# CLAUDE.md\n\nGenerated by CC Commander ' + pkg.version; }
  if (args.projectName) template = template.replace(/\{PROJECT_NAME\}/g, args.projectName);
  if (args.stack) template = template + '\n\n## Stack\n' + args.stack;
  return { content: template, projectName: args.projectName || 'my-project' };
}

// ─── Local record stores ───────────────────────────────────────
// Notes, plans and pushed tasks persist before a tool reports success. A
// failed read or write propagates as a tool error (isError) instead of a
// success response for a record that never landed. An unreadable store is
// never overwritten with an empty list.

// The lane's state dir (CCC_CONFIG_DIR > CLAUDE_CONFIG_DIR > ~/.claude), as the CLI uses.
function storeDir() {
  return lane.resolveLane(process.env).stateDir;
}

var LOCK_STALE_MS = 10 * 1000;
var LOCK_WAIT_MS = 2 * 1000;

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Run fn(guard) while holding <file>.lock, published exclusively (publishExclusive) so two servers
 * (one per session) never interleave a read-modify-write. A lock older than
 * LOCK_STALE_MS is left by a dead writer and is broken; a live one is waited
 * on for up to LOCK_WAIT_MS (on every retry path), then the call fails instead
 * of losing a record. The lock holds a unique token: guard.assertOwned()
 * re-reads it right before a write, so a slow writer whose lock was broken as
 * stale fails instead of saving its older snapshot, and release removes the
 * lock only while it is still ours.
 */
// A lock's content is `<pid>:<random>[:<start time, base64url>]`. The start time (lib/process-identity.js) tells a
// live holder from an unrelated process that has since been given the same pid (review of PR #308, Medium 7).
function currentIdentity(pid) {
  var fn = typeof deps.processIdentity === 'function' ? deps.processIdentity : processIdentity;
  try { return fn(pid); } catch (_) { return null; }
}

var ownStartTime;
function lockToken() {
  if (ownStartTime === undefined || typeof deps.processIdentity === 'function') {
    var id = currentIdentity(process.pid);
    ownStartTime = id && id.startTime ? id.startTime : null;
  }
  var token = process.pid + ':' + crypto.randomBytes(8).toString('hex');
  return ownStartTime ? token + ':' + Buffer.from(ownStartTime, 'utf8').toString('base64url') : token;
}

/**
 * 'gone', 'live', or 'unknown' (no readable pid) for a lock's content, as in hooks/lib/atomic-json.mjs. A pid that
 * no longer runs is gone. A running pid is gone only when the lock records a start time and the pid's current start
 * time is readable and different (the pid was reused); when it cannot be read the holder counts as live, so a lock
 * that may still be in use is never broken.
 */
function lockHolder(content) {
  if (content == null) return 'unknown';
  var parts = String(content).trim().split(':');
  var pid = Number(parts[0]);
  if (!Number.isInteger(pid) || pid <= 0) return 'unknown';
  var recorded = null;
  if (parts[2]) { try { recorded = Buffer.from(parts[2], 'base64url').toString('utf8'); } catch (_) { recorded = null; } }
  if (pid !== process.pid) {
    try { process.kill(pid, 0); } catch (err) { if (err && err.code === 'ESRCH') return 'gone'; }
  }
  if (!recorded) return 'live';
  var now = currentIdentity(pid);
  if (!now || !now.startTime) return 'live';
  return now.startTime === recorded ? 'live' : 'gone';
}

function readLockOrNull(lockFile) {
  try { return fs.readFileSync(lockFile, 'utf8'); } catch (_) { return null; }
}

/**
 * Create `file` holding `token`, or return false when it already exists. The token is written to a unique temp file
 * first and published with link(2), which fails with EEXIST when the file exists, so the file never exists empty
 * or half-written: a crash between creating and writing it cannot leave a file that blocks every writer (review of
 * PR #308, second pass). Where hard links are unsupported, an O_EXCL create plus write is the fallback.
 */
function publishExclusive(file, token) {
  var tmp = file + '.' + process.pid + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  // Open exclusively first: once this succeeds the temp file is ours, so a failed token write (ENOSPC, say)
  // is cleaned up below, and a temp file we did not create is never removed.
  var tmpFd = fs.openSync(tmp, 'wx', 0o600);
  try {
    try { fs.writeSync(tmpFd, token); } finally { fs.closeSync(tmpFd); }
    fs.linkSync(tmp, file);
    return true;
  } catch (err) {
    if (err && err.code === 'EEXIST') return false;
    if (!err || ['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'].indexOf(err.code) === -1) throw err;
    var fd;
    try { fd = fs.openSync(file, 'wx', 0o600); } catch (e2) { if (e2 && e2.code === 'EEXIST') return false; throw e2; }
    try { fs.writeSync(fd, token); } finally { fs.closeSync(fd); }
    return true;
  } finally {
    try { fs.unlinkSync(tmp); } catch (_) {}
  }
}

/** The fixed recovery error for an abandoned reclaim guard. */
function abandonedGuardError(guardFile) {
  return new Error('Store lock guard ' + guardFile + ' was left behind by a writer that stopped (or it has been held '
    + 'longer than ' + (LOCK_STALE_MS / 1000) + ' s). Stop every Commander session that writes this store, then '
    + 'delete that file; nothing was saved.');
}

/**
 * Hold <lock>.reclaim while fn runs. Stale-lock removal and a writer's final ownership check plus store rename both
 * run under it, so a reclaimer can never remove a lock between that check and the rename, and two reclaimers never
 * both act on the same stale lock (review of PR #308, High 3). The guard is removed only by the process that created
 * it, by its own token. An abandoned guard (its holder is gone, it is older than LOCK_STALE_MS, or it holds no
 * readable token past that age) is never removed automatically, since a breaker paused after reading it could
 * later remove a live replacement; the write fails with a recovery message naming the file instead. Returns null
 * when a live guard is held.
 */
function withReclaimGuard(lockFile, fn) {
  var guardFile = lockFile + '.reclaim';
  var token = lockToken();
  if (!publishExclusive(guardFile, token)) {
    var content = readLockOrNull(guardFile);
    var age = 0;
    try { age = Date.now() - fs.statSync(guardFile).mtimeMs; } catch (_) { return null; }   // just released
    var holder = lockHolder(content);
    if (age > LOCK_STALE_MS || holder === 'gone') throw abandonedGuardError(guardFile);
    return null;
  }
  try {
    return { value: fn() };
  } finally {
    if (readLockOrNull(guardFile) === token) { try { fs.unlinkSync(guardFile); } catch (_) {} }
  }
}

/**
 * Remove lockFile only if it still holds `observed`, is older than LOCK_STALE_MS, and its holder is gone, all
 * re-checked under the reclaim guard. True when it was removed.
 */
function reclaimStaleLock(lockFile, observed) {
  var r = withReclaimGuard(lockFile, function () {
    var content = readLockOrNull(lockFile);
    if (content === null || content !== observed) return false;
    var age;
    try { age = Date.now() - fs.statSync(lockFile).mtimeMs; } catch (_) { return false; }
    if (age <= LOCK_STALE_MS || lockHolder(content) === 'live') return false;
    try { fs.unlinkSync(lockFile); return true; } catch (_) { return false; }
  });
  return Boolean(r && r.value);
}

/**
 * Run fn(guard) while holding <file>.lock, published exclusively (publishExclusive) so two servers
 * (one per session) never interleave a read-modify-write. A lock older than
 * LOCK_STALE_MS whose holder is gone is reclaimed under the reclaim guard; a
 * live one is waited on for up to LOCK_WAIT_MS (on every retry path), then the
 * call fails instead of losing a record. The lock holds a unique token:
 * guard.commit(fn) re-reads it under the reclaim guard and runs the store
 * rename there, so a writer whose lock was reclaimed fails instead of saving
 * its older snapshot, and release removes the lock only while it is still ours.
 */
function withStoreLock(file, fn) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  } catch (err) {
    throw new Error('Could not save ' + file + ': ' + err.message);
  }
  var lockFile = file + '.lock';
  var token = lockToken();
  var deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    if (Date.now() >= deadline) throw new Error('Store ' + file + ' is locked by another writer; try again');
    var created;
    try { created = publishExclusive(lockFile, token); } catch (err) {
      throw new Error('Could not lock ' + file + ': ' + (err && err.message));
    }
    if (created) break;
    var observed = readLockOrNull(lockFile);
    var age = 0;
    try { age = Date.now() - fs.statSync(lockFile).mtimeMs; } catch (_) { sleepSync(5); continue; }
    // An old lock is reclaimed only when its holder is gone (or names no pid). A live writer paused past
    // LOCK_STALE_MS keeps it, so no other writer saves and acknowledges a record that the paused writer's
    // later rename would overwrite (CC-2226, ex CC-2207 L302-09).
    if (observed !== null && age > LOCK_STALE_MS && lockHolder(observed) !== 'live' && reclaimStaleLock(lockFile, observed)) continue;
    sleepSync(25);
  }
  function owned() {
    return readLockOrNull(lockFile) === token;
  }
  var lost = 'Lost the lock on ' + file + ' to another writer; nothing was saved, try again';
  var guard = {
    assertOwned: function () {
      if (!owned()) throw new Error(lost);
    },
    // Run the final check and the store rename under the reclaim guard, waiting for it within LOCK_WAIT_MS.
    commit: function (fn2) {
      var until = Date.now() + LOCK_WAIT_MS;
      for (;;) {
        var r = withReclaimGuard(lockFile, function () {
          if (!owned()) throw new Error(lost);
          return fn2();
        });
        if (r) return r.value;
        if (Date.now() >= until) throw new Error('Store ' + file + ' is busy; nothing was saved, try again');
        sleepSync(5);
      }
    },
  };
  try {
    return fn(guard);
  } finally {
    if (owned()) { try { fs.unlinkSync(lockFile); } catch (_) {} }
  }
}

// The store's raw bytes (null when it does not exist), for the compare-and-swap check before a write.
function storeSnapshot(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw new Error('Could not read ' + file + ': ' + err.message);
  }
}

// Right before the rename: the lock is still ours and the store is byte-identical to what was read. Runs inside
// guard.commit, so the reclaim guard is held from these checks through the rename.
function assertWritable(file, guard, snapshot) {
  if (typeof deps.storeWriteHook === 'function') deps.storeWriteHook(file);
  guard.assertOwned();
  if (storeSnapshot(file) !== snapshot) throw new Error('Store ' + file + ' changed during the update; nothing was saved, try again');
}

function newRecordId(prefix) {
  return prefix + '-' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex');
}

function readStore(file) {
  var raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return [];
    throw new Error('Could not read ' + file + ': ' + err.message);
  }
  var parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error('Refusing to overwrite unreadable store ' + file + ': ' + err.message);
  }
  if (!Array.isArray(parsed)) throw new Error('Refusing to overwrite store ' + file + ': not a JSON array');
  return parsed;
}

/**
 * Atomically write the list (temp file + rename), then confirm the record landed. beforeRename may veto; with a
 * lock guard, beforeRename and the rename run together under its reclaim guard.
 */
function writeStore(file, records, id, beforeRename, guard) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  var tmp = file + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(records, null, 2));
    var finish = function () { if (beforeRename) beforeRename(); fs.renameSync(tmp, file); };
    if (guard && typeof guard.commit === 'function') guard.commit(finish); else finish();
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw new Error('Could not save ' + file + ': ' + err.message);
  }
  var check = readStore(file);
  if (!check.some(function (r) { return r && r.id === id; })) throw new Error('Record ' + id + ' not found in ' + file + ' after write');
}

function appendRecord(fileName, record) {
  var file = path.join(storeDir(), fileName);
  return withStoreLock(file, function (guard) {
    var snapshot = storeSnapshot(file);
    var records = readStore(file);
    records.push(record);
    writeStore(file, records, record.id, function () { assertWritable(file, guard, snapshot); }, guard);
    return file;
  });
}

function updateRecord(fileName, id, patch) {
  var file = path.join(storeDir(), fileName);
  return withStoreLock(file, function (guard) { updateRecordLocked(file, id, patch, guard); });
}

function updateRecordLocked(file, id, patch, guard) {
  var snapshot = storeSnapshot(file);
  var records = readStore(file);
  var found = false;
  records = records.map(function (r) {
    if (!r || r.id !== id) return r;
    found = true;
    return Object.assign({}, r, patch);
  });
  if (!found) throw new Error('Record ' + id + ' not found in ' + file);
  writeStore(file, records, id, function () { assertWritable(file, guard, snapshot); }, guard);
}

function requireString(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(field + ' is required');
  return value;
}

function handleNotesPin(args) {
  var content = requireString(args.content, 'content');
  var note = {
    id: newRecordId('note'),
    content: content,
    tags: Array.isArray(args.tags) ? args.tags.filter(function (t) { return typeof t === 'string'; }) : [],
    pinnedAt: new Date().toISOString(),
  };
  var file = appendRecord('pinned-notes.json', note);
  return { pinned: true, id: note.id, store: file };
}

function handlePlanIntegrate(args) {
  var planText = requireString(args.plan, 'plan');
  var plan = {
    id: newRecordId('plan'),
    title: typeof args.title === 'string' && args.title.trim() ? args.title : 'Untitled Plan',
    plan: planText,
    importedAt: new Date().toISOString(),
  };
  var file = appendRecord('plans.json', plan);
  return { integrated: true, id: plan.id, title: plan.title, store: file };
}

/**
 * Linear availability without a network call: offline mode or a missing token
 * means the integration is not configured for this push.
 */
function linearAvailability() {
  if (isOffline(process.env)) return { available: false, reason: 'Offline mode (CCC_OFFLINE or "offline": true) is on.' };
  var linear;
  try {
    linear = deps.linear();
  } catch (err) {
    return { available: false, reason: 'Linear integration could not load: ' + err.message };
  }
  var authError = linear && typeof linear.validateAuth === 'function' ? linear.validateAuth() : { error: 'Linear integration unavailable.' };
  if (authError) return { available: false, reason: authError.error || 'Linear is not connected.' };
  return { available: true, linear: linear };
}

/**
 * Persist the task locally first (the retrievable record), then push it to
 * Linear when that integration is available. The response reports the
 * integration as not_configured, pushed or failed; it never claims a push
 * that did not happen.
 */
function handleTasksPush(args) {
  var title = requireString(args.title, 'title');
  var task = {
    id: newRecordId('task'),
    title: title,
    description: typeof args.description === 'string' ? args.description : '',
    priority: typeof args.priority === 'string' ? args.priority : null,
    status: 'pending',
    createdAt: new Date().toISOString(),
    linear: null,
  };
  var file = appendRecord('tasks.json', task);
  var base = { queued: true, id: task.id, title: title, store: file };

  var avail = linearAvailability();
  if (!avail.available) {
    base.linear = { status: 'not_configured', note: avail.reason + ' Task saved locally only.' };
    return base;
  }
  return Promise.resolve()
    .then(function () { return avail.linear.quickCreateIssue(title, task.description); })
    .then(function (issue) {
      var linearInfo = { status: 'pushed', identifier: issue && issue.identifier, url: issue && issue.url, issueId: issue && issue.id };
      updateRecord('tasks.json', task.id, { linear: linearInfo });
      base.linear = linearInfo;
      return base;
    }, function (err) {
      var linearInfo = { status: 'failed', error: (err && err.message) || String(err) };
      updateRecord('tasks.json', task.id, { linear: linearInfo });
      base.linear = linearInfo;
      return base;
    });
}

// Test seam: integrations are resolved lazily so tests can substitute them.
var deps = {
  linear: function () { return require('../integrations/linear'); },
  // Called inside the store lock right before the ownership and compare-and-swap checks; null in production.
  storeWriteHook: null,
  // Process identity lookup for lock holders (lib/process-identity.js); null in production.
  processIdentity: null,
};

// ─── Tool dispatch map ─────────────────────────────────────────

var HANDLERS = {
  commander_list_skills: handleListSkills,
  commander_get_skill: handleGetSkill,
  commander_search: handleSearch,
  commander_suggest_for: handleSuggestFor,
  commander_invoke_skill: handleInvokeSkill,
  commander_list_agents: handleListAgents,
  commander_get_agent: handleGetAgent,
  commander_invoke_agent: handleInvokeAgent,
  commander_status: handleStatus,
  commander_update: handleUpdate,
  commander_init: handleInit,
  commander_notes_pin: handleNotesPin,
  commander_tasks_push: handleTasksPush,
  commander_plan_integrate: handlePlanIntegrate,
};

// ─── Request Router ────────────────────────────────────────────

/**
 * Route one JSON-RPC request and write its reply. Returns a Promise that
 * settles after the reply is written when a tool handler is async, so the
 * transport can wait for in-flight work before exiting.
 */
function handleRequest(req) {
  var id = req.id;
  var method = req.method;
  var params = req.params || {};

  // A message without an id is a notification (notifications/initialized,
  // notifications/cancelled, ...): JSON-RPC forbids a reply of any kind.
  if (id === undefined || id === null) return;

  if (method === 'initialize') {
    reply(id, {
      protocolVersion: '2024-11-05',
      capabilities: CAPABILITIES,
      serverInfo: SERVER_INFO,
    });
    return;
  }

  if (method === 'tools/list') {
    reply(id, { tools: TOOLS });
    return;
  }

  if (method === 'tools/call') {
    var toolName = params.name;
    var toolArgs = params.arguments || {};
    var handler = HANDLERS[toolName];
    if (!handler) {
      replyError(id, -32601, 'Tool not found: ' + toolName);
      return;
    }
    try {
      var result = handler(toolArgs);
      // A handful of handlers (e.g. commander_update) are async and return a
      // Promise — every other handler stays synchronous and unaffected.
      if (result && typeof result.then === 'function') {
        return result
          .then(function(resolved) { reply(id, translator.translateResult(toolName, resolved)); })
          .catch(function(err) { reply(id, translator.translateError(err)); });
      }
      reply(id, translator.translateResult(toolName, result));
    } catch (err) {
      reply(id, translator.translateError(err));
    }
    return;
  }

  if (method === 'ping') {
    reply(id, {});
    return;
  }

  // Unknown method — return method not found
  replyError(id, -32601, 'Method not found: ' + method);
}

// ─── Stdio transport ───────────────────────────────────────────

function main() {
  var pending = new Set();
  var rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', function(line) {
    line = line.trim();
    if (!line) return;
    try {
      var req = JSON.parse(line);
      var p = handleRequest(req);
      if (p && typeof p.then === 'function') {
        pending.add(p);
        p.then(function() { pending.delete(p); }, function() { pending.delete(p); });
      }
    } catch (_err) {
      // Parse error
      var errMsg = JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      process.stdout.write(errMsg + '\n');
    }
  });

  // Let in-flight async tool calls (update check, Linear push) reply first.
  rl.on('close', function() {
    Promise.allSettled(Array.from(pending)).then(function() { process.exit(0); });
  });

  // Signal readiness to stderr (not stdout — stdout is JSON-RPC only)
  process.stderr.write('[commander-mcp] CC Commander MCP Server v' + pkg.version + ' ready (local mode)\n');
}

if (require.main === module) main();

module.exports = {
  HANDLERS: HANDLERS,
  handleRequest: handleRequest,
  deps: deps,
  _store: { withStoreLock: withStoreLock },
  reclaimStaleLock: reclaimStaleLock,
};
