/**
 * atomic-json.mjs — read-modify-write of a small JSON state file, safe across processes.
 *
 * Parallel tool calls run PreToolUse hooks concurrently (and Code Mode issues many calls from one piece of code),
 * so two processes can read the same counter, both add one and the second write loses the first increment
 * (Codex audit #26). updateJson() takes an exclusive lock file (`<file>.lock`, created with O_EXCL), reads,
 * applies `mutate`, writes a temp file and renames it over the target, then releases the lock.
 *
 * Lock policy: wait up to `waitMs` (default 400 ms, polled every few ms). A lock holds "<pid>:<token>"; it is broken when
 * that process is gone, or, when it holds no readable pid, once it is older than `staleMs` (default 2 s). A
 * live writer's lock is never taken. Breaking a stale lock and releasing one both run under `<file>.lock.guard`,
 * and a stale lock is broken only if it is still the same file with the same contents, so two waiters never
 * both unlink. Release removes the lock only while it still holds this writer's token. When the lock still can't be had
 * the update proceeds unlocked (hooks must not stall the tool call, and the temp-file rename still guarantees no
 * reader ever sees a torn file), unless `requireLock` is set, which throws instead. The result says which
 * happened (`locked: true|false`). With `strict`, only a missing file starts from `fallback()`; a file that is
 * unreadable or not a JSON object throws instead of being reset.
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
      const seen = await readFile(lockFile, 'utf8').catch(() => null);
      const owner = ownerOf(seen);
      // A lock whose writer is gone is broken at once; one with no readable owner (a writer that died between
      // creating and writing it) after staleMs. A live writer's lock is never taken, however old.
      if (owner === 'gone' || (owner === 'unknown' && Date.now() - st.mtimeMs > staleMs)) {
        // Break it only under the guard, and only if it is still the same file with the same contents: two
        // waiters that both saw it stale must not both unlink, or the second would remove the first's new lock.
        await guarded(lockFile, staleMs, async () => {
          const now = await stat(lockFile).catch(() => null);
          if (!now || now.ino !== st.ino || now.mtimeMs !== st.mtimeMs) return;
          if ((await readFile(lockFile, 'utf8').catch(() => null)) !== seen) return;
          await unlink(lockFile).catch(() => {});
        });
        continue;
      }
    } catch {
      continue; // released between our open and stat
    }
    if (Date.now() >= deadline) return false;
    await sleep(3 + Math.floor(Math.random() * 5));
  }
}

// Largest pid the platform can hand out: Linux caps at 2^22; Windows and macOS stay within a signed 32-bit int.
const MAX_PID = process.platform === 'linux' ? 4194304 : 2147483647;

/** 'gone' (its writer's pid no longer runs), 'live', or 'unknown' (no readable pid) for a lock's contents. */
function ownerOf(contents) {
  if (contents === null) return 'unknown';
  const pid = Number(String(contents).trim().split(':')[0]);
  // Outside the platform's pid range: not a real owner, so it ages out.
  if (!Number.isInteger(pid) || pid <= 0 || pid > MAX_PID) return 'unknown';
  if (pid === process.pid) return 'live';
  try { process.kill(pid, 0); return 'live'; } catch (err) { return err?.code === 'ESRCH' ? 'gone' : err?.code === 'EPERM' ? 'live' : 'unknown'; }
}

/**
 * Run fn while holding `<lock>.guard` (O_EXCL), which serializes breaking a stale lock and releasing one.
 * The guard is held for a stat, a read and an unlink; one older than staleMs belongs to a writer that died
 * holding it and is removed. If it can't be had within 200 ms, fn is skipped (the caller retries or gives up).
 */
async function guarded(lockFile, staleMs, fn) {
  const guard = `${lockFile}.guard`;
  const deadline = Date.now() + 200;
  for (;;) {
    try {
      const fh = await open(guard, 'wx');
      await fh.close();
      break;
    } catch (err) {
      if (err?.code !== 'EEXIST') return false;
      const st = await stat(guard).catch(() => null);
      if (st && Date.now() - st.mtimeMs > staleMs) { await unlink(guard).catch(() => {}); continue; }
      if (Date.now() >= deadline) return false;
      await sleep(1 + Math.floor(Math.random() * 3));
    }
  }
  try { await fn(); return true; } finally { await unlink(guard).catch(() => {}); }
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

/**
 * Locked read-modify-write. `mutate(current)` receives the parsed object (or `fallback()` when the file is
 * missing or unreadable) and returns the next value, or `undefined` to leave the file untouched.
 * Returns { value, written, locked }.
 */
/** Remove the lock only while it is still ours (another writer may have broken and retaken it). */
async function release(lockFile, token, staleMs) {
  const ours = async () => String(await readFile(lockFile, 'utf8').catch(() => '')) === token;
  // Under the guard so no waiter is between its re-check and its unlink of this lock; if the guard can't be
  // had, the lock is still ours to remove (a live writer's lock is never broken).
  const done = await guarded(lockFile, staleMs, async () => { if (await ours()) await unlink(lockFile).catch(() => {}); });
  if (!done && await ours()) await unlink(lockFile).catch(() => {});
}

export async function updateJson(file, mutate, { fallback = () => ({}), waitMs = 400, staleMs = 2000, strict = false, requireLock = false } = {}) {
  await mkdir(dirname(file), { recursive: true });
  const lockFile = `${file}.lock`;
  const token = await acquire(lockFile, { waitMs, staleMs });
  const locked = token !== false;
  if (requireLock && !locked) throw new Error(`could not lock ${file}`);
  try {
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
  } finally {
    if (locked) await release(lockFile, token, staleMs);
  }
}
