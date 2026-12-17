'use strict';

// Codex fails a PreToolUse, PermissionRequest or PostToolUse hook run whose
// JSON carries `suppressOutput: true`, so every silent pass showed as a hook
// error. No deny carries `suppressOutput: true` (a PreToolUse deny sets it to
// false, the permission gate's deny omits it), so denies were not affected
// (CC-2251). The Codex build
// runs those handlers through hooks/lib/codex-output.mjs. These tests pin the
// filter, the build-time wrapping and the generated mirror.

var test = require('node:test');
var assert = require('node:assert');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var childProcess = require('node:child_process');
var url = require('node:url');

var ROOT = path.join(__dirname, '..', '..');
var MIRROR = path.join(ROOT, 'commander', 'cowork-plugin-codex');
var FILTER = path.join(MIRROR, 'hooks', 'lib', 'codex-output.mjs');
var STRICT = ['PreToolUse', 'PermissionRequest', 'PostToolUse'];

function load(rel) {
  return import(url.pathToFileURL(path.join(ROOT, rel)).href);
}

function runFiltered(event, handler, input, extraArgs) {
  var home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-codex-out-'));
  try {
    return childProcess.spawnSync(process.execPath, [FILTER, event, handler].concat(extraArgs || []), {
      input: JSON.stringify(input),
      encoding: 'utf8',
      timeout: 20000,
      env: Object.assign({}, process.env, { HOME: home, CLAUDE_PLUGIN_ROOT: MIRROR, CLAUDE_CONFIG_DIR: path.join(home, '.claude') }),
    });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

test('sanitizeForCodex drops suppressOutput on the three tool events and keeps the decision', async function () {
  var mod = await load('commander/cowork-plugin/hooks/lib/codex-output.mjs');
  var deny = {
    continue: true,
    suppressOutput: false,
    systemMessage: 'no',
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'no' },
  };
  assert.deepStrictEqual(JSON.parse(mod.sanitizeForCodex('PreToolUse', JSON.stringify(deny))), {
    systemMessage: 'no',
    hookSpecificOutput: deny.hookSpecificOutput,
  });
  assert.deepStrictEqual(JSON.parse(mod.sanitizeForCodex('PermissionRequest', '{"continue":true,"suppressOutput":true}')), {});
  // PostToolUse supports `continue`, so only suppressOutput goes.
  assert.deepStrictEqual(JSON.parse(mod.sanitizeForCodex('PostToolUse', '{"continue":true,"suppressOutput":true}')), { continue: true });
  // `continue: false` is a real instruction; it is not silently dropped.
  assert.deepStrictEqual(JSON.parse(mod.sanitizeForCodex('PreToolUse', '{"continue":false}')), { continue: false });
});

test('sanitizeForCodex leaves other events and non-object output alone', async function () {
  var mod = await load('commander/cowork-plugin/hooks/lib/codex-output.mjs');
  var silent = '{"continue":true,"suppressOutput":true}\n';
  assert.strictEqual(mod.sanitizeForCodex('SessionStart', silent), silent);
  assert.strictEqual(mod.sanitizeForCodex('PreToolUse', ''), '');
  assert.strictEqual(mod.sanitizeForCodex('PreToolUse', 'plain text\n'), 'plain text\n');
  assert.strictEqual(mod.sanitizeForCodex('PostToolUse', '[1,2]'), '[1,2]');
});

test('translateHooks wraps tool-event commands and refuses a command it cannot wrap', async function () {
  var mod = await load('commander/adapters/codex/translate.js');
  var cmd = 'node "${CLAUDE_PLUGIN_ROOT}/hooks/x.js"';
  assert.strictEqual(
    mod.wrapCommandForCodexOutput(cmd, 'PreToolUse'),
    'node "${CLAUDE_PLUGIN_ROOT}/hooks/lib/codex-output.mjs" PreToolUse "${CLAUDE_PLUGIN_ROOT}/hooks/x.js"'
  );
  assert.strictEqual(
    mod.wrapCommandForCodexOutput(cmd + ' --flag', 'PostToolUse'),
    'node "${CLAUDE_PLUGIN_ROOT}/hooks/lib/codex-output.mjs" PostToolUse "${CLAUDE_PLUGIN_ROOT}/hooks/x.js" --flag'
  );
  assert.strictEqual(mod.wrapCommandForCodexOutput(cmd, 'SessionStart'), cmd, 'other events are not wrapped');
  assert.strictEqual(
    mod.wrapCommandForCodexOutput('node ${CLAUDE_PLUGIN_ROOT}/hooks/x.js', 'PostToolUse'),
    'node "${CLAUDE_PLUGIN_ROOT}/hooks/lib/codex-output.mjs" PostToolUse ${CLAUDE_PLUGIN_ROOT}/hooks/x.js',
    'an unquoted handler path is wrapped as written'
  );
  var once = mod.wrapCommandForCodexOutput(cmd, 'PreToolUse');
  assert.strictEqual(mod.wrapCommandForCodexOutput(once, 'PreToolUse'), once, 'wrapping twice changes nothing');
  assert.throws(function () { mod.wrapCommandForCodexOutput('bash ./x.sh', 'PreToolUse'); }, /Cannot mirror the PreToolUse hook command/);
});

test('generated Codex hooks.json: every tool-event command runs through the filter, no other event does', function () {
  var hooks = JSON.parse(fs.readFileSync(path.join(MIRROR, 'hooks.json'), 'utf8')).hooks;
  var wrapped = 0;
  Object.keys(hooks).forEach(function (event) {
    hooks[event].forEach(function (group) {
      (group.hooks || []).forEach(function (h) {
        if (h.type !== 'command') return;
        var viaFilter = h.command.indexOf('/hooks/lib/codex-output.mjs" ' + event + ' ') !== -1;
        if (STRICT.indexOf(event) !== -1) {
          assert.ok(viaFilter, event + ' command is not filtered: ' + h.command);
          wrapped += 1;
        } else {
          assert.ok(h.command.indexOf('codex-output.mjs') === -1, event + ' command should not be filtered: ' + h.command);
        }
      });
    });
  });
  assert.ok(wrapped >= 8, 'expected the tool-event handlers, got ' + wrapped);
});

test('generated Codex mirror: each tool-event handler, run as Codex runs it, emits no refused field', function () {
  var hooks = JSON.parse(fs.readFileSync(path.join(MIRROR, 'hooks.json'), 'utf8')).hooks;
  var seen = 0;
  STRICT.forEach(function (event) {
    (hooks[event] || []).forEach(function (group) {
      (group.hooks || []).forEach(function (h) {
        var m = /codex-output\.mjs" (\w+) "\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)"/.exec(h.command);
        assert.ok(m, 'unexpected command shape: ' + h.command);
        var input = {
          hook_event_name: event,
          session_id: 'codex-output-test',
          cwd: os.tmpdir(),
          tool_name: 'Bash',
          tool_input: { command: 'pwd' },
        };
        if (event === 'PostToolUse') input.tool_response = { stdout: os.tmpdir() };
        var r = runFiltered(m[1], path.join(MIRROR, m[2]), input);
        assert.strictEqual(r.status, 0, m[2] + ' exited ' + r.status + ': ' + r.stderr);
        var text = r.stdout.trim();
        if (text) {
          var out = JSON.parse(text);
          assert.ok(!('suppressOutput' in out), m[2] + ' still emits suppressOutput on ' + event);
          if (event !== 'PostToolUse') assert.ok(!('continue' in out), m[2] + ' still emits continue on ' + event);
        }
        seen += 1;
      });
    });
  });
  assert.ok(seen >= 8, 'expected the tool-event handlers, got ' + seen);
});

test('filter keeps a deny decision and the handler exit code', function () {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-codex-out-fix-'));
  try {
    var deny = path.join(dir, 'deny.mjs');
    fs.writeFileSync(deny, 'process.stdout.write(JSON.stringify({continue:true,suppressOutput:false,systemMessage:"no",hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:"no"}})+"\\n");\n');
    var r = runFiltered('PreToolUse', deny, {});
    assert.strictEqual(r.status, 0);
    assert.deepStrictEqual(JSON.parse(r.stdout), {
      systemMessage: 'no',
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'no' },
    });

    var blocker = path.join(dir, 'exit2.mjs');
    fs.writeFileSync(blocker, 'process.stderr.write("blocked by test\\n"); process.exit(2);\n');
    r = runFiltered('PreToolUse', blocker, {});
    assert.strictEqual(r.status, 2, 'exit code 2 (block) must survive the filter');
    assert.match(r.stderr, /blocked by test/);
    assert.strictEqual(r.stdout, '');

    var echo = path.join(dir, 'stdin.mjs');
    fs.writeFileSync(echo, 'let s="";process.stdin.on("data",(c)=>s+=c).on("end",()=>process.stdout.write(JSON.stringify({got:JSON.parse(s).tool_name,arg:process.argv[2],suppressOutput:true})));\n');
    r = runFiltered('PostToolUse', echo, { tool_name: 'Bash' }, ['--flag']);
    assert.deepStrictEqual(JSON.parse(r.stdout), { got: 'Bash', arg: '--flag' }, 'stdin and extra arguments reach the handler');

    r = runFiltered('PreToolUse', path.join(dir, 'missing.mjs'), {});
    assert.notStrictEqual(r.status, 0, 'a handler that cannot start is a failure, not a silent pass');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('filter runs when reached through a symlinked plugin path', function () {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-codex-out-link-'));
  try {
    var link = path.join(dir, 'plugin link');
    fs.symlinkSync(MIRROR, link, 'dir');
    var handler = path.join(dir, 'h.mjs');
    fs.writeFileSync(handler, 'process.stdout.write(\'{"continue":true,"suppressOutput":true}\');\n');
    var r = childProcess.spawnSync(process.execPath, [path.join(link, 'hooks', 'lib', 'codex-output.mjs'), 'PreToolUse', handler], { encoding: 'utf8', timeout: 20000 });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.deepStrictEqual(JSON.parse(r.stdout), {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('filter runs the handler under --preserve-symlinks-main, and never exits 0 without running it', function () {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-codex-out-psm-'));
  try {
    var link = path.join(dir, 'plugin link');
    fs.symlinkSync(MIRROR, link, 'dir');
    var handler = path.join(dir, 'h.mjs');
    fs.writeFileSync(handler, 'process.stdout.write(\'{"systemMessage":"ran","suppressOutput":true}\');\n');
    var r = childProcess.spawnSync(process.execPath, [path.join(link, 'hooks', 'lib', 'codex-output.mjs'), 'PreToolUse', handler], {
      encoding: 'utf8',
      timeout: 20000,
      env: Object.assign({}, process.env, { NODE_OPTIONS: '--preserve-symlinks-main --preserve-symlinks' }),
    });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.deepStrictEqual(JSON.parse(r.stdout), { systemMessage: 'ran' }, 'the handler ran and its output was filtered');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the strict-event list is the same in the filter and in the build', async function () {
  var filter = await load('commander/cowork-plugin/hooks/lib/codex-output.mjs');
  var build = await load('commander/adapters/codex/translate.js');
  assert.deepStrictEqual(Array.from(filter.CODEX_STRICT_OUTPUT_EVENTS), Array.from(build.CODEX_STRICT_OUTPUT_EVENTS));
  assert.deepStrictEqual(Array.from(filter.CODEX_STRICT_OUTPUT_EVENTS), STRICT);
});

test('wrapCommandForCodexOutput refuses shell operators and does not trust a substring match', async function () {
  var mod = await load('commander/adapters/codex/translate.js');
  var cmd = 'node "${CLAUDE_PLUGIN_ROOT}/hooks/x.js"';
  ['; rm -rf x', ' && other', ' | tee log', ' > out', ' $(id)', ' `id`'].forEach(function (tail) {
    assert.throws(function () { mod.wrapCommandForCodexOutput(cmd + tail, 'PreToolUse'); }, /Cannot mirror/, 'accepted: ' + tail);
  });
  // A handler that merely mentions the filter path in an argument is still wrapped.
  var mention = cmd + ' --note ${CLAUDE_PLUGIN_ROOT}/hooks/lib/codex-output.mjs';
  assert.match(mod.wrapCommandForCodexOutput(mention, 'PreToolUse'), /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/lib\/codex-output\.mjs" PreToolUse "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/x\.js" --note /);
});

test('generated Codex mirror: the secret guard still denies through the mirror command', function () {
  var hooks = JSON.parse(fs.readFileSync(path.join(MIRROR, 'hooks.json'), 'utf8')).hooks;
  var commands = (hooks.PreToolUse || []).flatMap(function (g) { return g.hooks || []; }).map(function (h) { return h.command; });
  var dispatcher = commands.find(function (c) { return /pre-tool-use-dispatcher\.js/.test(c); });
  assert.ok(dispatcher, 'the PreToolUse dispatcher is in the mirror');
  // Built at runtime: no key-shaped literal in the source.
  var fakeKey = 'sk-' + 'ant-' + 'api03-' + 'A1b2C3d4'.repeat(6);
  var home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-codex-out-deny-'));
  try {
    // The command string exactly as hooks.json has it, expanded by a shell as Codex does.
    var r = childProcess.spawnSync('/bin/sh', ['-c', dispatcher], {
      input: JSON.stringify({
        hook_event_name: 'PreToolUse',
        session_id: 'codex-output-deny',
        cwd: os.tmpdir(),
        tool_name: 'Bash',
        tool_input: { command: 'echo ' + fakeKey },
      }),
      encoding: 'utf8',
      timeout: 20000,
      env: Object.assign({}, process.env, { HOME: home, CLAUDE_PLUGIN_ROOT: MIRROR, CLAUDE_CONFIG_DIR: path.join(home, '.claude') }),
    });
    assert.strictEqual(r.status, 0, r.stderr);
    var out = JSON.parse(r.stdout);
    assert.strictEqual(out.hookSpecificOutput.permissionDecision, 'deny');
    assert.ok(out.hookSpecificOutput.permissionDecisionReason, 'the deny keeps its reason');
    assert.ok(!('suppressOutput' in out) && !('continue' in out));
    assert.ok(!r.stdout.includes(fakeKey), 'the deny does not echo the secret');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
