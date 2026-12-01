#!/usr/bin/env node
/**
 * post-compact-recovery.js
 * Hook: PostCompact (standalone CLI) + SessionStart (via orchestrator run() export)
 *
 * Dual-mode: exports run({input,env,cwd}) for the SessionStart orchestrator,
 * and runs standalone via CLI tail when invoked directly (PostCompact hook).
 *
 * Reads this session's live record (sessions/active-session-<session_id>.json,
 * hooks/lib/active-session.mjs) and session-state.json.
 * On the SessionStart(compact) path it returns an orientation message so the
 * model and the user know the session came back from compaction; the
 * orchestrator's mergeResponses() mirrors it into the SessionStart
 * additionalContext. Always exits 0. Keep output ≤3 lines to avoid wasting tokens.
 *
 * The standalone PostCompact path prints silent JSON only. Claude Code discards
 * a PostCompact hook's `systemMessage` and `continue`, and PostCompact accepts
 * no hookSpecificOutput (code.claude.com/docs/en/hooks#postcompact, fetched
 * 2026-11-30), so nothing this path could print reaches the user or the model.
 * SessionStart fires with source "compact" after every compaction and carries
 * the re-orientation instead.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stateDir } from '../lib/lane-state.js';
import { fileURLToPath } from 'node:url';
import { emitUser, emitSilent } from './lib/emit.mjs';
import { sessionKey } from './lib/session-key.mjs';
import { readActiveSession } from './lib/active-session.mjs';

/**
 * Pure-function entry for orchestrator (CC-414).
 * Returns the JSON output object instead of writing to stdout.
 */
export async function run({ input: _input, env = process.env, cwd: _cwd } = {}) {
  // On the SessionStart path the orchestrator passes the SessionStart payload,
  // whose `source` is startup | resume | clear | compact. Only `compact` means
  // we are actually coming back from a compaction; a fresh startup must not
  // print "Context compacted" (#209). The standalone PostCompact hook has no
  // SessionStart source, so it always emits.
  const input = _input && typeof _input === 'object' ? _input : {};
  // PostCompact discards systemMessage (see header): stay silent there.
  if (input.hook_event_name === 'PostCompact') return emitSilent();
  const isSessionStart = input.hook_event_name === 'SessionStart' || typeof input.source === 'string';
  if (isSessionStart && input.source !== 'compact') {
    return { continue: true, suppressOutput: true };
  }
  const cccDir = stateDir(env);
  const stateFile = join(cccDir, 'session-state.json');
  try {
    let sessionInfo = '';
    try {
      const session = await readActiveSession(join(cccDir, 'sessions'), sessionKey(input));
      if (!session) throw new Error('no live record for this session');
      const cost = session.estimatedCost ? ` | cost so far: $${session.estimatedCost.toFixed(2)}` : '';
      const mode = session.activeMode ? ` | mode: ${session.activeMode}` : '';
      const skill = session.activeSkill ? ` | skill: ${session.activeSkill}` : '';
      sessionInfo = `tier: ${session.tier || 'free'}${cost}${mode}${skill}`;
    } catch {
      sessionInfo = 'session state unavailable';
    }
    let stateInfo = '';
    try {
      const state = JSON.parse(await readFile(stateFile, 'utf8'));
      const parts = [];
      if (state.activeMode) parts.push(`mode=${state.activeMode}`);
      if (state.lastAgent) parts.push(`lastAgent=${state.lastAgent}`);
      if (state.activeSkill) parts.push(`skill=${state.activeSkill}`);
      if (parts.length) stateInfo = ` [${parts.join(', ')}]`;
    } catch {}
    return emitUser(`CCC: Context compacted — re-orienting. ${sessionInfo}${stateInfo}`);
  } catch {
    return { continue: true };
  }
}

// CLI tail — only runs when invoked directly, NOT on import (critical: prevents
// stdin hang when the orchestrator dynamically imports this module).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  (async () => {
    const chunks = []; for await (const c of process.stdin) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    let input = {}; try { if (raw) input = JSON.parse(raw); } catch {}
    let res; try { res = await run({ input, env: process.env, cwd: process.cwd() }); }
    catch { res = { continue: true, suppressOutput: true }; }
    process.stdout.write(JSON.stringify(res || { continue: true }) + '\n');
  })();
}
