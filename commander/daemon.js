"use strict";

var fs = require("fs");
var path = require("path");
var os = require("os");
var childProcess = require("child_process");
var queue = require("./queue");
var dream = require("./dream");
var dispatcher = require("./dispatcher");
var knowledge = require("./knowledge");

var LOG_FILE = path.join(os.homedir(), ".claude", "commander", "daemon-log.txt");
var PID_FILE = path.join(os.homedir(), ".claude", "commander", "daemon.pid");

// At most one claimed job is in flight per daemon process.
var inFlight = null;
// A finished job whose terminal status could not be written to the queue. No new job is claimed until it is
// recorded, and the job itself is never rerun (audit #12).
var unrecorded = null;
// Queue files skipped as invalid, logged once each.
var skippedEntries = {};

function log(msg) {
  var line = new Date().toISOString() + " " + msg + "\n";
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFileSync(LOG_FILE, line);
    // Rotate at 1MB
    try { if (fs.statSync(LOG_FILE).size > 1024 * 1024) { fs.renameSync(LOG_FILE, LOG_FILE + ".old"); } } catch (_) {}
  } catch (_) {}
  if (!process.env.CCC_DAEMON_QUIET) process.stdout.write("  [daemon] " + msg + "\n");
}

/** The queue entry a job was read from: the file name getNext() saw, not the id written inside the file. */
function entryOf(job) {
  return job && typeof job.entry === "string" ? job.entry : job && job.id;
}

/**
 * Write a terminal status to queue entry `entry`, retrying briefly. Returns "recorded" once the queue
 * file holds it, "missing" when the entry no longer exists, or "error" when the write kept failing.
 */
function recordTerminal(entry, status, extra) {
  for (var attempt = 1; attempt <= 3; attempt++) {
    try {
      if (queue.updateStatus(entry, status, extra)) return "recorded";
      log("Queue: could not record " + entry + " as " + status + " — the queue entry is gone");
      return "missing";
    } catch (e) {
      // An entry that is not a regular file never will be: retrying it would stall the queue.
      if (e && e.code === "ENOTQUEUEENTRY") {
        log("Queue: could not record " + entry + " as " + status + " — " + e.message);
        return "missing";
      }
      log("Queue: could not record " + entry + " as " + status + " (attempt " + attempt + ") — " + e.message);
    }
  }
  return "error";
}

/** Retry a terminal status that an earlier tick could not write. True when nothing is left pending. */
function reconcileUnrecorded() {
  if (!unrecorded) return true;
  var outcome = recordTerminal(unrecorded.id, unrecorded.status, unrecorded.extra);
  if (outcome === "error") return false;
  // An entry that is gone has nowhere to hold the status. Its task is in the consumed ledger (or was never
  // run), so dropping it cannot lead to a rerun.
  log("Queue: " + unrecorded.id + (outcome === "recorded" ? " recorded as " + unrecorded.status + " (reconciled)" : " is no longer in the queue; its " + unrecorded.status + " status is not recorded"));
  unrecorded = null;
  return true;
}

/**
 * Claim `job`, run it, and record its outcome exactly once.
 * Resolves (never rejects) with the terminal status: "done" or "failed", or "unrecorded" when the job finished
 * but its status could not be persisted. An unrecorded job is reconciled by a later tick, never rerun.
 */
function runJob(job) {
  var settled = false;
  var entry = entryOf(job);
  function settle(status, extra) {
    if (settled) return status;
    settled = true;
    if (recordTerminal(entry, status, extra) === "recorded") return status;
    unrecorded = { id: entry, status: status, extra: extra };
    return "unrecorded";
  }

  return Promise.resolve()
    .then(function () {
      // The task runs where it was queued, with the permission mode recorded then, never in the daemon's
      // own directory with a mode of the daemon's choosing (CC-2258). runContext() checks the item's
      // signature and that the directory is still the same one; tick() ran the same check before claiming
      // the job, and this one covers callers that skip tick(). The check runs again immediately before
      // every launch, retries included: a directory replaced during a retry wait is refused, not used
      // (Codex #341 F1).
      var where = queue.runContext(job);
      return dispatcher.dispatchAsync(job.task, {
        model: "opus",
        maxTurns: 30,
        maxBudgetUsd: 5,
        bare: true,
        stream: false,
        cwd: where.cwd,
        permissionMode: where.permissionMode,
      }, {
        dispatch: function (task, options) {
          queue.runContext(job);
          return dispatcher.dispatch(task, options);
        },
      });
    })
    .then(function (result) {
      var res = result || {};
      var cost = Number(res.cost_usd) || 0;
      var text = typeof res.result === "string" ? res.result : "";
      var recorded = settle("done", { result: text.slice(0, 500), cost: cost });
      try { knowledge.extractAndStore({ id: job.id, task: job.task, cost: cost }, text); } catch (_) {}
      if (recorded !== "done") {
        log("Queue: " + job.id + " finished but its status is not recorded yet; it will not be rerun");
        return recorded;
      }
      log("Queue: " + job.id + " completed ($" + cost.toFixed(2) + ")");
      return "done";
    })
    .catch(function (err) {
      var message = (err && err.message) || String(err);
      var recorded = settle("failed", { error: message });
      log("Queue: " + job.id + " failed — " + message + (recorded === "failed" ? "" : " (status not recorded yet)"));
      return recorded;
    });
}

/**
 * One daemon tick. Housekeeping runs first; a queued job is claimed only if
 * the tick is still within budget and no other job is in flight, and the
 * claimed job always reaches "done" or "failed".
 *
 * Returns a Promise of { actions, job, status } where status is the claimed
 * job's terminal status (or null when nothing was claimed).
 */
function tick(config) {
  config = config || {};
  var budget = typeof config.budget === "number" ? config.budget : 15000;
  var start = Date.now();
  var actions = [];

  // 1. Check git status
  try {
    var gitStatus = childProcess.execSync("git status --porcelain 2>/dev/null", { encoding: "utf8", timeout: 5000 }).trim();
    if (gitStatus) {
      var lines = gitStatus.split("\n").length;
      if (lines > 10) {
        log("Git: " + lines + " uncommitted changes — consider committing");
        actions.push({ type: "git-warning", files: lines });
      }
    }
  } catch (_) {}

  // 2. Budget and capacity are checked before a job is claimed, so a skipped
  //    tick leaves the job pending for the next one.
  var elapsed = Date.now() - start;
  if (elapsed > budget) {
    log("Tick exceeded budget (" + elapsed + "ms > " + budget + "ms) — skipping dispatch");
    return Promise.resolve({ actions: actions, job: null, status: null, skipped: "budget" });
  }
  if (inFlight) {
    log("Queue: " + inFlight.id + " still running — not claiming another job");
    return Promise.resolve({ actions: actions, job: null, status: null, skipped: "busy" });
  }
  if (!reconcileUnrecorded()) {
    return Promise.resolve({ actions: actions, job: null, status: null, skipped: "unrecorded" });
  }

  // 3. Claim and run the next queued task
  var next = queue.getNext(function (name, why) {
    if (skippedEntries[name]) return;
    skippedEntries[name] = true;
    log("Queue: skipping " + name + " — " + why + "; it is not run and its status is not written");
  });
  if (!next) {
    if (actions.length === 0) log("Tick: nothing to do");
    return Promise.resolve({ actions: actions, job: null, status: null });
  }

  // Verified before the job is claimed: an item whose task, directory or permission mode cannot be shown
  // to be what was queued, that sits under another task's file name, or that has already been run, is
  // failed here and never marked running. Every write goes to the entry that was read (Codex #341 F2).
  var entry = entryOf(next);
  var where;
  try {
    where = queue.runContext(next);
    if (next.id !== entry) {
      throw new Error("Queue entry " + entry + " holds task " + String(next.id) + ", a task queued under another name. It was not run.");
    }
    queue.claim(next);
  } catch (e) {
    var refused = { error: e.message };
    log("Queue: " + entry + " refused — " + e.message);
    var outcome = recordTerminal(entry, "failed", refused);
    if (outcome === "recorded") return Promise.resolve({ actions: actions, job: next, status: "failed" });
    // Nothing ran. A write that kept failing is retried by a later tick; a vanished entry is left alone.
    if (outcome === "error") unrecorded = { id: entry, status: "failed", extra: refused };
    return Promise.resolve({ actions: actions, job: next, status: "unrecorded" });
  }

  log("Queue: processing " + next.id + " — " + String(next.task).slice(0, 60) + " (in " + where.cwd + ", permission mode " + where.permissionMode + ")");
  // The job starts only once the queue holds "running" for it. An entry that vanished or cannot be written
  // is not launched: the task is claimed, so it will not run later either (Codex #341 round 3, F4).
  var marked = null;
  try { marked = queue.updateStatus(entry, "running"); } catch (e) {
    log("Queue: " + entry + " not started — its running status could not be written: " + e.message);
    return Promise.resolve({ actions: actions, job: next, status: "unrecorded" });
  }
  if (!marked) {
    log("Queue: " + entry + " not started — the queue entry is gone");
    return Promise.resolve({ actions: actions, job: next, status: "unrecorded" });
  }
  actions.push({ type: "queue", task: next });
  inFlight = next;
  return runJob(next).then(function (status) {
    inFlight = null;
    return { actions: actions, job: next, status: status };
  });
}

function runDream() {
  log("Dream: starting consolidation...");
  var result = dream.consolidate();
  log("Dream: " + result.stats.total + " lessons, " + result.stats.successRate + "% success, $" + result.stats.totalCost + " total cost, " + result.archived + " archived");
  if (result.suggestions.length > 0) {
    result.suggestions.forEach(function (s) {
      log("Dream suggestion: " + s.suggestion);
    });
  }
  return result;
}

// ─── Process identity ──────────────────────────────────────────
// The PID file records the daemon's pid with its start time and command line.
// stop() and isRunning() only trust a pid whose live identity matches, so a
// recycled pid that now belongs to another process is never signalled.

// { startTime, command } for a live pid, or null (commander/lib/process-identity.js, shared with the MCP store locks).
var processIdentity = require('./lib/process-identity').processIdentity;


// ─── Start lock ────────────────────────────────────────────────
// <pidfile>.lock is a file naming its owner ({ pid, startTime, nonce }). It is created whole, by linking a
// finished temp file to the lock name (which fails if a lock exists), so nobody ever reads a half-written
// lock. A lock whose owner is gone (a starter killed mid-start) is reclaimed: it is renamed aside, and only
// if what was renamed is still that dead owner's lock is it dropped; a lock another starter took in the
// meantime is put back (Codex #341 round 4, F3).

function readText(file) {
  try { return fs.readFileSync(file, "utf8"); } catch (_) { return null; }
}

/**
 * True only when `pid` is confirmed gone: kill(pid, 0) fails with ESRCH. A live pid, one we may not signal
 * (EPERM) and any other answer count as not gone. `isAlive` is a test seam (true when alive).
 */
function pidGone(pid, isAlive) {
  if (isAlive) return !isAlive(pid);
  try { process.kill(pid, 0); return false; } catch (e) { return !!(e && e.code === "ESRCH"); }
}

/**
 * True unless the lock text names a process that is provably gone: its pid no longer exists, or the
 * process now at that pid has a start time that positively differs. When the identity cannot be read (a
 * `ps` error or timeout) and the pid may be alive, the owner keeps the lock (Codex #341 round 5).
 */
function lockOwnerAlive(text, identityOf, isAlive) {
  var owner;
  try { owner = JSON.parse(text); } catch (_) { return true; }
  if (!owner || !Number.isInteger(owner.pid)) return true;
  var live = identityOf(owner.pid);
  if (!live) return !pidGone(owner.pid, isAlive);
  return !owner.startTime || live.startTime === owner.startTime;
}

function lockBusy(lock) {
  return new Error("Another daemon is starting (" + lock + " is held by a live process). If none is, remove that file and start again.");
}

function acquireStartLock(lock, options) {
  var identityOf = (options && options.identity) || processIdentity;
  var isAlive = options && options.isAlive;
  var self = processIdentity(process.pid) || {};
  var mine = JSON.stringify({ pid: process.pid, startTime: self.startTime || null, nonce: require("crypto").randomBytes(8).toString("hex") });
  var tmp = lock + "." + process.pid + "." + require("crypto").randomBytes(4).toString("hex") + ".tmp";
  fs.writeFileSync(tmp, mine, { flag: "wx", mode: 0o600 });
  try {
    for (var attempt = 0; attempt < 3; attempt++) {
      try { fs.linkSync(tmp, lock); return mine; } catch (e) { if (e.code !== "EEXIST") throw e; }
      var held = readText(lock);
      if (held === null) {
        if (fs.existsSync(lock)) throw lockBusy(lock); // not a readable file (an old lock directory, say)
        continue; // released meanwhile
      }
      if (lockOwnerAlive(held, identityOf, isAlive)) throw lockBusy(lock);
      var aside = lock + ".stale-" + process.pid + "-" + require("crypto").randomBytes(4).toString("hex");
      try { fs.renameSync(lock, aside); } catch (e) { if (e.code === "ENOENT") continue; throw e; }
      if (readText(aside) !== held) {
        // Another starter's fresh lock was taken: give it back and step aside.
        try { fs.linkSync(aside, lock); } catch (_) {}
        try { fs.unlinkSync(aside); } catch (_) {}
        throw lockBusy(lock);
      }
      fs.unlinkSync(aside);
    }
    throw lockBusy(lock);
  } finally {
    try { fs.unlinkSync(tmp); } catch (_) {}
  }
}

function releaseStartLock(lock, mine) {
  if (readText(lock) === mine) { try { fs.unlinkSync(lock); } catch (_) {} }
}

/**
 * Create the PID file for this process, exclusively (O_EXCL), so the check that no daemon is running and
 * the claim of the PID file are one step (Codex #341 round 3, F2). An existing file is replaced only when
 * startBlocker() finds it stale; the replacement runs under a start lock, so two starters cannot both
 * clear the same stale file and both start. Throws (with `blocker` when a daemon holds it) otherwise.
 * `options` are startBlocker's test seams.
 */
function writePidFile(pidFile, options) {
  pidFile = pidFile || PID_FILE;
  var identity = processIdentity(process.pid) || {};
  var record = { pid: process.pid, startTime: identity.startTime || null, command: identity.command || null };
  var data = JSON.stringify(record);
  fs.mkdirSync(path.dirname(pidFile), { recursive: true });
  var lock = pidFile + ".lock";
  var held = acquireStartLock(lock, options);
  try {
    try {
      fs.writeFileSync(pidFile, data, { flag: "wx", mode: 0o600 });
      return record;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    var judged = readText(pidFile);
    var blocker = startBlocker(Object.assign({}, options, { pidFile: pidFile }));
    if (blocker) {
      var err = new Error(blockerMessage(blocker, pidFile).join(" ") + " " + pidFile + " was left as it is.");
      err.blocker = blocker;
      throw err;
    }
    // Replace only the file judged stale. If the start lock was lost (a third starter reclaimed it while a
    // second gave it back), another starter may have written its own record since: move the file aside,
    // and if it is not the one judged stale, put it back and step aside instead of deleting it.
    var aside = pidFile + ".stale-" + process.pid + "-" + require("crypto").randomBytes(4).toString("hex");
    var moved = true;
    try { fs.renameSync(pidFile, aside); } catch (e) { if (e.code !== "ENOENT") throw e; moved = false; }
    if (moved && readText(aside) !== judged) {
      var restored = false;
      try { fs.linkSync(aside, pidFile); restored = true; } catch (_) {}
      if (restored) { try { fs.unlinkSync(aside); } catch (_) {} }
      throw new Error("Another daemon started meanwhile; " + pidFile + " was left as it is.");
    }
    if (moved) fs.unlinkSync(aside);
    try {
      fs.writeFileSync(pidFile, data, { flag: "wx", mode: 0o600 });
    } catch (e) {
      if (e.code === "EEXIST") throw new Error("Another daemon started meanwhile; " + pidFile + " was left as it is.");
      throw e;
    }
    return record;
  } finally {
    releaseStartLock(lock, held);
  }
}

function readPidFile(pidFile) {
  try {
    var raw = fs.readFileSync(pidFile || PID_FILE, "utf8").trim();
    if (/^\d+$/.test(raw)) return { pid: parseInt(raw, 10), startTime: null, command: null, legacy: true };
    var rec = JSON.parse(raw);
    if (!rec || !Number.isInteger(rec.pid)) return null;
    return { pid: rec.pid, startTime: rec.startTime || null, command: rec.command || null, legacy: false };
  } catch (_) {
    return null;
  }
}

/**
 * Verify the recorded daemon. Returns { ok, pid, reason }.
 * ok is true only when the pid is alive and its current start time and
 * command line both equal the recorded ones.
 */
function verifyDaemon(options) {
  var opts = options || {};
  var rec = readPidFile(opts.pidFile);
  if (!rec) return { ok: false, pid: null, reason: "no-pid-file" };
  if (rec.legacy || !rec.startTime || !rec.command) return { ok: false, pid: rec.pid, reason: "unverifiable-pid-file" };
  var identityOf = opts.identity || processIdentity;
  var live = identityOf(rec.pid);
  if (!live) return { ok: false, pid: rec.pid, reason: "not-running" };
  if (live.startTime !== rec.startTime || live.command !== rec.command) {
    return { ok: false, pid: rec.pid, reason: "identity-mismatch" };
  }
  return { ok: true, pid: rec.pid, reason: "verified" };
}

function start(config) {
  try {
    writePidFile();
  } catch (e) {
    process.stderr.write("  [daemon] Not started: " + e.message + "\n");
    process.exit(1);
  }

  log("=== CCC Daemon started (PID " + process.pid + ") ===");
  log("Tick interval: " + (config.interval / 1000) + "s | Budget: " + (config.budget / 1000) + "s | Dream: " + (config.dreamInterval / 60000) + "min");

  function safeTick() {
    try {
      tick(config).catch(function (e) { log("Tick error: " + e.message); });
    } catch (e) {
      log("Tick error: " + e.message);
    }
  }

  // Tick loop
  var tickTimer = setInterval(safeTick, config.interval);

  // Dream loop
  var dreamTimer = setInterval(function () { try { runDream(); } catch (e) { log("Dream error: " + e.message); } }, config.dreamInterval);

  // Graceful shutdown
  function shutdown() {
    log("=== CCC Daemon shutting down ===");
    clearInterval(tickTimer);
    clearInterval(dreamTimer);
    try {
      var rec = readPidFile();
      if (rec && rec.pid === process.pid) fs.unlinkSync(PID_FILE);
    } catch (_) {}
    process.exit(0);
  }

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  // Initial tick
  safeTick();

  // Keep process alive
  process.stdin.resume();
}

/**
 * Why a new daemon must not start, or null when it may. A verified daemon blocks; so does a live process
 * recorded by a legacy (bare pid) or otherwise unverifiable PID file, since it may be an older daemon still
 * consuming the queue (audit #36). Returns { pid, reason }.
 */
function startBlocker(options) {
  var opts = options || {};
  var v = verifyDaemon(opts);
  if (v.ok) return { pid: v.pid, reason: "running" };
  if (v.reason === "unverifiable-pid-file") {
    var alive = opts.isAlive || function (pid) {
      try { process.kill(pid, 0); return true; } catch (e) { return e && e.code === "EPERM"; }
    };
    if (v.pid !== process.pid && alive(v.pid)) return { pid: v.pid, reason: "unverifiable-live" };
  }
  // No identity could be read for the recorded pid. That proves it stale only when the pid is gone; a pid
  // that may still be alive (a `ps` error or timeout) keeps its PID file (Codex #341 round 5).
  if (v.reason === "not-running" && v.pid !== process.pid && !pidGone(v.pid, opts.isAlive)) {
    return { pid: v.pid, reason: "identity-unavailable" };
  }
  return null;
}

/**
 * Human-readable lines explaining a startBlocker() result, one entry per printed line.
 * Each reason gets its own advice so `identity-unavailable` is not described as an older daemon.
 */
function blockerMessage(blocker, pidFile) {
  pidFile = pidFile || PID_FILE;
  if (!blocker) return [];
  if (blocker.reason === "running") {
    return ["Daemon already running (PID " + blocker.pid + "). Use --daemon-stop first."];
  }
  if (blocker.reason === "identity-unavailable") {
    return [
      "PID " + blocker.pid + " is recorded in " + pidFile + " and may still be running, but its start time and command could not be read (the `ps` check failed or timed out).",
      "A second daemon is not started. Retry in a moment; if the PID belongs to no daemon, delete the PID file.",
    ];
  }
  return [
    "A process with PID " + blocker.pid + " is recorded in " + pidFile + " by an older CC Commander, and it is still alive.",
    "It may be a daemon still consuming the queue, so a second one is not started. Stop it (kill " + blocker.pid + ") or, if it is not a daemon, delete the PID file.",
  ];
}

/** The verified daemon pid, or false. */
function isRunning(options) {
  var v = verifyDaemon(options);
  return v.ok ? v.pid : false;
}

/**
 * SIGTERM the recorded daemon only after verifying its identity. A stale or
 * mismatched PID file is left alone (and reported on stderr) rather than
 * signalling whatever process now holds that pid.
 */
function stop(options) {
  var opts = options || {};
  var v = verifyDaemon(opts);
  if (!v.ok) {
    if (v.reason === "identity-mismatch" || v.reason === "unverifiable-pid-file") {
      process.stderr.write("  [daemon] Not signalling PID " + v.pid + ": " + v.reason + ". Remove " + (opts.pidFile || PID_FILE) + " if the daemon is gone.\n");
    }
    return false;
  }
  var kill = opts.kill || process.kill.bind(process);
  try { kill(v.pid, "SIGTERM"); return true; } catch (_) { return false; }
}

function _resetForTests() { inFlight = null; unrecorded = null; skippedEntries = {}; }

module.exports = {
  start: start,
  isRunning: isRunning,
  startBlocker: startBlocker,
  blockerMessage: blockerMessage,
  stop: stop,
  tick: tick,
  runJob: runJob,
  runDream: runDream,
  log: log,
  processIdentity: processIdentity,
  writePidFile: writePidFile,
  readPidFile: readPidFile,
  verifyDaemon: verifyDaemon,
  PID_FILE: PID_FILE,
  _resetForTests: _resetForTests,
};
