#!/usr/bin/env node
/**
 * Bundle the catalog into data/ so the container image can serve it offline.
 *
 * The Docker build context is apps/mcp-server-cloud/, so the registry and the
 * files it references are copied here first, keeping their registry-relative
 * paths: data/registry.yaml, data/skills/<name>/SKILL.md, and so on. The
 * licence and notice files that cover them are copied too, with the Codex hook
 * map that commander_compatibility_check reads.
 *
 *   node scripts/bundle-catalog.mjs            in a checkout: write data/
 *   node scripts/bundle-catalog.mjs --verify   check data/ against its manifest
 *
 * Without a repo around it (the Docker builder stage) the default mode can
 * only verify, and it exits 1 when data/ is missing or incomplete. An image
 * is never built with an empty catalog.
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_REPO_ROOT = path.resolve(APP_ROOT, "../..");
export const DEFAULT_DATA_DIR = path.join(APP_ROOT, "data");
export const REGISTRY_REL = "commander/core/registry.yaml";
export const MANIFEST_NAME = "catalog-manifest.json";
export const HOOK_MAP_REL = "commander/adapters/codex/hook-event-map.json";
// Notices the repo must have, so an image is never built without them. NOTICE.md refers to vendor/LICENSE.
export const ROOT_NOTICES = ["LICENSE", "NOTICE.md", "vendor/LICENSE"];
const NOTICE_FILE = /^(licen[cs]e|notice|copying)(\.(txt|md))?$/i;
// A pack can keep the licences of its upstreams in one folder, such as skills/specialist-pack/licenses/.
const NOTICE_DIR = /^licen[cs]es$/i;

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** Same lexical rule as src/lib/registry-path.ts: relative, forward slashes, no `..`. */
function isSafeRegistryPath(relPath) {
  if (typeof relPath !== "string" || relPath.length === 0) return false;
  if (relPath.includes("\0") || relPath.includes("\\")) return false;
  if (path.posix.isAbsolute(relPath) || path.win32.isAbsolute(relPath)) return false;
  return !relPath.split("/").includes("..");
}

function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

// A YAML null (`path: null`, `path: ~`, `path:`) means the entry has no path,
// such as an external opt-in package that is not in the repo.
const YAML_NULL = new Set(["", "null", "Null", "NULL", "~"]);

/** Every `path:` entry with the `id:` it belongs to, in registry order. Null paths are left out. */
export function registryEntries(raw) {
  const entries = [];
  let id = "";
  for (const line of raw.split("\n")) {
    if (/^  - id:/.test(line)) id = line.replace(/^  - id:\s*/, "").trim();
    else if (/^    path:/.test(line)) {
      const relPath = line.replace(/^    path:\s*/, "").trim();
      if (!YAML_NULL.has(relPath)) entries.push({ id, path: relPath });
    }
  }
  return entries;
}

/** Submodule paths declared in the repo's .gitmodules (empty when there is none). */
export async function submodulePaths(repoRoot) {
  const raw = await readFile(path.join(repoRoot, ".gitmodules"), "utf8").catch(() => "");
  const paths = new Set();
  for (const line of raw.split("\n")) {
    const match = /^\s*path\s*=\s*(.+?)\s*$/.exec(line);
    if (match) paths.add(match[1]);
  }
  return paths;
}

// An entry that names a file (it has an extension) must be bundled. The server
// cannot serve a directory as content, so an entry is skipped only when it is a
// directory in the repo or a submodule declared in .gitmodules (which may not be
// checked out). Any other entry that is not a file is an error: a missing
// extensionless file such as LICENSE must not pass as a directory.
const namesAFile = (relPath) => path.posix.extname(relPath) !== "";

/**
 * Licence and notice files that cover the bundled files: those in each file's
 * own folder and in every folder above it, up to the repo root, and everything
 * in a licenses/ folder there.
 */
async function noticePaths(repoRoot, bundledPaths) {
  const dirs = new Set(["."]);
  for (const relPath of bundledPaths) {
    for (let dir = path.posix.dirname(path.posix.normalize(relPath)); dir !== "."; dir = path.posix.dirname(dir)) dirs.add(dir);
  }
  const found = [];
  for (const dir of [...dirs].sort()) {
    for (const name of (await readdir(path.join(repoRoot, dir))).sort()) {
      const rel = path.posix.join(dir, name);
      if (NOTICE_FILE.test(name)) found.push(rel);
      else if (NOTICE_DIR.test(name)) found.push(...(await walk(path.join(repoRoot, rel))).files.map((f) => path.posix.join(rel, f)));
    }
  }
  return found;
}

/** Every file under `dir`, as forward-slash paths relative to it; anything else is reported in `other`. */
async function walk(dir) {
  const files = [];
  const other = [];
  const visit = async (abs, rel) => {
    for (const entry of await readdir(abs, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await visit(path.join(abs, entry.name), childRel);
      else if (entry.isFile()) files.push(childRel);
      else other.push(childRel);
    }
  };
  await visit(dir, "");
  return { files, other };
}

/**
 * Copy the registry and every file it references from `repoRoot` into `outDir`.
 * Throws when an entry is unsafe, leaves the repo through a symlink, or is not
 * a file, a directory or a declared submodule.
 *
 * The bundle is built in a fresh staging directory beside `outDir`, verified,
 * and only then swapped in, so `outDir` never keeps files from an earlier
 * bundle and is left as it was when bundling fails.
 */
export async function bundleCatalog({ repoRoot = DEFAULT_REPO_ROOT, outDir = DEFAULT_DATA_DIR } = {}) {
  const staging = `${outDir}.staging-${process.pid}`;
  await rm(staging, { recursive: true, force: true });
  try {
    const manifest = await writeBundle({ repoRoot, outDir: staging });
    await verifyCatalog({ outDir: staging });
    await swapInto(staging, outDir);
    return manifest;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** Replace `outDir` with `staging`; the old contents are removed, never merged. */
async function swapInto(staging, outDir) {
  const retired = `${outDir}.retired-${process.pid}`;
  await rm(retired, { recursive: true, force: true });
  const hadOld = await lstat(outDir).then(() => true, () => false);
  if (hadOld) await rename(outDir, retired);
  try {
    await rename(staging, outDir);
  } catch (err) {
    if (hadOld) await rename(retired, outDir).catch(() => {});
    throw err;
  }
  await rm(retired, { recursive: true, force: true });
}

async function writeBundle({ repoRoot, outDir }) {
  const registryRaw = await readFile(path.join(repoRoot, REGISTRY_REL));
  const realRepo = await realpath(repoRoot);
  const entries = registryEntries(registryRaw.toString("utf8"));
  const submodules = await submodulePaths(repoRoot);
  const files = {};
  const extras = {};
  const skipped = [];
  const problems = [];

  const copyInto = async (record, relPath, real) => {
    const content = await readFile(real);
    const dest = path.join(outDir, relPath);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, content);
    record[relPath] = sha256(content);
  };

  for (const entry of entries) {
    if (!isSafeRegistryPath(entry.path)) {
      problems.push(`${entry.id}: unsafe path ${JSON.stringify(entry.path)}`);
      continue;
    }
    const source = path.join(repoRoot, entry.path);
    const stat = await lstat(source).catch(() => null);
    const real = stat ? await realpath(source).catch(() => null) : null;
    if (real && !isInside(realRepo, real)) {
      problems.push(`${entry.id}: ${entry.path} resolves outside the repo`);
      continue;
    }
    const realStat = real ? await lstat(real) : null;
    if (!realStat?.isFile()) {
      if (namesAFile(entry.path)) problems.push(`${entry.id}: ${entry.path} is not a file in the repo`);
      else if (realStat?.isDirectory() || submodules.has(entry.path)) skipped.push(entry.path);
      else problems.push(`${entry.id}: ${entry.path} is missing from the repo (not a file, directory or submodule)`);
      continue;
    }
    await copyInto(files, entry.path, real);
  }

  const bundled = new Set(Object.keys(files).map((p) => path.posix.normalize(p)));
  const extraPaths = new Set([...ROOT_NOTICES, HOOK_MAP_REL, ...(await noticePaths(repoRoot, bundled))]);
  for (const relPath of extraPaths) {
    if (bundled.has(relPath)) continue;
    const real = await realpath(path.join(repoRoot, relPath)).catch(() => null);
    if (!real || !(await lstat(real)).isFile()) problems.push(`${relPath} is not a file in the repo`);
    else if (!isInside(realRepo, real)) problems.push(`${relPath} resolves outside the repo`);
    else await copyInto(extras, relPath, real);
  }

  if (problems.length > 0) {
    throw new Error(`catalog bundle refused, ${problems.length} problems:\n  ${problems.join("\n  ")}`);
  }

  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "registry.yaml"), registryRaw);
  const probe = entries.find((e) => e.path.endsWith("/SKILL.md") && files[e.path]);
  if (!probe) throw new Error("catalog bundle refused: the registry lists no SKILL.md file");

  const manifest = {
    registry_sha256: sha256(registryRaw),
    // A skill the finished image must be able to return (scripts/check-image-catalog.mjs).
    probe: { id: probe.id, path: probe.path },
    skipped,
    files,
    // Licence and notice files and the hook map: bundled, but not registry entries.
    extras,
  };
  await writeFile(path.join(outDir, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/**
 * Check a bundled data dir: the registry matches the manifest, every file the
 * manifest lists is present with the recorded hash, every registry entry is
 * either bundled or recorded as skipped, the repo's licence and notice are
 * there, and the dir holds nothing else.
 * Throws with the full list of problems.
 */
export async function verifyCatalog({ outDir = DEFAULT_DATA_DIR } = {}) {
  const hint = "Run `node scripts/bundle-catalog.mjs` from a checkout before building the image.";
  const read = (name) => readFile(path.join(outDir, name)).catch(() => null);
  const [registryRaw, manifestRaw] = await Promise.all([read("registry.yaml"), read(MANIFEST_NAME)]);
  if (!registryRaw || !manifestRaw) {
    throw new Error(`catalog missing: ${outDir} has no registry.yaml or ${MANIFEST_NAME}. ${hint}`);
  }

  const manifest = JSON.parse(manifestRaw.toString("utf8"));
  const problems = [];
  if (sha256(registryRaw) !== manifest.registry_sha256) problems.push("registry.yaml does not match the manifest");

  const listed = { ...manifest.files, ...manifest.extras };
  for (const relPath of [...ROOT_NOTICES, HOOK_MAP_REL]) {
    if (!(relPath in listed)) problems.push(`not bundled: ${relPath}`);
  }
  for (const [relPath, expected] of Object.entries(listed)) {
    if (!isSafeRegistryPath(relPath)) {
      problems.push(`unsafe path in manifest: ${JSON.stringify(relPath)}`);
      continue;
    }
    const content = await read(relPath);
    if (!content) problems.push(`missing: ${relPath}`);
    else if (sha256(content) !== expected) problems.push(`changed since bundling: ${relPath}`);
  }
  const skipped = new Set(manifest.skipped ?? []);
  for (const entry of registryEntries(registryRaw.toString("utf8"))) {
    if (entry.path in manifest.files) continue;
    if (namesAFile(entry.path) || !skipped.has(entry.path)) problems.push(`not bundled: ${entry.path}`);
  }
  // A file the manifest does not list (say, a skill retired from the registry
  // and left behind by an earlier bundle) must not ship in the image.
  // Registry paths may be written as `./skills/x/SKILL.md`; the walk reports
  // `skills/x/SKILL.md`. Compare normalized forms of the paths that passed the
  // safety check above (unsafe ones are already reported).
  const known = new Set(["registry.yaml", MANIFEST_NAME]);
  for (const relPath of Object.keys(listed)) {
    if (isSafeRegistryPath(relPath)) known.add(path.posix.normalize(relPath));
  }
  const { files: present, other } = await walk(outDir);
  for (const relPath of present) if (!known.has(relPath)) problems.push(`not in the manifest: ${relPath}`);
  for (const relPath of other) problems.push(`not a regular file: ${relPath}`);
  if (!manifest.probe || !(manifest.probe.path in manifest.files)) problems.push("manifest has no usable probe skill");

  if (problems.length > 0) {
    const shown = problems.slice(0, 20).join("\n  ");
    throw new Error(`catalog incomplete, ${problems.length} problems:\n  ${shown}\n${hint}`);
  }
  return manifest;
}

async function main() {
  const verifyOnly = process.argv.includes("--verify");
  const inCheckout = existsSync(path.join(DEFAULT_REPO_ROOT, REGISTRY_REL));
  if (verifyOnly || !inCheckout) {
    const manifest = await verifyCatalog();
    console.log(`✓ Catalog verified: registry.yaml + ${Object.keys(manifest.files).length} files in ${DEFAULT_DATA_DIR}`);
    return;
  }
  const manifest = await bundleCatalog();
  console.log(
    `✓ Catalog bundled into ${DEFAULT_DATA_DIR}: registry.yaml + ${Object.keys(manifest.files).length} files, ` +
      `${Object.keys(manifest.extras).length} licence and support files` +
      (manifest.skipped.length > 0 ? ` (${manifest.skipped.length} directory entries skipped)` : "")
  );
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((err) => {
    console.error(`✗ ${err.message}`);
    process.exit(1);
  });
}
