// Path containment for registry `path:` entries (CC-2255).
//
// The registry can be fetched from GitHub main at runtime, so a `path:` value
// is untrusted input. Every file read for a registry entry goes through
// resolveRegistryPath, which only returns a path that stays inside the root.

import { readFile, realpath } from "node:fs/promises";
import path from "node:path";

/**
 * Lexical check, no filesystem access: a registry path must be relative, use
 * forward slashes, and contain no `..` segment.
 */
export function isSafeRegistryPath(relPath: unknown): relPath is string {
  if (typeof relPath !== "string" || relPath.length === 0) return false;
  if (relPath.includes("\0") || relPath.includes("\\")) return false;
  if (path.posix.isAbsolute(relPath) || path.win32.isAbsolute(relPath)) return false;
  return !relPath.split("/").includes("..");
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * Resolve a registry `path:` entry to a real file inside `root`.
 *
 * Returns null when the path is unsafe, when the root is missing or is the
 * filesystem root, when the file does not exist, or when a symlink takes the
 * resolved file outside the root. The returned path has symlinks resolved, so
 * reading it cannot follow one out of the root.
 */
export async function resolveRegistryPath(root: string | null, relPath: unknown): Promise<string | null> {
  if (!root || !isSafeRegistryPath(relPath)) return null;

  const base = path.resolve(root);
  // "/" contains every file, so containment in it would mean nothing.
  if (base === path.parse(base).root) return null;

  const candidate = path.resolve(base, relPath);
  if (!isInside(base, candidate)) return null;

  let realBase: string;
  let realCandidate: string;
  try {
    [realBase, realCandidate] = await Promise.all([realpath(base), realpath(candidate)]);
  } catch {
    // Missing file or root: nothing to serve.
    return null;
  }
  return isInside(realBase, realCandidate) ? realCandidate : null;
}

/** Read a registry entry's file, or null when it is unsafe or unreadable. */
export async function readRegistryFile(root: string | null, relPath: unknown): Promise<string | null> {
  const resolved = await resolveRegistryPath(root, relPath);
  if (!resolved) return null;
  try {
    return await readFile(resolved, "utf8");
  } catch {
    return null;
  }
}
