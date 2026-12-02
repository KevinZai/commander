#!/usr/bin/env node
/**
 * session-save.js
 * Hook: SessionEnd (runs in parallel with session-end.js)
 *
 * Archives THIS session's live record (sessions/active-session-<key>.json) as
 * sessions/<date>-<h8>.json with the tool-call count, then removes the live
 * record and the session's cost counter and call journal. Records are keyed by the stdin
 * session_id, and cleanup touches only files that belong to this session
 * (hooks/lib/active-session.mjs, Codex audit #25).
 *
 * The count is read, archived and cleared under the counter's lock, the one cost-tracker.js counts under, so
 * no call is counted while the save runs (CC-2238). The steps are ordered so that a save stopped at any point
 * neither loses nor repeats calls when the session is resumed and saved again:
 *   1. fold the journal into the counter and write the counter with the archive's file name;
 *   2. seal the journal (calls that landed before the seal are added to the count);
 *   3. write the archive: a later save of the same counter rewrites this file instead of adding a second one;
 *   4. remove the live record, the counter, then the sealed journal (a new counter starts after the seal).
 * If the lock cannot be had (a hung writer), the save still runs, unlocked.
 *
 * Prints only silent JSON: Claude Code discards a SessionEnd hook's `systemMessage`
 * (docs/reference/platform-facts-2026-10.md §2.2), so the count is reported by the archive, not by a message.
 */
import { track } from '../lib/telemetry.mjs';
import { emitSilent } from './lib/emit.mjs';
import { readStdinJson, sessionKey } from './lib/session-key.mjs';
import { readFile, mkdir, unlink, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { stateDir } from '../lib/lane-state.js';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { withLock, writeJsonAtomic } from './lib/atomic-json.mjs';
import { foldCalls, readJournal, removeSealedJournal, sealJournal } from './lib/call-journal.mjs';
import { archiveName, readActiveSession, removeActiveSession } from './lib/active-session.mjs';
import { validCounter } from './cost-ceiling-enforcer.js';

const SESSIONS_DIR = join(stateDir(), 'sessions');
const UNIT_PER_CALL = 0.01;
// An archive name as this hook writes it; anything else in a counter's `archive` field is ignored.
const ARCHIVE_NAME = /^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}(-\d+)?(-[0-9a-f]{8})?\.json$/;

async function readOwnedJson(file, key) {
  try {
    const data = JSON.parse(await readFile(file, 'utf8'));
    if (data && typeof data === 'object' && (!data.sessionId || data.sessionId === key)) return data;
  } catch {}
  return null;
}

/** Name for this completion's archive; an earlier completion of the same session is moved aside first. */
async function archiveFile(key, now) {
  // The archive name is derived from the session key so session-end can find
  // it without listing the directory (#31). A name already taken by another
  // session (an 8-hex collision) falls back to a random suffix.
  const randomName = () => `${now.toISOString().slice(0, 10)}-${randomBytes(4).toString('hex')}.json`;
  if (key === 'default') return randomName();
  const filename = archiveName(key, now);
  if (!existsSync(join(SESSIONS_DIR, filename))) return filename;
  const earlier = await readOwnedJson(join(SESSIONS_DIR, filename), key);
  if (!earlier) return randomName();
  // The same session ended before today (a resumed session): keep that completion under its own
  // name, so the canonical name points at the latest one and no archive is overwritten.
  const stamp = Date.parse(earlier.completedAt) || now.getTime() - 1;
  let kept = filename.replace(/\.json$/, `-${stamp}.json`);
  if (existsSync(join(SESSIONS_DIR, kept))) kept = filename.replace(/\.json$/, `-${stamp}-${randomBytes(4).toString('hex')}.json`);
  await rename(join(SESSIONS_DIR, filename), join(SESSIONS_DIR, kept));
  return filename;
}

async function save(key, COST_FILE) {
  const session = (await readActiveSession(SESSIONS_DIR, key)) || {};
  const owned = await readOwnedJson(COST_FILE, key);
  const counter = validCounter(owned) ? owned : null;
  // Calls journaled but not yet folded into the counter (they missed its lock) still count (CC-2223). A
  // journal that cannot be read is left in place and not counted.
  const journal = await readJournal(COST_FILE).catch(() => null);
  let { toolCalls, journaled } = foldCalls(counter, journal ?? Buffer.alloc(0));

  const now = new Date();
  // A counter that already names its archive was saved before and that save did not finish: the archive, if
  // it was written, is this same run's, so it is rewritten rather than kept as a second completion.
  const named = counter && ARCHIVE_NAME.test(String(counter.archive)) ? counter.archive : null;
  const reuse = named && (!existsSync(join(SESSIONS_DIR, named)) || await readOwnedJson(join(SESSIONS_DIR, named), key));
  const filename = reuse ? named : await archiveFile(key, now);

  const state = () => ({ ...(counter || { sessionId: key }), toolCalls, journaled, estimatedCost: toolCalls * UNIT_PER_CALL, archive: filename });
  if (counter || toolCalls > 0) await writeJsonAtomic(COST_FILE, state());
  const sealed = journal ? await sealJournal(COST_FILE).catch(() => null) : null;
  if (sealed && sealed.length - 1 > journaled) {
    // Calls that missed the lock between the read above and the seal.
    ({ toolCalls, journaled } = foldCalls({ toolCalls, journaled }, sealed, sealed.length - 1));
    await writeJsonAtomic(COST_FILE, state());
  }

  // sessionId lets session-end (same SessionEnd event, run in parallel) find
  // this archive after the live record is gone (CC-1360 F14).
  const summary = {
    ...session,
    sessionId: key,
    status: 'complete',
    completedAt: now.toISOString(),
    toolCalls,
    estimatedCost: toolCalls * UNIT_PER_CALL,
  };
  track('hook_fired', { hook: 'SessionEnd', handler: 'session-save' });
  // Temp file + rename: session-end, running in parallel, never reads a half-written archive.
  await writeJsonAtomic(join(SESSIONS_DIR, filename), summary);

  await removeActiveSession(SESSIONS_DIR, key);
  // The counter goes before the journal: a journal left behind is sealed, so a new counter skips what it held.
  try { await unlink(COST_FILE); } catch {}
  if (sealed) await removeSealedJournal(COST_FILE, sealed.length);
}

async function main() {
  try {
    // Session-keyed tool-call budget file (see cost-tracker.js)
    const key = sessionKey(await readStdinJson());
    const COST_FILE = join(SESSIONS_DIR, `active-cost-${key}.json`);
    await mkdir(SESSIONS_DIR, { recursive: true });
    // SessionEnd hooks share a 1.5 s budget; a live tracker holds the lock for a few milliseconds.
    await withLock(COST_FILE, () => save(key, COST_FILE), { waitMs: 400 });
    console.log(JSON.stringify(emitSilent()));
  } catch {
    console.log(JSON.stringify({ continue: true, suppressOutput: true }));
  }
}

main();
