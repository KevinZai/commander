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
 * with a temp-file rename (lib/atomic-json.mjs, Codex audit #26): each call
 * adds exactly one and learns its own number, which the ceiling enforcer then
 * judges it by. When a ceiling is configured, the first call that reaches it is
 * marked in that same write (`ceilingWarnedCall`): it gets the warning and
 * later calls are blocked, whatever order they reach the enforcer in. A call
 * whose update does not commit (no lock in time, a failed read or write) is
 * journaled instead and counted by the next update that commits
 * (lib/call-journal.mjs, CC-2223, CC-2238).
 */
import { track } from '../lib/telemetry.mjs';
import { emitUser, emitSilent } from './lib/emit.mjs';
import { readStdinJson, sessionKey } from './lib/session-key.mjs';
import { join } from 'node:path';
import { stateDir } from '../lib/lane-state.js';
import { updateJson } from './lib/atomic-json.mjs';
import { dropCalls, foldCalls, journalCall, legacyCalls, noteCount, pendingCalls, withFold } from './lib/call-journal.mjs';
import { isMainModule } from './lib/code-mode.mjs';
import { resolveCeiling, validCounter } from './cost-ceiling-enforcer.js';

const SESSIONS_DIR = join(stateDir(), 'sessions');

// Budget-unit conversion: 1 tool call == $0.01 budget unit. NOT real dollars.
const UNIT_PER_CALL = 0.01;
const ALERT_CALLS = 1000;  // "~$10"
const WARN_CALLS = 700;    // "~$7"

export async function run(input = {}) {
  let out = { continue: true, suppressOutput: true };
  try {
    const SESSION_KEY = sessionKey(input);
    const COST_FILE = join(SESSIONS_DIR, `active-cost-${SESSION_KEY}.json`);
    // The ceiling the enforcer will apply, so the crossing call can be marked in the write that counts it. An
    // override or a ceiling that cannot be read marks nothing; the enforcer deals with both itself.
    let ceiling = 0;
    if (process.env.CCC_COST_OVERRIDE !== '1') {
      try { ({ ceiling } = await resolveCeiling()); } catch {}
    }
    let costData;
    try {
      ({ value: costData } = await updateJson(COST_FILE, async (current) => {
        // A damaged counter is an error, never a reset: a ceiling must not read an over-budget session as new.
        if (!validCounter(current)) throw Object.assign(new Error('tool-call counter is damaged'), { code: 'EDAMAGED' });
        // Earlier calls that were journaled, then this one.
        const { toolCalls: before, folded } = foldCalls(current, await pendingCalls(COST_FILE));
        const toolCalls = before + await legacyCalls(COST_FILE, current) + 1;
        const next = withFold({ ...current, estimatedCost: toolCalls * UNIT_PER_CALL }, toolCalls, folded);
        if (ceiling && !next.ceilingWarnedAt && next.estimatedCost >= ceiling) {
          next.ceilingWarnedAt = new Date().toISOString();
          next.ceilingWarnedCall = toolCalls;
        }
        return next;
      }, {
        // Only a missing counter starts at zero; a corrupt one or a lock that cannot be had is an error, so a
        // configured ceiling never reads a reset or unlocked count.
        fallback: () => ({ toolCalls: 0, estimatedCost: 0, sessionId: SESSION_KEY, startedAt: new Date().toISOString() }),
        strict: true, requireLock: true, waitMs: 1000,
      }));
    } catch (err) {
      // updateJson throws only before its write lands, so this call is in no counter: journal it for the next
      // update that commits. If that fails too, the error says so. A damaged counter is the exception: its
      // count is unknown until someone repairs or removes it, and journaling every call meanwhile would only
      // pile up files.
      if (err?.code === 'EDAMAGED' || err instanceof SyntaxError) throw err;
      try {
        await journalCall(COST_FILE);
      } catch (journalErr) {
        throw new Error(`tool call not counted (${err?.code || err?.message}) and not journaled (${journalErr?.code || journalErr?.message})`, { cause: err });
      }
      throw err;
    }
    noteCount(SESSION_KEY, costData);
    // The journaled calls just counted are named in the counter, so deleting them can wait and may fail.
    if (costData.folded) await dropCalls(COST_FILE, costData.folded).catch(() => {});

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

// Standalone entry (hooks.json may still call this file directly); the PreToolUse dispatcher imports run() instead.
if (isMainModule(import.meta.url)) {
  readStdinJson().then(run).catch(() => ({ continue: true })).then((out) => {
    process.stdout.write(JSON.stringify(out) + '\n');
  });
}
