"use strict";

var fs = require("fs");
var path = require("path");
var os = require("os");

var crypto = require("crypto");

var QUEUE_DIR = path.join(os.homedir(), ".claude", "commander", "queue");
// Kept beside the queue directory, not in it: write access to the queue files does not give this key.
var KEY_FILE = path.join(os.homedir(), ".claude", "commander", "queue-signing.key");
var SIGNATURE_VERSION = 1;

function ensureDir() {
  fs.mkdirSync(QUEUE_DIR, { recursive: true, mode: 0o700 });
}

// ─── Enqueue record ────────────────────────────────────────────
// A queue item is a JSON file the daemon reads back later, so on its own it cannot say where the task was
// queued: whoever can write the file can point it at another directory or widen its permission mode.
// addTask therefore signs the task id, its text, the directory (path and filesystem identity) and the mode
// with a key only this user can read, and the daemon runs an item only when that signature still holds and
// the directory is still the same one. The key protects against writers of the queue files who cannot read
// this user's private files; a process running as this user can read the key and is outside what it covers.

/** Refuse a key file that someone else could have written or can read. No-op where modes do not apply. */
function assertPrivateKeyFile(stat) {
  if (!stat.isFile()) throw new Error("Queue signing key " + KEY_FILE + " is not a regular file. Move it aside and queue the task again.");
  if (process.platform === "win32" || typeof process.getuid !== "function") return;
  if (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0) {
    throw new Error("Queue signing key " + KEY_FILE + " must be owned by you and readable by nobody else (mode 600); it is mode "
      + (stat.mode & 0o777).toString(8) + ", owner " + stat.uid + ". Move it aside and queue the task again.");
  }
}

/** The signing key. `create` makes one when none exists (the queuer); the daemon only ever reads it. */
function signingKey(create) {
  var stat = null;
  try { stat = fs.lstatSync(KEY_FILE); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (!stat) {
    if (!create) throw new Error("The queue signing key " + KEY_FILE + " is missing. Queue the task again from its project directory.");
    fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true });
    try {
      fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString("hex") + "\n", { mode: 0o600, flag: "wx" });
    } catch (e) {
      if (e.code !== "EEXIST") throw e; // another queuer made it first: read theirs
    }
    stat = fs.lstatSync(KEY_FILE);
  }
  assertPrivateKeyFile(stat);
  var key = fs.readFileSync(KEY_FILE, "utf8").trim();
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("Queue signing key " + KEY_FILE + " is not a key this version wrote. Move it aside and queue the task again.");
  return Buffer.from(key, "hex");
}

/** The filesystem identity of a directory ({ dev, ino } as strings), following no symlink at its end. */
function directoryIdentity(dir) {
  var stat = fs.lstatSync(dir, { bigint: true });
  if (!stat.isDirectory()) throw new Error(dir + " is not a directory");
  return { dev: String(stat.dev), ino: String(stat.ino) };
}

function signature(key, item) {
  var cwdId = item.cwdId || {};
  var bound = JSON.stringify([SIGNATURE_VERSION, item.id, item.task, item.cwd, cwdId.dev, cwdId.ino, item.permissionMode]);
  return crypto.createHmac("sha256", key).update(bound).digest("hex");
}

// Permission modes a queued task may run with. A queued task runs later with nobody watching, so it
// never gets more than the dispatcher's own default ("auto"); bypassPermissions is not accepted.
var PERMISSION_MODES = ["plan", "default", "dontAsk", "acceptEdits", "auto"];

/**
 * The permission mode recorded when the queuer names none. A person at a terminal gets "auto", the
 * same as `ccc --dispatch` from that directory. Inside a Claude Code session (CLAUDECODE is set) the
 * session's own mode cannot be read and may be narrower than auto, so the task gets "default", where a
 * headless run is refused anything that would need approval; the session passes a mode to allow more.
 */
function defaultPermissionMode(env) {
  return (env || process.env).CLAUDECODE ? "default" : "auto";
}

/**
 * Queue a task. `origin.cwd` is the directory it was queued from (default: this process's cwd) and
 * `origin.permissionMode` the mode it may run with; the daemon runs the task there, with that mode.
 * The record is signed (see "Enqueue record" above).
 */
function addTask(task, priority, origin) {
  origin = origin || {};
  var permissionMode = origin.permissionMode == null ? defaultPermissionMode(origin.env) : origin.permissionMode;
  if (PERMISSION_MODES.indexOf(permissionMode) === -1) {
    throw new Error("Unknown permission mode for a queued task: " + String(permissionMode) + ". Use one of: " + PERMISSION_MODES.join(", "));
  }
  if (typeof task !== "string" || !task.trim()) throw new Error("A queued task needs a description.");
  // The real path, so a symlink swapped in at this name later is a different directory, not this one.
  var cwd = fs.realpathSync(path.resolve(origin.cwd || process.cwd()));
  var cwdId = directoryIdentity(cwd);
  var key = signingKey(true);
  ensureDir();
  priority = priority || 3;
  var id = "task-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  var item = {
    id: id,
    task: task,
    priority: priority,
    cwd: cwd,
    cwdId: cwdId,
    permissionMode: permissionMode,
    sig: null,
    status: "pending",
    created: new Date().toISOString(),
    started: null,
    completed: null,
    result: null,
    cost: 0,
    error: null,
  };
  item.sig = signature(key, item);
  fs.writeFileSync(path.join(QUEUE_DIR, id + ".json"), JSON.stringify(item, null, 2), { mode: 0o600 });
  return item;
}

/**
 * Where and how a queued item runs: { cwd, permissionMode }, exactly as addTask recorded them. Throws,
 * and the daemon then fails the item, when that cannot be established:
 *   - no directory or mode recorded (queued before CC-2258);
 *   - the signature does not match the item's id, task, directory and mode, so one of them was changed
 *     after queuing, to another existing directory or another allowed mode included;
 *   - the signing key is missing or is not a private file of this user;
 *   - the directory at that path is no longer the one the task was queued from (replaced, or now a link).
 * Running in the daemon's own directory, or with a mode nobody chose, is the fault this replaces.
 */
function runContext(item) {
  var label = "Task " + (item && item.id);
  var again = " Queue it again from its project directory.";
  if (!item || typeof item.cwd !== "string" || !path.isAbsolute(item.cwd)) {
    throw new Error(label + " has no recorded working directory (it was queued by an older CC Commander)." + again);
  }
  if (PERMISSION_MODES.indexOf(item.permissionMode) === -1) {
    throw new Error(label + " has no usable permission mode recorded (" + String(item.permissionMode) + ")." + again);
  }
  if (typeof item.sig !== "string" || !/^[0-9a-f]{64}$/.test(item.sig)) {
    throw new Error(label + " is not signed (it was queued by an older CC Commander), so its directory and permission mode cannot be trusted." + again);
  }
  var key;
  try { key = signingKey(false); } catch (e) {
    throw new Error(label + " cannot be verified, so it was not run. " + e.message);
  }
  var expected = Buffer.from(signature(key, item), "hex");
  if (!crypto.timingSafeEqual(expected, Buffer.from(item.sig, "hex"))) {
    throw new Error(label + " was changed after it was queued: its task, directory or permission mode no longer matches its signature. It was not run." + again);
  }
  var now;
  try {
    if (fs.realpathSync(item.cwd) !== item.cwd) throw new Error("it is now a link to another place");
    now = directoryIdentity(item.cwd);
  } catch (e) {
    throw new Error(label + ": its directory " + item.cwd + " is not usable (" + (e.code === "ENOENT" ? "it no longer exists" : e.message) + "). It was not run." + again);
  }
  if (now.dev !== item.cwdId.dev || now.ino !== item.cwdId.ino) {
    throw new Error(label + ": " + item.cwd + " is not the directory the task was queued from (it was replaced). It was not run." + again);
  }
  return { cwd: item.cwd, permissionMode: item.permissionMode };
}

function getNext() {
  ensureDir();
  var files = fs.readdirSync(QUEUE_DIR).filter(function (f) { return f.endsWith(".json"); });
  var pending = [];
  files.forEach(function (f) {
    try {
      var item = JSON.parse(fs.readFileSync(path.join(QUEUE_DIR, f), "utf8"));
      if (item.status === "pending") pending.push(item);
    } catch (_) {}
  });
  if (pending.length === 0) return null;
  pending.sort(function (a, b) { return a.priority - b.priority || new Date(a.created) - new Date(b.created); });
  return pending[0];
}

function updateStatus(id, status, extra) {
  var fp = path.join(QUEUE_DIR, id + ".json");
  if (!fs.existsSync(fp)) return null;
  var item = JSON.parse(fs.readFileSync(fp, "utf8"));
  item.status = status;
  if (status === "running") item.started = new Date().toISOString();
  if (status === "done" || status === "failed") item.completed = new Date().toISOString();
  if (extra) {
    if (extra.result) item.result = extra.result;
    if (extra.cost) item.cost = extra.cost;
    if (extra.error) item.error = extra.error;
  }
  fs.writeFileSync(fp, JSON.stringify(item, null, 2));
  return item;
}

function listTasks(statusFilter) {
  ensureDir();
  var files = fs.readdirSync(QUEUE_DIR).filter(function (f) { return f.endsWith(".json"); });
  var tasks = [];
  files.forEach(function (f) {
    try {
      var item = JSON.parse(fs.readFileSync(path.join(QUEUE_DIR, f), "utf8"));
      if (!statusFilter || item.status === statusFilter) tasks.push(item);
    } catch (_) {}
  });
  tasks.sort(function (a, b) { return a.priority - b.priority; });
  return tasks;
}

function clearDone() {
  ensureDir();
  var files = fs.readdirSync(QUEUE_DIR).filter(function (f) { return f.endsWith(".json"); });
  var cleared = 0;
  files.forEach(function (f) {
    try {
      var item = JSON.parse(fs.readFileSync(path.join(QUEUE_DIR, f), "utf8"));
      if (item.status === "done" || item.status === "failed") {
        fs.unlinkSync(path.join(QUEUE_DIR, f));
        cleared++;
      }
    } catch (_) {}
  });
  return cleared;
}

module.exports = { addTask: addTask, runContext: runContext, defaultPermissionMode: defaultPermissionMode, PERMISSION_MODES: PERMISSION_MODES, KEY_FILE: KEY_FILE, getNext: getNext, updateStatus: updateStatus, listTasks: listTasks, clearDone: clearDone, QUEUE_DIR: QUEUE_DIR };
