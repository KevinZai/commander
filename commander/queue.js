"use strict";

var fs = require("fs");
var path = require("path");
var os = require("os");

var QUEUE_DIR = path.join(os.homedir(), ".claude", "commander", "queue");

function ensureDir() {
  fs.mkdirSync(QUEUE_DIR, { recursive: true });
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
 */
function addTask(task, priority, origin) {
  origin = origin || {};
  var permissionMode = origin.permissionMode == null ? defaultPermissionMode(origin.env) : origin.permissionMode;
  if (PERMISSION_MODES.indexOf(permissionMode) === -1) {
    throw new Error("Unknown permission mode for a queued task: " + String(permissionMode) + ". Use one of: " + PERMISSION_MODES.join(", "));
  }
  ensureDir();
  priority = priority || 3;
  var id = "task-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  var item = {
    id: id,
    task: task,
    priority: priority,
    cwd: path.resolve(origin.cwd || process.cwd()),
    permissionMode: permissionMode,
    status: "pending",
    created: new Date().toISOString(),
    started: null,
    completed: null,
    result: null,
    cost: 0,
    error: null,
  };
  fs.writeFileSync(path.join(QUEUE_DIR, id + ".json"), JSON.stringify(item, null, 2));
  return item;
}

/**
 * Where and how a queued item runs: { cwd, permissionMode } as recorded by addTask. Throws for an
 * item that records neither (queued before CC-2258, or edited by hand): running it in the daemon's
 * own directory, or with a mode nobody chose, is the fault this replaces.
 */
function runContext(item) {
  var label = "Task " + (item && item.id);
  if (!item || typeof item.cwd !== "string" || !path.isAbsolute(item.cwd)) {
    throw new Error(label + " has no recorded working directory (it was queued by an older CC Commander). Queue it again from its project directory.");
  }
  if (PERMISSION_MODES.indexOf(item.permissionMode) === -1) {
    throw new Error(label + " has no usable permission mode recorded (" + String(item.permissionMode) + "). Queue it again from its project directory.");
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

module.exports = { addTask: addTask, runContext: runContext, defaultPermissionMode: defaultPermissionMode, PERMISSION_MODES: PERMISSION_MODES, getNext: getNext, updateStatus: updateStatus, listTasks: listTasks, clearDone: clearDone, QUEUE_DIR: QUEUE_DIR };
