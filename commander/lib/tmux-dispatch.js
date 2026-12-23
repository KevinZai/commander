'use strict';

// Split-mode dispatch: open a new tmux pane to the right of the CCC menu with
// an interactive Claude Code session as the pane's own process and the task as
// its initial prompt. tmux runs a multi-argument shell-command directly
// (execvp, no sh -c), so nothing is ever typed into the pane: when Claude Code
// exits the pane closes, and no shell can receive task text or an Enter
// (CC-2226, ex CC-2207 L302-01; before, the launch line, the task and Enter
// were separate send-keys calls with a gap after each check). Every pane
// command targets the pane id that split-window printed.
//
// exec and sleep are injectable so tests can drive the flow with a fake tmux.

var SHELLS = ['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'mksh', 'tcsh', 'csh', 'nu', 'login'];

// Readiness is an allowlist: the task is typed only when the pane's
// foreground command is Claude Code itself. A denylist of shells let task
// text reach any unlisted shell or REPL (ash, busybox, pwsh, xonsh, python3).
// "node" is not on the list: Claude Code sets its process title to "claude",
// and a bare node may be any script or REPL with stale Claude text on screen.
var CLAUDE_COMMANDS = ['claude'];
// The native installer runs the binary from versions/<semver>, so tmux
// reports the version string as the command name.
var NATIVE_VERSION_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

function isShell(command) {
  var c = String(command || '').trim().replace(/^-/, '');
  if (!c) return true;
  c = c.split('/').pop();
  return SHELLS.indexOf(c) !== -1;
}

function commandName(command) {
  return String(command || '').trim().replace(/^-/, '').split('/').pop();
}

// True only when the foreground command is Claude Code: claude, the
// basename of the resolved claude binary, or a native-installer version name.
function isClaudeProcess(command, claudeBin) {
  var c = commandName(command);
  if (!c || isShell(c)) return false;
  if (CLAUDE_COMMANDS.indexOf(c) !== -1) return true;
  if (NATIVE_VERSION_RE.test(c)) return true;
  var bin = commandName(claudeBin);
  return !!bin && bin === c;
}

// Claude Code's own screen text: the welcome banner, the prompt footer
// ("? for shortcuts", permission-mode line) or the busy hint. A node REPL,
// a pager or a shell prompt never prints these, so together with the
// foreground command they are a positive "Claude is ready" signal.
var CLAUDE_UI = /\?\s*for shortcuts|Claude Code|shift\+tab to cycle|esc to interrupt|\u23f5\u23f5|bypass permissions on|accept edits on|plan mode on|auto mode on/i;

function paneShowsClaude(exec, paneId) {
  try {
    return CLAUDE_UI.test(String(exec('tmux', ['capture-pane', '-p', '-t', paneId])));
  } catch (_e) {
    return false;
  }
}

function defaultExec(cmd, args, options) {
  var cp = require('child_process');
  return cp.execFileSync(cmd, args, Object.assign({ encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }, options || {}));
}

function defaultSleep(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (_e) { /* noop */ }
}

function defaultWrite(text) {
  process.stdout.write(text);
}

// Returns false when Claude Code reports an authentication failure.
function checkAuth(exec, claudeBin, write) {
  try {
    exec(claudeBin, ['-p', 'reply with OK', '--max-turns', '1', '--output-format', 'text'], { timeout: 15000 });
  } catch (authErr) {
    var errMsg = String(authErr.stderr || authErr.message || '');
    if (errMsg.indexOf('authentication') !== -1 || errMsg.indexOf('401') !== -1 || errMsg.indexOf('login') !== -1) {
      write('\n  \x1b[31mAuth error: Claude Code credentials are invalid or expired.\x1b[0m\n');
      write('  Run \x1b[1mclaude /login\x1b[0m to re-authenticate, then try again.\n\n');
      return false;
    }
  }
  return true;
}

// Ready only on a positive signal, two polls in a row: the pane's foreground
// command is Claude Code (allowlist, never "not a shell") AND the pane shows
// Claude Code's prompt UI. Anything else (a shell, sleep, a REPL, a pager)
// resets the streak, so the task is never typed into another program.
function paneRunsClaude(exec, paneId, claudeBin) {
  var current = '';
  try {
    current = String(exec('tmux', ['display-message', '-p', '-t', paneId, '#{pane_current_command}'])).trim();
  } catch (_e) { current = ''; }
  return isClaudeProcess(current, claudeBin);
}

function waitForClaude(exec, sleep, paneId, maxPolls, pollMs, claudeBin) {
  var streak = 0;
  for (var attempt = 0; attempt < maxPolls; attempt++) {
    sleep(pollMs);
    var ready = paneRunsClaude(exec, paneId, claudeBin) && paneShowsClaude(exec, paneId);
    streak = ready ? streak + 1 : 0;
    if (streak >= 2) return true;
  }
  return false;
}

// tmux reads an argv element that ends in ";" as a command separator (`cmd1 ; cmd2`). One backslash before that
// final ";" makes tmux keep it as a literal ";" (tmux 3.x; checked with a real server and an inert receiver,
// review of PR #308). Nothing else in an element is special to tmux's argv parser.
function tmuxArg(value) {
  var v = String(value);
  return v.charAt(v.length - 1) === ';' ? v.slice(0, -1) + '\\;' : v;
}

// tmux refuses the split, before it starts anything, when the target pane is gone. The same words can also come
// from a user's after-split-window hook once the pane is running; tmux has then already printed the new pane id.
var PANE_GONE = /can't find pane/i;
var SPLIT_ATTEMPTS = 3;

// Open the pane beside the last one and return what tmux printed (the new pane id).
// The last pane can close between the count and the split; then nothing was started, so count again and try
// again (CC-2268). A failed call that printed a pane id did start the command, so that id is the result. Any other failure is thrown: it does not prove that no pane was started. Only
// stderr is read, because the error message also holds the task text.
function splitPane(exec, sessionName, cwd, command) {
  for (var attempt = 1; ; attempt++) {
    var paneCount = 1;
    try {
      paneCount = parseInt(String(exec('tmux', ['display-message', '-p', '-t', sessionName, '#{window_panes}'])).trim(), 10) || 1;
    } catch (_e) { /* single pane */ }

    var splitArgs = paneCount === 1
      ? ['split-window', '-h', '-t', sessionName, '-l', '75%', '-P', '-F', '#{pane_id}']
      : ['split-window', '-h', '-t', sessionName + ':.' + (paneCount - 1), '-P', '-F', '#{pane_id}'];
    // Start the pane in the imported project's directory, so Claude Code loads its CLAUDE.md.
    if (cwd) splitArgs.push('-c', tmuxArg(cwd));
    try {
      return String(exec('tmux', splitArgs.concat(command.map(tmuxArg)))).trim();
    } catch (err) {
      var printed = String((err && err.stdout) || '').trim();
      if (printed) return printed;
      if (attempt >= SPLIT_ATTEMPTS || !PANE_GONE.test(String((err && err.stderr) || ''))) throw err;
    }
  }
}

/**
 * Start Claude Code with a task (or resume a session) in a new tmux pane.
 * Returns { sessionId, paneId, ready } once the pane exists: ready is true when Claude Code was seen, false when
 * it was not (unconfirmed, the task was still handed over) and null for a resume, which is not polled. Returns
 * null when no pane was created or authentication failed.
 */
function launch(task, resumeSessionId, options) {
  var o = options || {};
  var exec = o.exec || defaultExec;
  var sleep = o.sleep || defaultSleep;
  var write = o.write || defaultWrite;
  var maxPolls = o.maxPolls || 24;
  var pollMs = o.pollMs || 500;
  var sessionName = o.sessionName || 'ccc';
  var paneTitle = o.paneTitle || 'claude';
  var crypto = require('crypto');
  var launched = null;

  try {
    var claudeBin = o.claudeBin || require('../claude-finder').resolve();
    if (o.authCheck !== false && !checkAuth(exec, claudeBin, write)) return null;

    var sessionId = resumeSessionId || crypto.randomUUID();
    if (!/^[a-zA-Z0-9._:-]+$/.test(sessionId)) {
      if (resumeSessionId) return null;
      sessionId = crypto.randomUUID();
    }

    // The command, as separate arguments after every tmux option: tmux executes it directly. The task follows
    // "--", so Claude Code reads a task that starts with "-" as the prompt, not as an option.
    var claudeArgs = resumeSessionId
      ? ['--resume', sessionId, '--continue']
      : ['--session-id', sessionId];
    if (!resumeSessionId) {
      var safeTask = String(task || '').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 4000);
      if (safeTask.trim()) claudeArgs.push('--', safeTask);
    }
    var paneId = splitPane(exec, sessionName, o.cwd, [claudeBin].concat(claudeArgs));
    if (!/^%\d+$/.test(paneId)) return null;
    launched = { sessionId: sessionId, paneId: paneId, ready: false };

    exec('tmux', ['select-pane', '-t', paneId, '-T', paneTitle]);

    // The task was handed to Claude Code by split-window itself, so from here on the pane and session ids are kept
    // whatever the polls see (review of PR #308, Medium 5): a missed screen is reported as unconfirmed readiness,
    // never as an unsent task, so nobody retries into a duplicate run.
    var ready = null;
    if (!resumeSessionId) {
      ready = waitForClaude(exec, sleep, paneId, maxPolls, pollMs, claudeBin);
      if (!ready) {
        write('\n  Claude Code was started in pane ' + paneId + ' with the task, but its screen was not seen during the'
          + ' readiness check (readiness unconfirmed). Look at the pane before dispatching the task again.\n');
      }
    }

    // Return focus to the menu pane and rebalance.
    try { exec('tmux', ['select-pane', '-t', sessionName + ':.0']); } catch (_e) { /* best effort */ }
    try {
      exec('tmux', ['select-layout', '-t', sessionName, 'main-vertical']);
      exec('tmux', ['resize-pane', '-t', sessionName + ':.0', '-x', '35']);
    } catch (_e) { /* best effort */ }

    return { sessionId: sessionId, paneId: paneId, ready: ready };
  } catch (_e) {
    return launched || null;
  }
}

/** The Claude session id once a pane was started with it (readiness confirmed or not), or null when none was. */
function dispatch(task, resumeSessionId, options) {
  var r = launch(task, resumeSessionId, options);
  return r ? r.sessionId : null;
}

module.exports = {
  launch: launch,
  tmuxArg: tmuxArg,
  dispatch: dispatch,
  shellQuote: shellQuote,
  isShell: isShell,
  isClaudeProcess: isClaudeProcess,
  paneShowsClaude: paneShowsClaude,
  waitForClaude: waitForClaude
};
