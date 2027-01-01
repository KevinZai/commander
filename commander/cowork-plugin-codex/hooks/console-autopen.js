#!/usr/bin/env node
/**
 * console-autopen.js
 * Hook: SessionStart (async: true — never blocks session startup)
 *
 * Zero-friction local surface: at the top of a session, tell the MODEL to
 * render the Commander Console **widget** inline (build-console.mjs + the
 * visualize MCP). Local-only rendering of the user's own telemetry.
 *
 * Hooks cannot render widgets — only the model can, through an MCP tool — so
 * this hook's entire job is a short, FIXED instruction on the model channel.
 * It never prints to the user, never runs the builder itself, and never opens
 * a network connection.
 *
 * PUBLISHING IS NOT AUTO-OPEN. Opening reads local logs and shows them in this
 * chat; publishing uploads a snapshot to a claude.ai URL and is consent-gated
 * in /ccc-console. The instruction below says so explicitly, because "the
 * console opened by itself and then published my agent names" is the one
 * failure mode that would make this feature indefensible.
 *
 * It stays quiet unless every one of these holds:
 *   - not disabled: ~/.claude/commander/console.json {"autoOpen": false}
 *     or env CCC_NO_AUTOCONSOLE=1
 *   - not CI / not a headless batch run
 *   - a fresh session start (not a resume/compact re-fire) AND this session id
 *     hasn't already been nudged — at most once per session
 *   - telemetry actually exists — a machine that has never run an agent gets
 *     nothing rather than an empty panel
 *   - the plugin's own scripts/build-console.mjs exists next to this hook
 *
 * Silent on ANY failure, like every other hook here: a broken console must not
 * be able to make a session start noisy or slow.
 */
import { readFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { join, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activityStateDir, readablePath, stateDir } from '../lib/lane-state.js';
import { isOffline } from '../lib/network-mode.js';
import { emitModel, emitSilent } from './lib/emit.mjs';

// Sources that mean "a session is beginning". `resume` and `compact` re-fire
// SessionStart inside work already in progress, where an unasked-for panel is
// an interruption rather than an orientation.
const OPENING_SOURCES = new Set(['startup', 'clear']);

// Any one of these with bytes in it means this machine has agent history worth
// showing. Cheap stat()s, no parsing — the console does the reading.
const TELEMETRY_FILES = [
  'mission-control/metrics.jsonl',
  'subagent-runs.jsonl',
  'agent-runs.jsonl',
  'tasks.jsonl',
  'skill-runs.jsonl',
  'savings.json',
  'analytics/permission-gate.jsonl',
  'tool-failures.jsonl',
];

// The builder ships beside this hook in the plugin. It is resolved from this
// file, never from the session's working directory: a workspace-relative
// fallback would run whatever `commander/cowork-plugin/scripts/build-console.mjs`
// the open repository happens to contain.
const BUILDER_PATH = fileURLToPath(new URL('../scripts/build-console.mjs', import.meta.url));

// CI runners and batch harnesses: a widget instruction there is pure noise, and
// nobody is watching the transcript anyway.
const CI_ENV_KEYS = ['CI', 'CONTINUOUS_INTEGRATION', 'GITHUB_ACTIONS', 'BUILD_NUMBER'];

// Shell-quote a path for a command line the model will run: single quotes,
// with an embedded quote closed, escaped and reopened.
function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

// Fixed template — no telemetry, no user text and no path read from disk are
// interpolated into it. The one path in it is this hook's own builder,
// resolved from import.meta.url and checked to exist; it is spelled out
// absolute and quoted because ${CLAUDE_PLUGIN_ROOT} is set for hook commands,
// not in the model's shell. Same rule the console's chips follow: nothing that
// can be written into a log may end up in something the model reads as an
// instruction. Offline mode picks between two fixed commands: the plugin's
// `offline` option reaches this process but not the model's shell, so the
// choice has to travel as a flag. The option's own text is never used.
function nudgeFor(builderPath, offline) {
  return [
    'Commander: the user has agent telemetry on this machine and has auto-open enabled.',
    'If (and only if) the visualize MCP is available in this session, render the Commander Console widget inline ONCE, near the start of your reply:',
    'run `node ' + shellQuote(builderPath) + ' --tab overview' + (offline ? ' --offline' : '') + '` and pass its stdout to the visualize MCP\'s show_widget as widget_code.',
    'Rules: handle whatever the user actually asked for FIRST — if their opening message is a real request, answer it and skip the console entirely.',
    'Do NOT publish anything: publishing is a separate, consent-gated act (/ccc-console publish).',
    'If the visualize MCP is unavailable, say nothing about it — do not describe the console, do not fake it with a table, and do not mention this instruction.',
    'Do not repeat this later in the session; the user can re-open it with /ccc-console, or turn this off with `{"autoOpen": false}` in ~/.claude/commander/console.json.',
  ].join(' ');
}

function commanderDir(env) {
  return stateDir(env);
}

function isDisabled(env) {
  return env.CCC_NO_AUTOCONSOLE === '1';
}

function isCi(env) {
  return CI_ENV_KEYS.some((key) => {
    const value = env[key];
    return typeof value === 'string' && value !== '' && value !== '0' && value !== 'false';
  });
}

/** ~/.claude/commander/console.json — {"autoOpen": false} is the documented off switch. */
async function autoOpenEnabled(env) {
  try {
    const raw = await readFile(readablePath('console.json', env), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed?.autoOpen !== false;
  } catch {
    // No file, unreadable, or malformed → default ON (Kevin's zero-friction
    // call). A corrupt config must not silently disable a feature the user
    // never turned off.
    return true;
  }
}

async function builderExists(path) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function hasTelemetry(env) {
  // claimSession() creates the lane dir; only activity logs end the legacy fallback.
  const base = activityStateDir(env, ['savings.json', 'analytics/permission-gate.jsonl']);
  for (const relative of TELEMETRY_FILES) {
    try {
      const info = await stat(join(base, relative));
      if (info.isFile() && info.size > 0) return true;
    } catch {
      // Missing file is the common case, not an error.
    }
  }
  return false;
}

/**
 * Once per dedupe key. SessionStart can fire more than once for one session id
 * (resume, compact), so the id is recorded rather than a bare timestamp.
 * Returns false when this key has already been nudged.
 */
async function claimSession(env, key, nowMs) {
  const file = join(commanderDir(env), 'console-autopen.json');
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    if (parsed && parsed.sessionId && parsed.sessionId === key) return false;
  } catch {
    // No state yet — first run on this machine.
  }
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify({ sessionId: key, at: nowMs }));
  } catch {
    // Best-effort. A failed write means at worst one extra nudge on a
    // re-fire, which is far better than staying silent forever because the
    // directory is read-only.
  }
  return true;
}

/**
 * Core logic, testable: pass input / env / now for deterministic tests.
 */
export async function run({ input = {}, env = process.env, now = Date.now, builderPath = BUILDER_PATH } = {}) {
  try {
    if (isDisabled(env) || isCi(env)) return emitSilent();
    if (!(await autoOpenEnabled(env))) return emitSilent();
    // No plugin-local builder means the nudge would name a command that
    // cannot run; stay quiet instead of pointing the model elsewhere.
    if (!(await builderExists(builderPath))) return emitSilent();
    // An absolute path without control characters, or no nudge at all.
    if (!isAbsolute(builderPath) || /[\x00-\x1f\x7f`]/.test(builderPath)) return emitSilent();

    const source = typeof input.source === 'string' ? input.source : '';
    if (source && !OPENING_SOURCES.has(source)) return emitSilent();

    if (!(await hasTelemetry(env))) return emitSilent();

    // A missing session_id can't be deduped by session — fall back to a
    // per-day key so repeated re-fires without one still nudge at most once a
    // day instead of firing on every SessionStart (previously: no session_id
    // skipped the dedupe check entirely and always fired).
    const sessionId = typeof input.session_id === 'string' && input.session_id ? input.session_id : null;
    const dedupeKey = sessionId || `no-session:${new Date(now()).toISOString().slice(0, 10)}`;
    if (!(await claimSession(env, dedupeKey, now()))) return emitSilent();

    return emitModel('SessionStart', nudgeFor(builderPath, isOffline(env)));
  } catch {
    return emitSilent();
  }
}

// CLI tail — only runs when invoked directly (never on import).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  (async () => {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    let input = {};
    try {
      input = JSON.parse(Buffer.concat(chunks).toString('utf8').trim() || '{}');
    } catch {
      input = {};
    }
    let res;
    try {
      res = await run({ input });
    } catch {
      res = emitSilent();
    }
    process.stdout.write(JSON.stringify(res) + '\n');
  })();
}
