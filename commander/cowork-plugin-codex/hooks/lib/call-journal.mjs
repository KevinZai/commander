/**
 * call-journal.mjs — the record of tool calls that could not be counted under the counter's lock (CC-2223, CC-2238).
 *
 * The counter (`active-cost-<session>.json`) is updated under a lock (lib/atomic-json.mjs), one call at a time,
 * so each call learns its own number. A call that cannot get the lock in time appends one CALL byte to
 * `active-cost-<session>.calls` instead (O_APPEND: a one-byte append is never torn or lost to a concurrent one,
 * and needs no lock). The next locked update folds the bytes appended since the last fold into `toolCalls` and
 * records the journal offset it has read as `journaled`, in the same atomic write, so each byte is counted once.
 *
 * At session end, session-save.js appends one SEAL byte before it archives: every byte before a seal belongs to
 * an archived session run. A counter with no usable offset (a new one, or one whose journal is shorter than its
 * offset) starts after the last seal, so a save interrupted between removing the counter and removing the
 * journal never counts archived calls again. Bytes that land after the seal stay for the next run.
 *
 * Not covered: a call that misses the lock and whose append lands in the instant between session-save's last
 * size check and its unlink of the journal is not counted.
 */
import { appendFile, mkdir, open, readFile, stat, unlink } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname } from 'node:path';

const CALL = 0x31; // '1'
const SEAL = 0x53; // 'S'

export const journalOf = (counterFile) => `${counterFile.replace(/\.json$/, '')}.calls`;

/** Record one call that was not counted under the lock. Throws when the journal cannot be written. */
export async function journalCall(counterFile) {
  await mkdir(dirname(counterFile), { recursive: true });
  await appendFile(journalOf(counterFile), Buffer.from([CALL]));
}

/** The journal's bytes (empty when there is no journal). Throws when it exists but cannot be read. */
export async function readJournal(counterFile) {
  try {
    return await readFile(journalOf(counterFile));
  } catch (err) {
    if (err?.code === 'ENOENT') return Buffer.alloc(0);
    throw err;
  }
}

const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

/**
 * The counter with every journaled call not yet in it: { toolCalls, journaled }. `end` limits the fold to the
 * first `end` bytes of `journal` (session-save folds up to its own seal).
 */
export function foldCalls(counter, journal, end = journal.length) {
  const offset = counter?.journaled;
  // No offset, or a journal shorter than it (replaced since): everything after the last seal is new.
  const start = Number.isInteger(offset) && offset >= 0 && offset <= end ? offset : end > 0 ? journal.lastIndexOf(SEAL, end - 1) + 1 : 0;
  let missed = 0;
  for (let i = start; i < end; i++) if (journal[i] === CALL) missed++;
  return { toolCalls: count(counter?.toolCalls) + missed, journaled: end };
}

/**
 * Seal an existing journal (never creates one). Returns the journal's bytes up to and including this seal, or
 * null when there is no journal. Throws when the journal exists but cannot be sealed or read.
 */
export async function sealJournal(counterFile) {
  let fh;
  try {
    fh = await open(journalOf(counterFile), constants.O_WRONLY | constants.O_APPEND);
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
  try { await fh.write(Buffer.from([SEAL])); } finally { await fh.close(); }
  const journal = await readJournal(counterFile);
  // Under the counter's lock no other save seals, so the last seal is this one; calls after it are not ours.
  return journal.subarray(0, journal.lastIndexOf(SEAL) + 1);
}

/** Remove a sealed journal, unless a call was appended after the seal (it then stays for the next run). */
export async function removeSealedJournal(counterFile, sealedSize) {
  try {
    if ((await stat(journalOf(counterFile))).size === sealedSize) await unlink(journalOf(counterFile));
  } catch {}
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
