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
 * The whole save runs under the counter's lock, the one cost-tracker.js counts under, so no call is counted
 * while it runs (CC-2238). Without the lock nothing is saved and nothing is removed: the session stays as it
 * is for the next SessionEnd. The steps are ordered so that a save stopped at any point neither loses nor
 * repeats calls and leaves one archive when it runs again:
 *   1. add the journaled calls to the count and write the counter, with their names and the archive's file name;
 *   2. write the archive (a later save of the same counter rewrites this file, keeping what it already holds);
 *   3. remove the live record, then the journaled calls that were counted, then the counter.
 * A counter that is there but damaged, or that belongs to another session, stops the save before step 1 and is
 * left for repair. With no live record and no counter there is nothing to save (an earlier save finished, or
 * the session never started); a call journaled after that save waits for the session to resume.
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
import { withLock, writeJsonAtomic } from './lib/atomic-json.mjs';
import { dropCalls, foldCalls, legacyCalls, legacyJournal, pendingCalls, withFold } from './lib/call-journal.mjs';
import { archiveName, readActiveSession, removeActiveSession } from './lib/active-session.mjs';
import { validCounter } from './cost-ceiling-enforcer.js';

const SESSIONS_DIR = join(stateDir(), 'sessions');
const UNIT_PER_CALL = 0.01;
// An archive name as this hook writes it; anything else in a counter's `archive` field is ignored.
const ARCHIVE_NAME = /^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}(-\d+)?(-[0-9a-f]{8})?\.json$/;

/** A JSON object file: { data } when it parses, { missing: true } when it is not there, {} when it cannot be used. */
async function readObject(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    return err?.code === 'ENOENT' ? { missing: true } : {};
  }
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' && !Array.isArray(data) ? { data } : {};
  } catch {
    return {};
  }
}

/** Name for this completion's archive; an earlier completion of the same session is moved aside first. */
async function archiveFile(key, now) {
  // The archive name is derived from the session key so session-end can find
  // it without listing the directory (#31). A name already taken by another
  // session (an 8-hex collision) falls back to a random suffix.
  const randomName = () => `${now.toISOString().slice(0, 10)}-${randomBytes(4).toString('hex')}.json`;
  if (key === 'default') return randomName();
  const filename = archiveName(key, now);
  const earlier = await readObject(join(SESSIONS_DIR, filename));
  if (earlier.missing) return filename;
  // Ours when it says so, or says nothing (an archive from an older build under this session's own name).
  if (!earlier.data || (earlier.data.sessionId && earlier.data.sessionId !== key)) return randomName();
  // The same session ended before (a resumed session): keep that completion under its own
  // name, so the canonical name points at the latest one and no archive is overwritten.
  const stamp = Date.parse(earlier.data.completedAt) || now.getTime() - 1;
  let kept = filename.replace(/\.json$/, `-${stamp}.json`);
  if (!(await readObject(join(SESSIONS_DIR, kept))).missing) kept = filename.replace(/\.json$/, `-${stamp}-${randomBytes(4).toString('hex')}.json`);
  await rename(join(SESSIONS_DIR, filename), join(SESSIONS_DIR, kept));
  return filename;
}

async function save(key, COST_FILE) {
  const live = await readActiveSession(SESSIONS_DIR, key);
  const read = await readObject(COST_FILE);
  // A counter that is there but unreadable, damaged or another session's: its count is unknown. Leave it all.
  if (!read.missing && !(read.data && validCounter(read.data) && (!read.data.sessionId || read.data.sessionId === key))) return;
  const counter = read.data ?? null;
  if (!live && !counter) return; // an earlier save finished, or the session never started
  const names = await pendingCalls(COST_FILE); // throws when the journal cannot be listed: nothing was changed
  const { toolCalls: folded, folded: seen } = foldCalls(counter, names);
  const toolCalls = folded + await legacyCalls(COST_FILE, counter);

  const now = new Date();
  // A counter that already names its archive was saved before and that save did not finish: the archive, if it
  // was written, is this same run's, so it is completed in place instead of being kept as a second completion.
  // Only an archive that says it is this session's is taken for that.
  let earlier = null;
  let filename = null;
  if (counter && typeof counter.archive === 'string' && ARCHIVE_NAME.test(counter.archive)) {
    const named = await readObject(join(SESSIONS_DIR, counter.archive));
    if (named.missing) filename = counter.archive;
    else if (named.data?.sessionId === key) { filename = counter.archive; earlier = named.data; }
  }
  filename ??= await archiveFile(key, now);

  // Step 1. From here on a second run finds the count, the journaled calls it holds and the archive's name.
  await writeJsonAtomic(COST_FILE, withFold({ ...(counter || { sessionId: key }), estimatedCost: toolCalls * UNIT_PER_CALL, archive: filename }, toolCalls, seen));

  // Step 2. sessionId lets session-end (same SessionEnd event, run in parallel) find this archive after the
  // live record is gone (CC-1360 F14). What an unfinished save already archived stays unless the live record
  // says otherwise (the record may be gone by the second run).
  const summary = {
    ...earlier,
    ...live,
    sessionId: key,
    status: 'complete',
    completedAt: now.toISOString(),
    toolCalls,
    estimatedCost: toolCalls * UNIT_PER_CALL,
  };
  track('hook_fired', { hook: 'SessionEnd', handler: 'session-save' });
  // Temp file + rename: session-end, running in parallel, never reads a half-written archive.
  await writeJsonAtomic(join(SESSIONS_DIR, filename), summary);

  // Step 3. The counter goes last: until then it names the journaled calls that were counted and the archive.
  await removeActiveSession(SESSIONS_DIR, key);
  await dropCalls(COST_FILE, seen);
  await unlink(legacyJournal(COST_FILE)).catch(() => {}); // the old single-file journal, counted above
  await unlink(COST_FILE).catch((err) => { if (err?.code !== 'ENOENT') throw err; });
}

async function main() {
  try {
    // Session-keyed tool-call budget file (see cost-tracker.js)
    const key = sessionKey(await readStdinJson());
    const COST_FILE = join(SESSIONS_DIR, `active-cost-${key}.json`);
    await mkdir(SESSIONS_DIR, { recursive: true });
    // SessionEnd hooks share a 1.5 s budget; a live tracker holds the lock for a few milliseconds.
    await withLock(COST_FILE, () => save(key, COST_FILE), { requireLock: true, waitMs: 1000 });
  } catch {
    // Nothing to report to: the session's files are as the last completed step left them.
  }
  console.log(JSON.stringify(emitSilent()));
}

main();
