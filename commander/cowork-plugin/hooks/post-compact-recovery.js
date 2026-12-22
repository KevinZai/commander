#!/usr/bin/env node
/**
 * post-compact-recovery.js
 * Hook: SessionStart (via orchestrator run() export; the CLI tail is for running it by hand and in tests)
 *
 * Reads this session's live record (sessions/active-session-<session_id>.json,
 * hooks/lib/active-session.mjs) and session-state.json.
 * On the SessionStart(compact) path it returns an orientation message so the
 * model and the user know the session came back from compaction; the
 * orchestrator's mergeResponses() mirrors it into the SessionStart
 * additionalContext. Keep output ≤3 lines to avoid wasting tokens.
 *
 * Not registered on PostCompact (CC-2241): Claude Code discards a PostCompact
 * hook's `systemMessage` and `continue`, and the event accepts no
 * hookSpecificOutput (code.claude.com/docs/en/hooks#postcompact, fetched
 * 2026-11-30), so nothing printed there reaches the user or the model.
 * SessionStart fires with source "compact" after every compaction and carries
 * the re-orientation instead.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stateDir } from '../lib/lane-state.js';
import { emitUser } from './lib/emit.mjs';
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
  // print "Context compacted" (#209).
  const input = _input && typeof _input === 'object' ? _input : {};
  if (input.source !== 'compact') {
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
