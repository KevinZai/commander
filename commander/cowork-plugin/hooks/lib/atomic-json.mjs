/**
 * atomic-json.mjs — read-modify-write of a small JSON state file, safe across processes.
 *
 * Parallel tool calls run PreToolUse hooks concurrently (and Code Mode issues many calls from one piece of code),
 * so two processes can read the same counter, both add one and the second write loses the first increment
 * (Codex audit #26). updateJson() takes an exclusive lock file (`<file>.lock`), reads, applies `mutate`, writes a
 * temp file and renames it over the target, then releases the lock. withLock() runs any function under the same
 * lock, for work that spans more than one file (session-save.js).
 *
 * Lock policy: wait up to `waitMs` (default 400 ms, polled every few ms). A lock holds "<pid>:<token>" and is
 * published whole: the text is written to a private file that is then hard-linked to the lock path, so the path
 * never exists without its owner (CC-2238). A lock is broken only when its process is gone. A live writer's lock
 * is never taken, however old. Breaking is done by one breaker at a time: the breaker holds `<lock>.break`,
 * itself a "<pid>:<token>" file that is taken from its holder only once that process is gone, so a breaker that
 * is slow cannot be overtaken by a second one. The breaker moves the lock aside, checks it is the one it judged
 * stale, and puts it back if it is not (removeIfSame). Release removes the lock only while it still holds this
 * writer's token.
 *
 * On a filesystem without hard links the lock path is created first and its text written a moment later; a lock
 * with no readable pid is broken once it is older than `staleMs` (default 2 s). Only there can a writer that
 * stalls for longer than `staleMs` between creating its lock and writing its text lose the lock to another.
 *
 * When the lock still can't be had the update proceeds unlocked (hooks must not stall the tool call, and the
 * temp-file rename still guarantees no reader ever sees a torn file), unless `requireLock` is set, which throws
 * an error with code 'ELOCKED' instead. The result says which happened (`locked: true|false`). With `strict`,
 * only a missing file starts from `fallback()`; a file that is unreadable or not a JSON object throws instead of
 * being reset (a SyntaxError, or code 'EDAMAGED' for JSON that is not an object).
 */
import { link, open, readFile, writeFile, rename, unlink, stat, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const privateName = (path, ext) => `${path}.${process.pid}.${randomBytes(4).toString('hex')}.${ext}`;

/** Create `path` with `text`, only when nothing is there. Returns false when the path is taken. */
async function createExclusive(path, text) {
  let fh;
  try {
    fh = await open(path, 'wx');
  } catch (err) {
    if (err?.code === 'EEXIST') return false;
    throw err;
  }
  try { await fh.writeFile(text); } finally { await fh.close(); }
  return true;
}

/**
 * Create `path` holding `text`, only when nothing is there, with the text in place before the name exists (a
 * hard link to a private file). Returns false when the path is taken. Without hard links: createExclusive.
 */
async function publish(path, text) {
  const tmp = privateName(path, 'tmp');
  try {
    await writeFile(tmp, text, { flag: 'wx' });
    try {
      await link(tmp, path);
      return true;
    } catch (err) {
      if (err?.code === 'EEXIST') return false;
      return await createExclusive(path, text);
    }
  } finally {
    await unlink(tmp).catch(() => {});
  }
}

async function acquire(lockFile, { waitMs, staleMs }) {
  const deadline = Date.now() + waitMs;
  const token = `${process.pid}:${randomBytes(8).toString('hex')}`;
  for (;;) {
    try {
      if (await publish(lockFile, token)) return token;
    } catch {
      return false;
    }
    try {
      const st = await stat(lockFile);
      const { owner, text } = await lockOwner(lockFile);
      if (text !== null && isStale(owner, st, staleMs) && await breakStale(lockFile, text, staleMs)) continue;
    } catch {
      if (Date.now() < deadline) continue; // released between our attempt and the stat
    }
    if (Date.now() >= deadline) return false;
    await sleep(3 + Math.floor(Math.random() * 5));
  }
}

/** Gone: its process no longer runs. Unknown (no readable pid, see the file comment): only once it is old. */
const isStale = (owner, st, staleMs) => owner === 'gone' || (owner === 'unknown' && Date.now() - st.mtimeMs > staleMs);

/** The file's text and its owner: 'gone' (its writer's pid no longer runs), 'live', or 'unknown' (no readable pid). */
async function lockOwner(lockFile) {
  let text;
  try { text = String(await readFile(lockFile, 'utf8')); } catch { return { owner: 'unknown', text: null }; }
  const pid = Number(text.trim().split(':')[0]);
  if (!Number.isInteger(pid) || pid <= 0) return { owner: 'unknown', text };
  if (pid === process.pid) return { owner: 'live', text };
  try { process.kill(pid, 0); return { owner: 'live', text }; } catch (err) { return { owner: err?.code === 'ESRCH' ? 'gone' : 'live', text }; }
}

/**
 * Remove `path` only if it still holds `text`. The file is moved aside first and read there: what was moved is
 * known for certain, where a read followed by an unlink could delete a file that replaced the one read. A file
 * that turns out to be another one is put back (never over a path that was retaken meanwhile).
 * Returns true when the file holding `text` was removed.
 */
async function removeIfSame(path, text) {
  const aside = privateName(path, 'gone');
  try {
    if (await readFile(path, 'utf8') !== text) return false;
    await rename(path, aside);
  } catch {
    return false;
  }
  let moved = null;
  try { moved = await readFile(aside, 'utf8'); } catch {}
  if (moved === text) {
    await unlink(aside).catch(() => {});
    return true;
  }
  try {
    await link(aside, path);
  } catch (err) {
    if (err?.code !== 'EEXIST' && moved !== null) await createExclusive(path, moved).catch(() => {});
  }
  await unlink(aside).catch(() => {});
  return false;
}

/**
 * Remove the stale lock that was just read as `text`, and nothing else. Between that read and the removal
 * another breaker can remove the same lock and a new writer take the path; removing the path then would delete
 * the new writer's live lock and let two writers in (calls were lost that way under load, CC-2238). So one
 * breaker at a time works on a lock: it holds `<lock>.break` for as long as it runs, and that guard is taken
 * from it only once its process is gone. Returns true when the stale lock was removed.
 */
async function breakStale(lockFile, text, staleMs) {
  const guard = `${lockFile}.break`;
  const mine = `${process.pid}:${randomBytes(8).toString('hex')}`;
  let held = false;
  try { held = await publish(guard, mine); } catch { return false; }
  if (!held) {
    // Another breaker is at work. A guard whose breaker died is removed, for the next attempt.
    try {
      const st = await stat(guard);
      const g = await lockOwner(guard);
      if (g.text !== null && isStale(g.owner, st, staleMs)) await removeIfSame(guard, g.text);
    } catch {}
    return false;
  }
  try {
    // A lock with no readable pid is judged by age alone, so it must still be old (not a new writer's, mid-write).
    if (!(Number(text.trim().split(':')[0]) > 0) && Date.now() - (await stat(lockFile)).mtimeMs <= staleMs) return false;
    return await removeIfSame(lockFile, text);
  } catch {
    return false;
  } finally {
    await release(guard, mine);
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

/** Remove the lock only while it is still ours. Nobody else removes it while this process runs. */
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
        if (strict) throw Object.assign(new Error(`${file} is not a JSON object`), { code: 'EDAMAGED' });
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
