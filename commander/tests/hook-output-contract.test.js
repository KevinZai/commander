'use strict';

// ============================================================================
// CC Commander — Hook Output Contract (F1)
// ============================================================================
// Claude Code's hook schema documents exactly two delivery channels:
//   1. `systemMessage`                          — rendered to the USER
//   2. `hookSpecificOutput.additionalContext`   — injected into the MODEL
// plus flow control (`continue`, `stopReason`, `suppressOutput`) and
// PermissionRequest decisions (`hookSpecificOutput.decision`).
//
// Undocumented top-level keys (`status`, `output`, …) are silently stripped
// by the harness — a hook that emits them says nothing to anyone. This suite
// enforces the contract two ways:
//   A. RUNTIME  — every hook is executed with a synthetic payload inside an
//                 isolated HOME; every JSON line it prints must use only
//                 documented top-level keys.
//   B. STATIC   — no hook source may inline a `status:`/`output:` key into an
//                 object handed to console.log/process.stdout.write. Message
//                 emission must route through hooks/lib/emit.mjs.
//
// Run: node --test commander/tests/hook-output-contract.test.js
// ============================================================================

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const HOOKS_DIR = path.join(__dirname, '..', 'cowork-plugin', 'hooks');

// Documented top-level output keys (Claude Code hook schema).
const DOCUMENTED_KEYS = new Set([
  'continue',
  'suppressOutput',
  'systemMessage',
  'stopReason',
  'hookSpecificOutput',
  'decision',
  'reason',
]);

// Every runnable hook module: hooks/*.js + the SessionStart orchestrator.
// lib/ (helpers) and _archive/ (retired) are excluded.
function listHookFiles() {
  const files = fs
    .readdirSync(HOOKS_DIR)
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join(HOOKS_DIR, f));
  files.push(path.join(HOOKS_DIR, 'orchestrator', 'session-start-orchestrator.js'));
  return files;
}

const HOOK_FILES = listHookFiles();

// Side-effect-only handlers that must print NOTHING (TeammateIdle,
// CwdChanged, DirectoryAdded): an empty stdout is their contract.
const SILENT_HOOKS = new Set(['fleet-telemetry.js', 'session-state-sync.js']);

const SYNTHETIC_PAYLOAD = JSON.stringify({
  session_id: 'contract-test',
  hook_event_name: 'ContractTest',
  tool_name: 'Read',
  tool_input: { file_path: '/tmp/contract-test.txt' },
  prompt: 'contract-test prompt',
});

let TMP_HOME;

before(() => {
  TMP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-contract-test-'));
  fs.mkdirSync(path.join(TMP_HOME, '.claude'), { recursive: true });
});

after(() => {
  try { fs.rmSync(TMP_HOME, { recursive: true, force: true }); } catch { /* ok */ }
});

// ---------------------------------------------------------------------------
// A. Runtime: execute every hook, whitelist-check every JSON line it prints
// ---------------------------------------------------------------------------

describe('hook output contract — runtime (documented fields only)', () => {
  for (const file of HOOK_FILES) {
    const name = path.relative(HOOKS_DIR, file);

    it(`${name} emits only documented top-level keys`, () => {
      const r = spawnSync('node', [file], {
        input: SYNTHETIC_PAYLOAD,
        encoding: 'utf-8',
        timeout: 15000,
        env: {
          ...process.env,
          HOME: TMP_HOME,
          USERPROFILE: TMP_HOME,
          MCP_DISABLED: '1',
          CLAUDE_SESSION_ID: 'contract-test',
        },
      });

      assert.equal(r.status, 0, `${name} must exit 0. stderr: ${r.stderr}`);

      const lines = (r.stdout || '').trim().split('\n').filter(Boolean);
      if (SILENT_HOOKS.has(name)) {
        assert.equal(lines.length, 0, `${name} is side-effect only and must print nothing`);
        return;
      }
      assert.ok(lines.length > 0, `${name} must print a JSON response`);

      for (const line of lines) {
        let parsed;
        try {
          parsed = JSON.parse(line);
        } catch {
          assert.fail(`${name} printed non-JSON to stdout: ${line.slice(0, 120)}`);
        }
        for (const key of Object.keys(parsed)) {
          assert.ok(
            DOCUMENTED_KEYS.has(key),
            `${name} emitted undocumented top-level key "${key}" — the harness strips it. ` +
              `Route through hooks/lib/emit.mjs (emitUser/emitModel/emitBoth).`
          );
        }
      }
    });
  }
});

// ---------------------------------------------------------------------------
// C. Allowlist: hookSpecificOutput.hookEventName must be harness-valid
// ---------------------------------------------------------------------------
// hookSpecificOutput.hookEventName must name an event that accepts a
// hookSpecificOutput block (platform-facts-2026-10.md §2.2, CLI 2.1.332,
// verified 2026-11-30: every row except the side-effect-only one) AND must
// equal the event the hook actually fired under. Suite A drives every hook
// with a fake event name ('ContractTest') and only whitelists TOP-LEVEL keys —
// which is exactly how the PostCompact bug shipped green. This section closes
// that gap: the list below is a deliberate DUPLICATE of emit.mjs's export (a
// pin — if either side changes, the set-equality test forces a conscious update).

const VALID_HOOKSPECIFIC_EVENTS = new Set([
  'PreToolUse',
  'PermissionRequest',
  'PermissionDenied',
  'PostToolUse',
  'PostToolUseFailure',
  'PostToolBatch',
  'UserPromptSubmit',
  'UserPromptExpansion',
  'Stop',
  'SubagentStop',
  'SessionStart',
  'SubagentStart',
  'PostModelSwitch',
  'PreModelSwitch',
  'Elicitation',
  'ElicitationResult',
  'MessageDisplay',
  'WorktreeCreate',
  'TaskCreated',
  'TaskCompleted',
  'TeammateIdle',
  'PreCompact',
  'ConfigChange',
  'PreSkillShellCommand',
]);

// Events whose hookSpecificOutput documents additionalContext (hooks
// reference, fetched 2026-11-30); emitModel/emitBoth degrade for the rest.
const ADDITIONAL_CONTEXT_EVENTS = new Set([
  'SessionStart', 'SubagentStart', 'PostModelSwitch', 'UserPromptSubmit',
  'UserPromptExpansion', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure',
  'PostToolBatch', 'Stop', 'SubagentStop',
]);

// Side-effect-only events (no hookSpecificOutput accepted).
const SIDE_EFFECT_ONLY_EVENTS = [
  'Setup', 'Notification', 'SessionEnd', 'PostCompact', 'InstructionsLoaded',
  'StopFailure', 'CwdChanged', 'DirectoryAdded', 'FileChanged', 'WorktreeRemove',
];

// file basename -> Set of hooks.json events it is registered under.
function registeredEventsByFile() {
  const cfg = JSON.parse(fs.readFileSync(path.join(HOOKS_DIR, 'hooks.json'), 'utf-8'));
  const map = new Map();
  for (const [event, matchers] of Object.entries(cfg.hooks || {})) {
    for (const matcher of matchers) {
      for (const h of matcher.hooks || []) {
        const m = /hooks\/([\w.-]+\.js)/.exec(h.command || '');
        if (!m) continue;
        if (!map.has(m[1])) map.set(m[1], new Set());
        map.get(m[1]).add(event);
      }
    }
  }
  return map;
}

describe('hook output contract — hookSpecificOutput allowlist (C)', () => {
  it('emit.mjs VALID_HOOKSPECIFIC_EVENTS matches the pinned harness union exactly', async () => {
    const emit = await import(path.join(HOOKS_DIR, 'lib', 'emit.mjs'));
    assert.ok(emit.VALID_HOOKSPECIFIC_EVENTS instanceof Set, 'emit.mjs must export VALID_HOOKSPECIFIC_EVENTS');
    assert.deepEqual(
      [...emit.VALID_HOOKSPECIFIC_EVENTS].sort(),
      [...VALID_HOOKSPECIFIC_EVENTS].sort(),
      'emit.mjs allowlist drifted from the pinned harness union — update BOTH deliberately'
    );
  });

  it('emit.mjs ADDITIONAL_CONTEXT_EVENTS matches the pinned subset, and emitModel gates on it', async () => {
    const emit = await import(path.join(HOOKS_DIR, 'lib', 'emit.mjs'));
    assert.deepEqual([...emit.ADDITIONAL_CONTEXT_EVENTS].sort(), [...ADDITIONAL_CONTEXT_EVENTS].sort());
    for (const e of ADDITIONAL_CONTEXT_EVENTS) assert.ok(VALID_HOOKSPECIFIC_EVENTS.has(e), e);
    for (const e of VALID_HOOKSPECIFIC_EVENTS) {
      const out = emit.emitModel(e, 'ctx');
      assert.equal('hookSpecificOutput' in out, ADDITIONAL_CONTEXT_EVENTS.has(e), `${e}: additionalContext only where documented`);
      const both = emit.emitBoth(e, 'msg');
      assert.equal('hookSpecificOutput' in both, ADDITIONAL_CONTEXT_EVENTS.has(e), `${e}: emitBoth`);
    }
  });

  it('allowlist + side-effect-only events cover all 34 Claude Code events, disjointly', () => {
    const all = [...VALID_HOOKSPECIFIC_EVENTS, ...SIDE_EFFECT_ONLY_EVENTS];
    assert.equal(new Set(all).size, 34);
    for (const e of SIDE_EFFECT_ONLY_EVENTS) assert.ok(!VALID_HOOKSPECIFIC_EVENTS.has(e), e);
  });

  it('emitModel degrades for every side-effect-only event', async () => {
    const emit = await import(path.join(HOOKS_DIR, 'lib', 'emit.mjs'));
    for (const e of SIDE_EFFECT_ONLY_EVENTS) {
      assert.ok(!('hookSpecificOutput' in emit.emitModel(e, 'ctx')), `${e} must degrade`);
    }
  });

  it('emitBoth degrades to systemMessage-only for a non-union event (PostCompact)', async () => {
    const emit = await import(path.join(HOOKS_DIR, 'lib', 'emit.mjs'));
    const out = emit.emitBoth('PostCompact', 'msg');
    assert.equal(out.systemMessage, 'msg');
    assert.ok(!('hookSpecificOutput' in out), 'PostCompact has no valid hookSpecificOutput variant — must degrade');
    const model = emit.emitModel('PostCompact', 'ctx');
    assert.ok(!('hookSpecificOutput' in model), 'emitModel must degrade to silent for non-union events');
    const ok = emit.emitBoth('SessionStart', 'msg');
    assert.equal(ok.hookSpecificOutput.hookEventName, 'SessionStart', 'valid events must pass through unchanged');
  });

  it('post-compact-recovery prints silent JSON under its real event (PostCompact discards systemMessage)', () => {
    const file = path.join(HOOKS_DIR, 'post-compact-recovery.js');
    const r = spawnSync('node', [file], {
      input: JSON.stringify({ session_id: 'contract-test', hook_event_name: 'PostCompact' }),
      encoding: 'utf-8',
      timeout: 15000,
      env: { ...process.env, HOME: TMP_HOME, USERPROFILE: TMP_HOME, MCP_DISABLED: '1' },
    });
    assert.equal(r.status, 0);
    const parsed = JSON.parse((r.stdout || '').trim().split('\n').filter(Boolean).pop());
    assert.ok(!('hookSpecificOutput' in parsed), 'PostCompact accepts no hookSpecificOutput');
    assert.ok(!('systemMessage' in parsed), 'PostCompact discards systemMessage; SessionStart(compact) re-orients instead');
  });

  // Runtime sweep: every handler that CAN emit hookSpecificOutput, driven under
  // each event hooks.json actually registers it for. Handlers that never touch
  // hookSpecificOutput are already covered by suite A.
  const canEmit = (file) => /emitModel|emitBoth|hookSpecificOutput/.test(fs.readFileSync(file, 'utf-8'));
  const registry = registeredEventsByFile();
  for (const file of HOOK_FILES) {
    if (!canEmit(file)) continue;
    const base = path.basename(file);
    const events = registry.get(base);
    if (!events) continue; // orchestrator-wired (not standalone-registered) — covered via orchestrator run
    for (const event of events) {
      it(`${base} under ${event}: any hookSpecificOutput uses a valid, matching hookEventName`, () => {
        const r = spawnSync('node', [file], {
          input: JSON.stringify({
            session_id: 'contract-test',
            hook_event_name: event,
            tool_name: 'Read',
            tool_input: { file_path: '/tmp/contract-test.txt' },
            prompt: 'contract-test prompt',
          }),
          encoding: 'utf-8',
          timeout: 15000,
          env: { ...process.env, HOME: TMP_HOME, USERPROFILE: TMP_HOME, MCP_DISABLED: '1', CLAUDE_SESSION_ID: 'contract-test' },
        });
        assert.equal(r.status, 0, `${base} must exit 0 under ${event}. stderr: ${r.stderr}`);
        for (const line of (r.stdout || '').trim().split('\n').filter(Boolean)) {
          let parsed;
          try { parsed = JSON.parse(line); } catch { continue; }
          if (!parsed.hookSpecificOutput) continue;
          const name = parsed.hookSpecificOutput.hookEventName;
          assert.ok(
            VALID_HOOKSPECIFIC_EVENTS.has(name),
            `${base} emitted hookSpecificOutput.hookEventName "${name}" — not in the harness union; the ENTIRE output would be rejected`
          );
          assert.equal(
            name,
            event,
            `${base} emitted hookEventName "${name}" while firing under ${event} — the harness rejects mismatches`
          );
        }
      });
    }
  }
});

// ---------------------------------------------------------------------------
// B. Static: no inline status:/output: emission in any hook source
// ---------------------------------------------------------------------------

// Matches an object literal containing a `status:` or `output:` key within
// the argument of console.log(JSON.stringify({...})) / stdout.write(...).
// [^{}] keeps the match inside ONE object literal — a later, unrelated object
// with a status: key (e.g. a file-log entry) must not trip the check.
const INLINE_EMIT_RE =
  /(?:console\.log|process\.stdout\.write)\s*\(\s*JSON\.stringify\s*\(\s*\{[^{}]*\b(?:status|output)\s*:/;

describe('hook output contract — static (no inline status/output emitters)', () => {
  for (const file of HOOK_FILES) {
    const name = path.relative(HOOKS_DIR, file);

    it(`${name} has no inline status:/output: stdout emitter`, () => {
      const src = fs.readFileSync(file, 'utf-8');
      assert.ok(
        !INLINE_EMIT_RE.test(src),
        `${name} appears to stringify an object with a status:/output: key to stdout. ` +
          `Use hooks/lib/emit.mjs instead — undocumented keys never render.`
      );
    });
  }

  it('emit.mjs itself never produces status/output keys', () => {
    const src = fs.readFileSync(path.join(HOOKS_DIR, 'lib', 'emit.mjs'), 'utf-8');
    assert.ok(!/\b(?:status|output)\s*:/.test(src), 'emit.mjs must not define status/output keys');
  });
});
