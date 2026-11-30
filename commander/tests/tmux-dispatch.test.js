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

test('a pane where Claude Code never comes up returns null', function() {
  var fake = fakeTmux(['zsh']);
  assert.strictEqual(run(fake, 'write the release notes', null, { maxPolls: 5 }), null);
  assertNothingTyped(fake);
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
    assert.strictEqual(run(fake, 'rm -rf build', null, { maxPolls: 6 }), null, cmd + ' must not count as ready');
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
  assert.strictEqual(run(fake, 'process.exit()', null, { maxPolls: 3 }), null);
  assertNothingTyped(fake);
});

test('Claude exiting at any point never leaves text or Enter for the pane\'s shell', function() {
  [['claude', 'claude', 'zsh'], ['claude', 'zsh', 'zsh', 'zsh'], ['zsh', 'zsh']].forEach(function(seq) {
    var fake = fakeTmux(seq);
    run(fake, 'rm -rf build', null, { maxPolls: 4 });
    assertNothingTyped(fake, seq.join(','));
  });
});
