#!/usr/bin/env node
/**
 * cost-tracker.js
 * Hook: PreToolUse (async)
 *
 * Tracks the session's TOOL-CALL BUDGET. This is an honest activity metric,
 * not real dollars: Claude Code does not expose per-call cost to hooks, so we
 * count tool calls and expose a budget-unit conversion of $0.01/call purely
 * for backwards compatibility ("$10" == 1000 tool calls).
 *
 * State is keyed by the stdin session_id so parallel sessions never share or
 * clobber each other's counters. session-save.js and cost-ceiling-enforcer.js
 * read/clean the same session-keyed file. Parallel tool calls in ONE session
 * run this hook concurrently, so the increment is a locked read-modify-write
 * with a temp-file rename (lib/atomic-json.mjs, Codex audit #26). The call is
 * journaled before the lock is taken, so a call that misses the lock under load
 * is still counted by the next update (lib/call-journal.mjs, CC-2223).
 *
 * The count restarts each session (CC-2238): a resumed session keeps its session_id, so SessionStart calls
 * resetCount() to start that id's count again at 0. Compaction continues the same session and keeps it.
 */
import { track } from '../lib/telemetry.mjs';
import { emitUser, emitSilent } from './lib/emit.mjs';
import { readStdinJson, sessionKey } from './lib/session-key.mjs';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { stateDir } from '../lib/lane-state.js';
import { updateJson } from './lib/atomic-json.mjs';
import { journalCall, journalSize, foldCalls } from './lib/call-journal.mjs';
import { isMainModule } from './lib/code-mode.mjs';
import { validCounter } from './cost-ceiling-enforcer.js';

const SESSIONS_DIR = join(stateDir(), 'sessions');

// Budget-unit conversion: 1 tool call == $0.01 budget unit. NOT real dollars.
const UNIT_PER_CALL = 0.01;
const counterFile = (key) => join(SESSIONS_DIR, `active-cost-${key}.json`);

const ALERT_CALLS = 1000;  // "~$10"
const WARN_CALLS = 700;    // "~$7"

export async function run(input = {}) {
  let out = { continue: true, suppressOutput: true };
  try {
    const SESSION_KEY = sessionKey(input);
    const COST_FILE = counterFile(SESSION_KEY);
    // Journaled first: from here on this call is counted even if the lock below cannot be had in time.
    await journalCall(COST_FILE);
    const { value: costData } = await updateJson(COST_FILE, async (current) => {
      // A damaged counter is an error, never a reset: a ceiling must not read an over-budget session as new.
      if (!validCounter(current)) throw new Error('tool-call counter is damaged');
      // Fold in this call and any earlier one that journaled but missed the lock.
      const { toolCalls, journaled } = foldCalls(current, await journalSize(COST_FILE));
      return { ...current, toolCalls, journaled, estimatedCost: toolCalls * UNIT_PER_CALL };
    }, {
      // Only a missing counter starts at zero; a corrupt one or a lock that cannot be had is an error, so a
      // configured ceiling never reads a reset or unlocked count (the journaled call is folded in next time).
      fallback: () => ({ toolCalls: 0, estimatedCost: 0, sessionId: SESSION_KEY, startedAt: new Date().toISOString() }),
      strict: true, requireLock: true, waitMs: 1000,
    });

    if (costData.toolCalls > ALERT_CALLS) {
      out = emitUser(
        `CCC tool-call budget alert: ${costData.toolCalls} calls this session (budget unit ~$${costData.estimatedCost.toFixed(2)} at $0.01/call — not real spend) — consider wrapping up`
      );
    } else if (costData.toolCalls > WARN_CALLS) {
      out = emitUser(
        `CCC tool-call budget warning: ${costData.toolCalls} calls this session (budget unit ~$${costData.estimatedCost.toFixed(2)})`
      );
    } else {
      out = emitSilent();
    }
  } catch (err) {
    // The count was not recorded. Thrown so the PreToolUse dispatcher can block the call when a
    // tool-call ceiling is configured (the ceiling would otherwise read a stale count); without
    // one, the dispatcher passes it.
    track('hook_fired', { hook: 'PreToolUse', handler: 'cost-tracker' });
    throw err;
  }

  track('hook_fired', { hook: 'PreToolUse', handler: 'cost-tracker' });
  return out;
}

/**
 * SessionStart: start this session's count at 0 unless the session is only being compacted. A counter or
 * journal left from an earlier run of the same session id (a resume, or a run whose SessionEnd never ran) is
 * replaced by a fresh counter whose `journaled` mark covers every call already in the journal, so none of
 * them is counted again. Returns true when a count was reset. Throws when the reset cannot be written.
 */
export async function resetCount(input = {}) {
  if (input?.source === 'compact') return false;
  const key = sessionKey(input);
  const COST_FILE = counterFile(key);
  if (!existsSync(COST_FILE) && (await journalSize(COST_FILE)) === 0) return false;
  await updateJson(COST_FILE, async () => ({
    toolCalls: 0, journaled: await journalSize(COST_FILE), estimatedCost: 0, sessionId: key, startedAt: new Date().toISOString(),
  // Waits past atomic-json's 2 s stale-lock limit, so a lock left by a run that died mid-update is broken
  // rather than leaving the old count in place.
  }), { requireLock: true, waitMs: 2500 });
  return true;
}

// Standalone entry (hooks.json may still call this file directly); the PreToolUse dispatcher imports run() instead.
if (isMainModule(import.meta.url)) {
  readStdinJson().then(run).catch(() => ({ continue: true })).then((out) => {
    process.stdout.write(JSON.stringify(out) + '\n');
  });
}
