/**
 * atomic-json.mjs — read-modify-write of a small JSON state file, safe across processes.
 *
 * Parallel tool calls run PreToolUse hooks concurrently (and Code Mode issues many calls from one piece of code),
 * so two processes can read the same counter, both add one and the second write loses the first increment
 * (Codex audit #26). updateJson() takes an exclusive lock file (`<file>.lock`, created with O_EXCL), reads,
 * applies `mutate`, writes a temp file and renames it over the target, then releases the lock. withLock() runs
 * any function under the same lock, for work that spans more than one file (session-save.js).
 *
 * Lock policy: wait up to `waitMs` (default 400 ms, polled every few ms). A lock holds "<pid>:<token>"; it is broken when
 * that process is gone, or, when it holds no readable pid, once it is older than `staleMs` (default 2 s). A
 * live writer's lock is never taken: a stale lock is removed by one breaker at a time, which first checks it is
 * still the lock it judged stale (breakStale). Release removes the lock only while it still holds this writer's
 * token. When the lock still can't be had
 * the update proceeds unlocked (hooks must not stall the tool call, and the temp-file rename still guarantees no
 * reader ever sees a torn file), unless `requireLock` is set, which throws an error with code 'ELOCKED' instead.
 * The result says which happened (`locked: true|false`). With `strict`, only a missing file starts from
 * `fallback()`; a file that is unreadable or not a JSON object throws instead of being reset.
 */
import { open, readFile, writeFile, rename, unlink, stat, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function acquire(lockFile, { waitMs, staleMs }) {
  const deadline = Date.now() + waitMs;
  const token = `${process.pid}:${randomBytes(8).toString('hex')}`;
  for (;;) {
    try {
      const fh = await open(lockFile, 'wx');
      try { await fh.writeFile(token); } finally { await fh.close(); }
      return token;
    } catch (err) {
      if (err && err.code !== 'EEXIST') return false;
    }
    try {
      const st = await stat(lockFile);
      const { owner, text } = await lockOwner(lockFile);
      // A lock whose writer is gone is broken at once; one with no readable owner (a writer that died between
      // creating and writing it) after staleMs. A live writer's lock is never taken, however old.
      if ((owner === 'gone' || (owner === 'unknown' && Date.now() - st.mtimeMs > staleMs)) && await breakStale(lockFile, text, staleMs)) continue;
    } catch {
      if (Date.now() < deadline) continue; // released between our open and stat
    }
    if (Date.now() >= deadline) return false;
    await sleep(3 + Math.floor(Math.random() * 5));
  }
}

/** The lock's text and its owner: 'gone' (its writer's pid no longer runs), 'live', or 'unknown' (no readable pid). */
async function lockOwner(lockFile) {
  let text;
  try { text = String(await readFile(lockFile, 'utf8')); } catch { return { owner: 'unknown', text: null }; }
  const pid = Number(text.trim().split(':')[0]);
  if (!Number.isInteger(pid) || pid <= 0) return { owner: 'unknown', text };
  if (pid === process.pid) return { owner: 'live', text };
  try { process.kill(pid, 0); return { owner: 'live', text }; } catch (err) { return { owner: err?.code === 'ESRCH' ? 'gone' : 'live', text }; }
}

/**
 * Remove the stale lock that was just read as `text`, and nothing else. Between that read and an unlink, the
 * lock's dying writer can release it and a new writer take it; a plain unlink would then delete the new
 * writer's live lock and let two writers in (calls were lost that way under load, CC-2238). So one breaker at a
 * time (`<lock>.break`, O_EXCL) reads the lock again and removes it only if it is still the same stale one.
 * Returns true when the lock was removed.
 */
async function breakStale(lockFile, text, staleMs) {
  const guard = `${lockFile}.break`;
  try {
    await (await open(guard, 'wx')).close();
  } catch {
    // Another process is breaking it. A guard left by a breaker that died is removed once it is old.
    try { if (Date.now() - (await stat(guard)).mtimeMs > staleMs) await unlink(guard); } catch {}
    return false;
  }
  try {
    const now = await readFile(lockFile, 'utf8');
    if (now !== text) return false;
    // A lock with no readable pid is judged by age alone, so it must still be old (not a new writer's, mid-write).
    if (!(Number(now.trim().split(':')[0]) > 0) && Date.now() - (await stat(lockFile)).mtimeMs <= staleMs) return false;
    await unlink(lockFile);
    return true;
  } catch {
    return false;
  } finally {
    await unlink(guard).catch(() => {});
  }
}

/** Write JSON through a unique temp file and rename, so a concurrent reader sees the old or the new file, never half. */
export async function writeJsonAtomic(file, value) {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(value, null, 2));
    await rename(tmp, file);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

/** Remove the lock only while it is still ours (another writer may have broken and retaken it). */
async function release(lockFile, token) {
  try { if (String(await readFile(lockFile, 'utf8')) === token) await unlink(lockFile); } catch {}
}

/**
 * Run `fn(locked)` while holding `<file>.lock` and return its result. When the lock cannot be had within
 * `waitMs`, `fn(false)` still runs, unless `requireLock` is set, which throws (code 'ELOCKED') without running it.
 */
export async function withLock(file, fn, { waitMs = 400, staleMs = 2000, requireLock = false } = {}) {
  await mkdir(dirname(file), { recursive: true });
  const lockFile = `${file}.lock`;
  const token = await acquire(lockFile, { waitMs, staleMs });
  const locked = token !== false;
  if (requireLock && !locked) throw Object.assign(new Error(`could not lock ${file}`), { code: 'ELOCKED' });
  try {
    return await fn(locked);
  } finally {
    if (locked) await release(lockFile, token);
  }
}

/**
 * Locked read-modify-write. `mutate(current)` receives the parsed object (or `fallback()` when the file is
 * missing or unreadable) and returns the next value, or `undefined` to leave the file untouched.
 * Returns { value, written, locked }.
 */
export function updateJson(file, mutate, { fallback = () => ({}), waitMs = 400, staleMs = 2000, strict = false, requireLock = false } = {}) {
  return withLock(file, async (locked) => {
    let current;
    try {
      current = JSON.parse(await readFile(file, 'utf8'));
      if (!current || typeof current !== 'object' || Array.isArray(current)) {
        if (strict) throw new Error(`${file} is not a JSON object`);
        current = fallback();
      }
    } catch (err) {
      if (strict && err?.code !== 'ENOENT') throw err;
      current = fallback();
    }
    const next = await mutate(current);
    if (next === undefined) return { value: current, written: false, locked };
    await writeJsonAtomic(file, next);
    return { value: next, written: true, locked };
  }, { waitMs, staleMs, requireLock });
}
