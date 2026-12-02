/**
 * call-journal.mjs — the record of tool calls that could not be counted in the counter file (CC-2223, CC-2238).
 *
 * The counter (`active-cost-<session>.json`) is updated under a lock (lib/atomic-json.mjs), one call at a time,
 * so each call learns its own number. A call whose update does not commit (no lock in time, a failed read or
 * write) creates one empty file with a unique name in `active-cost-<session>.calls.d/` instead. Creating a file
 * needs no lock and cannot collide with or overwrite another call's.
 *
 * The next update that commits adds the files it has not counted to `toolCalls` and lists every file it saw as
 * `folded`, in the same atomic write; then the files are deleted. A file named in `folded` is never counted
 * again, so a process stopped between the write and the delete repeats nothing, and a file is deleted only by
 * name after it was counted, so one created meanwhile is never lost: it waits for the next update. At session
 * end session-save.js does the same fold, archives, deletes the files it counted and only then the counter.
 *
 * Before this layout the journal was one append-only file, `active-cost-<session>.calls`, and the counter's
 * `journaled` field held how many of its bytes were counted. A counter that still has `journaled` gets the rest
 * of that file added once (legacyCalls), and the field is dropped in the same write.
 */
import { mkdir, readdir, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const base = (counterFile) => counterFile.replace(/\.json$/, '');
export const journalDir = (counterFile) => `${base(counterFile)}.calls.d`;
export const legacyJournal = (counterFile) => `${base(counterFile)}.calls`;

const ENTRY = /^[0-9a-z]+-\d+-[0-9a-f]{16}$/;

/** Record one call that was not counted in the counter. Throws when the record cannot be written. */
export async function journalCall(counterFile) {
  const dir = journalDir(counterFile);
  const name = `${Date.now().toString(36)}-${process.pid}-${randomBytes(8).toString('hex')}`;
  for (let attempt = 0; ; attempt++) {
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, name), '', { flag: 'wx' });
      return;
    } catch (err) {
      // A save that just finished removed the empty directory between the two steps: make it again, once.
      if (attempt === 0 && err?.code === 'ENOENT') continue;
      throw err;
    }
  }
}

/** Names of the journaled calls, sorted (none when there is no journal). Throws when the journal cannot be listed. */
export async function pendingCalls(counterFile) {
  try {
    return (await readdir(journalDir(counterFile))).filter((n) => ENTRY.test(n)).sort();
  } catch (err) {
    if (err?.code === 'ENOENT') return [];
    throw err;
  }
}

const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

/** The counter with every journaled call not yet in it: { toolCalls, folded } (`folded` = every name seen). */
export function foldCalls(counter, names) {
  const seen = new Set(Array.isArray(counter?.folded) ? counter.folded : []);
  return { toolCalls: count(counter?.toolCalls) + names.filter((n) => !seen.has(n)).length, folded: names };
}

/**
 * Calls in the old single-file journal that a counter with a `journaled` mark has not counted yet (0 when the
 * counter has no mark or there is no such file). Throws when the file exists but cannot be read.
 */
export async function legacyCalls(counterFile, counter) {
  if (!counter || !('journaled' in counter)) return 0;
  let size;
  try {
    size = (await stat(legacyJournal(counterFile))).size;
  } catch (err) {
    if (err?.code === 'ENOENT') return 0;
    throw err;
  }
  const mark = count(counter.journaled);
  // A file shorter than the mark was removed and started again, so all of it is new.
  return size >= mark ? size - mark : size;
}

/**
 * Delete journaled calls by name, after the counter that counted them was written, then the directory when it is
 * empty. A name that is already gone is fine; any other failure throws, so the caller keeps its counter (which
 * lists these names) and nothing is counted twice.
 */
export async function dropCalls(counterFile, names) {
  const dir = journalDir(counterFile);
  for (const name of names) {
    try {
      await unlink(join(dir, name));
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
  await rmdir(dir).catch(() => {}); // not empty: a call was journaled meanwhile and stays for the next update
}

/** `next` with the fold applied: the count, the names seen (omitted when none) and no legacy mark. */
export function withFold(next, toolCalls, folded) {
  const out = { ...next, toolCalls };
  delete out.journaled;
  if (folded.length) out.folded = folded; else delete out.folded;
  return out;
}

// The count cost-tracker.js gave the call this process is handling. The PreToolUse dispatcher runs the tracker
// and then cost-ceiling-enforcer.js in one worker process, so the enforcer judges the call by its own number
// instead of re-reading a file that a concurrent SessionEnd may have removed or other calls moved on (CC-2238).
const counted = new Map();
export function noteCount(sessionKey, counter) { counted.set(sessionKey, counter); }
export function takeCount(sessionKey) {
  const counter = counted.get(sessionKey);
  counted.delete(sessionKey);
  return counter;
}
