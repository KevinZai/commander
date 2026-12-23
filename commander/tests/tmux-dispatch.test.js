'use strict';

var test = require('node:test');
var assert = require('node:assert');

var tmuxDispatch = require('../lib/tmux-dispatch');

// Fake tmux: records every call and answers display-message / split-window /
// capture-pane queries (the screen defaults to Claude Code's prompt UI).
// `commands` is the sequence #{pane_current_command} returns on successive polls.
function fakeTmux(commands, opts) {
  opts = opts || {};
  var calls = [];
  var polls = 0;
  function exec(cmd, args) {
    calls.push([cmd].concat(args));
    if (cmd !== 'tmux') return 'OK';
    if (args[0] === 'display-message' && args.indexOf('#{window_panes}') !== -1) return String(opts.panes || 1) + '\n';
    if (args[0] === 'split-window') return (opts.paneId || '%7') + '\n';
    if (args[0] === 'capture-pane') {
      return opts.screen !== undefined ? opts.screen : 'Welcome to Claude Code\n> \n? for shortcuts\n';
    }
    if (args[0] === 'display-message' && args.indexOf('#{pane_current_command}') !== -1) {
      var c = commands[Math.min(polls, commands.length - 1)];
      polls++;
      return c + '\n';
    }
    return '';
  }
  return { exec: exec, calls: calls };
}

function run(fake, task, resume, extra) {
  var o = Object.assign({
    exec: fake.exec,
    sleep: function() {},
    claudeBin: '/usr/local/bin/claude',
    sessionName: 'ccc',
    paneTitle: 'claude-1',
    authCheck: false,
    write: function() {}
  }, extra || {});
  return tmuxDispatch.dispatch(task, resume, o);
}

function sendKeys(calls) {
  return calls.filter(function(c) { return c[0] === 'tmux' && c[1] === 'send-keys'; });
}

function splitCall(calls) {
  var split = calls.filter(function(c) { return c[0] === 'tmux' && c[1] === 'split-window'; });
  assert.strictEqual(split.length, 1);
  return split[0];
}

// CC-2226 (ex CC-2207, L302-01): Claude Code is the pane's own process, started by tmux with the task as an
// argument (tmux runs a multi-argument shell-command directly, without sh -c). No launch line, task text or
// Enter is ever typed into the pane, so there is no gap in which Claude can exit and leave a shell to receive
// them. The readiness polls only confirm that Claude came up.
function assertNothingTyped(fake, what) {
  assert.deepStrictEqual(sendKeys(fake.calls), [], (what || '') + ': no send-keys call');
}

test('the task travels as Claude Code\'s argument, never as typed keys', function() {
  var fake = fakeTmux(['claude', 'claude']);
  var id = run(fake, 'write the release notes', null);
  assert.ok(id);
  assert.deepStrictEqual(splitCall(fake.calls).slice(-5), ['/usr/local/bin/claude', '--session-id', id, '--', 'write the release notes']);
  assertNothingTyped(fake);
});

// Review of PR #308 (Medium 5): once split-window has started Claude Code with the task, the task has been handed
// over whether or not the screen is seen during polling. Reporting "not sent" and dropping the session id invited
// a duplicate retry, so the ids are kept and readiness is reported as unconfirmed.
test('a pane whose Claude Code is not seen ready keeps its ids and reports readiness as unconfirmed', function() {
  var fake = fakeTmux(['zsh']);
  var out = [];
  var r = tmuxDispatch.launch('write the release notes', null, {
    exec: fake.exec, sleep: function() {}, claudeBin: '/usr/local/bin/claude', authCheck: false, maxPolls: 5,
    write: function(t) { out.push(t); },
  });
  assert.ok(r && r.sessionId, 'the session id is kept');
  assert.strictEqual(r.paneId, '%7');
  assert.strictEqual(r.ready, false);
  assert.deepStrictEqual(splitCall(fake.calls).slice(-2), ['--', 'write the release notes'], 'the task was handed over');
  assert.doesNotMatch(out.join(''), /not sent|did not start/);
  assert.match(out.join(''), /unconfirmed/);
  var fake2 = fakeTmux(['zsh']);
  var id2 = run(fake2, 'write the release notes', null, { maxPolls: 5 });
  var split2 = splitCall(fake2.calls);
  assert.strictEqual(id2, split2[split2.indexOf('--session-id') + 1], 'dispatch() returns the session id too');
  assertNothingTyped(fake);
  assertNothingTyped(fake2);
});

test('engine split dispatch keeps the session id and says readiness is unconfirmed, never "not sent"', function() {
  var src = require('fs').readFileSync(require('path').join(__dirname, '..', 'engine.js'), 'utf8');
  assert.doesNotMatch(src, /did not start in a new pane, so the task was not sent/);
  assert.match(src, /launched\.ready === false/);
  assert.match(src, /unconfirmed/);
});

test('no pane at all (split-window failed) returns null from launch and dispatch', function() {
  var fake = fakeTmux(['claude'], { paneId: 'bogus' });
  assert.strictEqual(tmuxDispatch.launch('t', null, { exec: fake.exec, sleep: function() {}, claudeBin: 'claude', authCheck: false, write: function() {} }), null);
  assert.strictEqual(run(fakeTmux(['claude'], { paneId: 'bogus' }), 't', null), null);
});

test('one non-shell poll is not enough; two consecutive are', function() {
  var fake = fakeTmux(['bash', 'claude', 'bash', 'claude', 'claude']);
  var id = run(fake, 'do the thing', null, { maxPolls: 10 });
  assert.ok(id, 'dispatch returns a session id once ready');
  var polls = fake.calls.filter(function(c) { return c[1] === 'display-message' && c.indexOf('#{pane_current_command}') !== -1; });
  assert.strictEqual(polls.length, 5);
  assertNothingTyped(fake);
});

test('targets the pane id', function() {
  var fake = fakeTmux(['claude', 'claude'], { paneId: '%42', panes: 3 });
  var id = run(fake, 'task', null);
  assert.ok(id);
  var split = splitCall(fake.calls);
  assert.ok(split.indexOf('-P') !== -1 && split.indexOf('#{pane_id}') !== -1, 'split-window prints the new pane id');
  fake.calls.forEach(function(c) {
    if (c[1] === 'capture-pane') {
      assert.strictEqual(c[c.indexOf('-t') + 1], '%42', c.join(' '));
    }
    if (c[1] === 'select-pane' && c.indexOf('-T') !== -1) {
      assert.strictEqual(c[c.indexOf('-t') + 1], '%42', c.join(' '));
    }
    if (c[1] === 'display-message' && c.indexOf('#{pane_current_command}') !== -1) {
      assert.strictEqual(c[c.indexOf('-t') + 1], '%42', c.join(' '));
    }
  });
});

test('a malformed pane id aborts', function() {
  var fake = fakeTmux(['claude', 'claude'], { paneId: 'ccc:0.1' });
  assert.strictEqual(run(fake, 'task', null), null);
  assertNothingTyped(fake);
});

test('the claude path is one argv element, never shell text', function() {
  var fake = fakeTmux(['claude', 'claude']);
  var id = run(fake, 'task', null, { claudeBin: "/Users/a b/it's/claude", cwd: '/work/my project' });
  assert.ok(id);
  var split = splitCall(fake.calls);
  var at = split.indexOf("/Users/a b/it's/claude");
  assert.ok(at !== -1, split.join(' | '));
  assert.deepStrictEqual(split.slice(at), ["/Users/a b/it's/claude", '--session-id', id, '--', 'task']);
  assert.strictEqual(split[split.indexOf('-c') + 1], '/work/my project');
  assert.ok(split.indexOf('-c') < at, 'tmux options come before the command');
});

test('resume starts Claude Code with --resume and sends no task', function() {
  var fake = fakeTmux(['zsh']);
  var id = run(fake, null, 'abc-123');
  assert.strictEqual(id, 'abc-123');
  assert.deepStrictEqual(splitCall(fake.calls).slice(-4), ['/usr/local/bin/claude', '--resume', 'abc-123', '--continue']);
  assertNothingTyped(fake);
});

test('shellQuote handles plain and quoted input', function() {
  assert.strictEqual(tmuxDispatch.shellQuote('/bin/claude'), "'/bin/claude'");
  assert.strictEqual(tmuxDispatch.shellQuote("a'b"), "'a'\\''b'");
});

test('isShell recognises login shells', function() {
  assert.ok(tmuxDispatch.isShell('-zsh'));
  assert.ok(tmuxDispatch.isShell('bash'));
  assert.ok(tmuxDispatch.isShell(''));
  assert.ok(!tmuxDispatch.isShell('claude'));
  assert.ok(!tmuxDispatch.isShell('node'));
});

test('readiness is an allowlist: a pane running anything but Claude Code is not ready', function() {
  ['ash', 'busybox', 'pwsh', 'elvish', 'xonsh', 'python3', 'vim', 'less', 'sleep'].forEach(function(cmd) {
    var fake = fakeTmux([cmd]);
    var r = tmuxDispatch.launch('rm -rf build', null, { exec: fake.exec, sleep: function() {}, claudeBin: '/usr/local/bin/claude', authCheck: false, maxPolls: 6, write: function() {} });
    assert.strictEqual(r.ready, false, cmd + ' must not count as ready');
    assertNothingTyped(fake, cmd);
  });
});

test('isClaudeProcess accepts claude, the binary basename and native version names, never node', function() {
  assert.ok(tmuxDispatch.isClaudeProcess('claude'));
  assert.ok(!tmuxDispatch.isClaudeProcess('node'), 'node may be any script or REPL');
  assert.ok(tmuxDispatch.isClaudeProcess('2.1.30'));
  assert.ok(tmuxDispatch.isClaudeProcess('claude-dev', '/opt/bin/claude-dev'));
  assert.ok(!tmuxDispatch.isClaudeProcess('bash', '/bin/bash'), 'a shell never counts even when it matches the binary name');
  assert.ok(!tmuxDispatch.isClaudeProcess('pwsh'));
  assert.ok(!tmuxDispatch.isClaudeProcess(''));
});

test('a task starting with "-" follows "--", so Claude Code reads it as the prompt', function() {
  var fake = fakeTmux(['claude', 'claude']);
  var id = run(fake, '-t evil --flag', null);
  assert.ok(id);
  assert.deepStrictEqual(splitCall(fake.calls).slice(-2), ['--', '-t evil --flag']);
});

test('control characters in the task are flattened and the task is capped', function() {
  var fake = fakeTmux(['claude', 'claude']);
  run(fake, 'line one\nline two\x1b[31m' + 'x'.repeat(5000), null);
  var task = splitCall(fake.calls).slice(-1)[0];
  assert.ok(!/[\x00-\x1f\x7f]/.test(task), JSON.stringify(task.slice(0, 40)));
  assert.strictEqual(task.length, 4000);
});

test('a node REPL without the Claude Code screen is not ready', function() {
  var fake = fakeTmux(['node', 'node', 'node'], { screen: 'Welcome to Node.js v22.0.0.\n> ' });
  var r = tmuxDispatch.launch('process.exit()', null, { exec: fake.exec, sleep: function() {}, claudeBin: '/usr/local/bin/claude', authCheck: false, maxPolls: 3, write: function() {} });
  assert.strictEqual(r.ready, false);
  assertNothingTyped(fake);
});

test('Claude exiting at any point never leaves text or Enter for the pane\'s shell', function() {
  [['claude', 'claude', 'zsh'], ['claude', 'zsh', 'zsh', 'zsh'], ['zsh', 'zsh']].forEach(function(seq) {
    var fake = fakeTmux(seq);
    run(fake, 'rm -rf build', null, { maxPolls: 4 });
    assertNothingTyped(fake, seq.join(','));
  });
});

// Review of PR #308 (Low 8): tmux reads an argv element that ends in ";" as a command separator, so a task ending
// in ";" lost it. An element ending in ";" gets one backslash before that ";", which tmux turns back into ";".
// BS is a backslash, built at runtime so no escape sequence is involved.
var BS = String.fromCharCode(92);

test('tmuxArg escapes only a trailing semicolon', function() {
  assert.strictEqual(tmuxDispatch.tmuxArg('run the tests;'), 'run the tests' + BS + ';');
  assert.strictEqual(tmuxDispatch.tmuxArg(';'), BS + ';');
  assert.strictEqual(tmuxDispatch.tmuxArg('h' + BS + ';'), 'h' + BS + BS + ';');
  assert.strictEqual(tmuxDispatch.tmuxArg('a;b'), 'a;b');
  assert.strictEqual(tmuxDispatch.tmuxArg('plain'), 'plain');
  var fake = fakeTmux(['claude', 'claude']);
  run(fake, 'deploy it;', null, { cwd: '/work/odd;' });
  var split = splitCall(fake.calls);
  assert.strictEqual(split[split.length - 1], 'deploy it' + BS + ';');
  assert.strictEqual(split[split.indexOf('-c') + 1], '/work/odd' + BS + ';');
});

// A real tmux server on a private socket, with an inert receiver in place of Claude Code that records its argv.
var hasTmux = (function() {
  try { require('child_process').execFileSync('tmux', ['-V'], { stdio: 'ignore' }); return process.platform !== 'win32'; } catch (_e) { return false; }
})();

test('a real tmux passes tasks ending in ";" to the pane process unchanged', { skip: !hasTmux }, function(t) {
  var fs = require('fs');
  var os = require('os');
  var path = require('path');
  var cp = require('child_process');
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-tmux-semi-'));
  var out = path.join(dir, 'argv.json');
  var recv = path.join(dir, 'recv.js');
  // The receiver stays alive, as Claude Code does, until kill-server ends it (60 s at most). If it exited at once, its
  // pane could close between the next launch's pane count and its split, and that split would find no pane.
  fs.writeFileSync(recv, '#!' + process.execPath + '\nrequire("fs").writeFileSync(' + JSON.stringify(out) + ', JSON.stringify(process.argv.slice(2)));\nsetTimeout(function() {}, 60000);\n');
  fs.chmodSync(recv, 0o755);
  var socket = 'ccc-semi-' + process.pid;
  var exec = function(cmd, args) {
    var a = cmd === 'tmux' ? ['-L', socket].concat(args) : args;
    return cp.execFileSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  };
  exec('tmux', ['new-session', '-d', '-s', 'semi', '-x', '120', '-y', '30']);
  t.after(function() {
    try { exec('tmux', ['kill-server']); } catch (_e) { /* already gone */ }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  var tasks = ['run the tests;', 'x' + BS + ';', ';;', 'a;b'];
  tasks.forEach(function(task) {
    try { fs.unlinkSync(out); } catch (_e) { /* first run */ }
    var r = tmuxDispatch.launch(task, null, {
      exec: exec, sleep: function() {}, write: function() {}, claudeBin: recv, authCheck: false,
      sessionName: 'semi', maxPolls: 1, pollMs: 1,
    });
    assert.ok(r && r.paneId, 'a pane was created for ' + JSON.stringify(task));
    var start = Date.now();
    while (!fs.existsSync(out) && Date.now() - start < 5000) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    var argv = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.deepStrictEqual(argv.slice(-2), ['--', task]);
  });
});

// CC-2268: the last pane can close between the pane count and the split. tmux then refuses the split without
// starting anything, so the split is tried again on a fresh count.
function closingPanes(counts, message) {
  var fake = fakeTmux(['claude', 'claude']);
  var asked = 0;
  var failures = counts.length - 1;
  return {
    calls: fake.calls,
    exec: function(cmd, args) {
      var out = fake.exec(cmd, args);
      if (args.indexOf('#{window_panes}') !== -1) return counts[Math.min(asked++, counts.length - 1)] + '\n';
      if (args[0] === 'split-window' && failures-- > 0) {
        throw Object.assign(new Error('Command failed: tmux split-window'), { stderr: message || "can't find pane: 2\n" });
      }
      return out;
    }
  };
}

function splits(fake) {
  return fake.calls.filter(function(c) { return c[1] === 'split-window'; });
}

test('a pane that closes before the split does not lose the task', function() {
  var fake = closingPanes([3, 2]);
  var id = run(fake, 'write the release notes', null);
  assert.ok(id, 'the task was started');
  var tried = splits(fake);
  assert.deepStrictEqual(tried.map(function(c) { return c[c.indexOf('-t') + 1]; }), ['ccc:.2', 'ccc:.1']);
  assert.deepStrictEqual(tried[1].slice(-4), ['--session-id', id, '--', 'write the release notes']);
});

test('the split is retried only for a missing pane, and at most three times', function() {
  var other = closingPanes([3, 2], 'no space for new pane\n');
  assert.strictEqual(run(other, 't', null), null);
  assert.strictEqual(splits(other).length, 1);
  var always = closingPanes([5, 4, 3, 2, 1]);
  assert.strictEqual(run(always, 't', null), null);
  assert.strictEqual(splits(always).length, 3);
});

// Starts a private tmux server with a stand-in for Claude Code that stays open and does nothing.
function realTmux(t) {
  var cp = require('child_process');
  var fs = require('fs');
  var path = require('path');
  var dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ccc-tmux-race-'));
  function tmux(args) {
    return cp.execFileSync('tmux', ['-S', path.join(dir, 's'), '-f', '/dev/null'].concat(args), { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  }
  t.after(function() {
    try { tmux(['kill-server']); } catch (_e) { /* already gone */ }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  var bin = path.join(dir, 'fake-claude');
  fs.writeFileSync(bin, '#!/bin/sh\nexec sleep 60\n', { mode: 0o755 });
  tmux(['new-session', '-d', '-s', 'ccc', '-x', '200', '-y', '50', 'sleep 60']);
  return {
    tmux: tmux,
    bin: bin,
    starts: function() {
      return tmux(['list-panes', '-t', 'ccc', '-F', '#{pane_start_command}']).split('\n').filter(function(l) { return l.indexOf('--session-id') !== -1; }).length;
    }
  };
}

test('a real tmux: a hook that fails after the split does not start the task again', { skip: !hasTmux }, function(t) {
  var real = realTmux(t);
  real.tmux(['set-hook', '-g', 'after-split-window', 'select-pane -t :.99']);
  var r = tmuxDispatch.launch('t', null, {
    exec: function(_cmd, args) { return real.tmux(args); },
    sleep: function() {}, claudeBin: real.bin, authCheck: false, maxPolls: 1, write: function() {}
  });
  assert.strictEqual(real.starts(), 1, 'exactly one pane runs the task');
  assert.ok(r && /^%\d+$/.test(r.paneId), 'the started pane is reported');
});

test('a real tmux: a pane closed between the count and the split still starts the task once', { skip: !hasTmux }, function(t) {
  var real = realTmux(t);
  real.tmux(['split-window', '-h', '-t', 'ccc', 'sleep 60']);
  var last = real.tmux(['split-window', '-h', '-t', 'ccc', '-P', '-F', '#{pane_id}', 'sleep 60']).trim();
  var closed = false;
  var id = tmuxDispatch.dispatch('t', null, {
    exec: function(_cmd, args) {
      var out = real.tmux(args);
      if (!closed && args.indexOf('#{window_panes}') !== -1) { closed = true; real.tmux(['kill-pane', '-t', last]); }
      return out;
    },
    sleep: function() {}, claudeBin: real.bin, authCheck: false, maxPolls: 1, write: function() {}
  });
  assert.ok(id, 'the task was started');
  assert.strictEqual(real.starts(), 1, 'exactly one pane runs the task');
});
