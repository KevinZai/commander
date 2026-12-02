/**
 * call-journal.mjs — an append-only record of tool calls beside a session's counter file (CC-2223).
 *
 * The counter (`active-cost-<session>.json`) is updated under a lock that a call can fail to get in time on a
 * loaded host; that call's increment used to be dropped. Each call now first appends one byte to
 * `active-cost-<session>.calls` (O_APPEND: a one-byte append is never torn or lost to a concurrent one, and needs
 * no lock), and the locked update folds the bytes appended since the last fold into `toolCalls`, recording the
 * journal size it has counted as `journaled`. A call that misses the lock is counted by the next update that
 * gets it; each byte is counted exactly once.
 */
import { appendFile, mkdir, rename, stat, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname } from 'node:path';

export const journalOf = (counterFile) => `${counterFile.replace(/\.json$/, '')}.calls`;

/** Record one call. Throws when the journal cannot be written. */
export async function journalCall(counterFile) {
  await mkdir(dirname(counterFile), { recursive: true });
  await appendFile(journalOf(counterFile), '1');
}

/** Calls ever journaled for this counter (0 when there is no journal yet). */
export async function journalSize(counterFile) {
  try {
    return (await stat(journalOf(counterFile))).size;
  } catch (err) {
    if (err?.code === 'ENOENT') return 0;
    throw err;
  }
}

const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

/** The counter with every journaled call not yet in it: { toolCalls, journaled }. */
export function foldCalls(counter, size) {
  const folded = count(counter?.journaled);
  // A journal shorter than the mark was removed and started again, so all of it is new.
  const fresh = size >= folded ? size - folded : size;
  return { toolCalls: count(counter?.toolCalls) + fresh, journaled: size };
}

export async function removeJournal(counterFile) {
  try { await unlink(journalOf(counterFile)); } catch {}
}

/**
 * Take the journal away from live writers before reading it at session end: rename it to a private name, so a
 * call that lands meanwhile starts a new journal instead of being deleted unread. Returns { path, size } of the
 * claimed file, or null when there is no journal. Throws (and leaves the journal in place) when it cannot be read.
 */
export async function claimJournal(counterFile) {
  const claimed = `${journalOf(counterFile)}.saving-${randomBytes(4).toString('hex')}`;
  try {
    await rename(journalOf(counterFile), claimed);
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
  return { path: claimed, size: (await stat(claimed)).size };
}
