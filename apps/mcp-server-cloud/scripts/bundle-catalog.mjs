#!/usr/bin/env node
/**
 * Bundle the catalog into data/ so the container image can serve it offline.
 *
 * The Docker build context is apps/mcp-server-cloud/, so the registry and the
 * files it references are copied here first, keeping their registry-relative
 * paths: data/registry.yaml, data/skills/<name>/SKILL.md, and so on.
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
import { copyFile, lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_REPO_ROOT = path.resolve(APP_ROOT, "../..");
export const DEFAULT_DATA_DIR = path.join(APP_ROOT, "data");
export const REGISTRY_REL = "commander/core/registry.yaml";
export const MANIFEST_NAME = "catalog-manifest.json";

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

/** Every `path:` entry with the `id:` it belongs to, in registry order. */
export function registryEntries(raw) {
  const entries = [];
  let id = "";
  for (const line of raw.split("\n")) {
    if (/^  - id:/.test(line)) id = line.replace(/^  - id:\s*/, "").trim();
    else if (/^    path:/.test(line)) entries.push({ id, path: line.replace(/^    path:\s*/, "").trim() });
  }
  return entries;
}

// An entry that names a file (it has an extension) must be bundled. An
// extensionless entry is a directory, such as a vendor submodule: the server
// cannot serve it as content, so it is recorded and skipped.
const namesAFile = (relPath) => path.posix.extname(relPath) !== "";

/**
 * Copy the registry and every file it references from `repoRoot` into `outDir`.
 * Throws when an entry is unsafe, leaves the repo through a symlink, or names a
 * file that does not exist.
 */
export async function bundleCatalog({ repoRoot = DEFAULT_REPO_ROOT, outDir = DEFAULT_DATA_DIR } = {}) {
  const registryRaw = await readFile(path.join(repoRoot, REGISTRY_REL));
  const realRepo = await realpath(repoRoot);
  const entries = registryEntries(registryRaw.toString("utf8"));
  const files = {};
  const skipped = [];
  const problems = [];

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
    const isFile = real ? (await lstat(real)).isFile() : false;
    if (!isFile) {
      if (namesAFile(entry.path)) problems.push(`${entry.id}: ${entry.path} is not a file in the repo`);
      else skipped.push(entry.path);
      continue;
    }
    const content = await readFile(real);
    const dest = path.join(outDir, entry.path);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, content);
    files[entry.path] = sha256(content);
  }

  if (problems.length > 0) {
    throw new Error(`catalog bundle refused, ${problems.length} bad registry entries:\n  ${problems.join("\n  ")}`);
  }

  await mkdir(outDir, { recursive: true });
  await copyFile(path.join(repoRoot, REGISTRY_REL), path.join(outDir, "registry.yaml"));
  const probe = entries.find((e) => e.path.endsWith("/SKILL.md") && files[e.path]);
  if (!probe) throw new Error("catalog bundle refused: the registry lists no SKILL.md file");

  const manifest = {
    registry_sha256: sha256(registryRaw),
    // A skill the finished image must be able to return (scripts/check-image-catalog.mjs).
    probe: { id: probe.id, path: probe.path },
    skipped,
    files,
  };
  await writeFile(path.join(outDir, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/**
 * Check a bundled data dir: the registry matches the manifest, every file the
 * manifest lists is present with the recorded hash, and every registry entry
 * that names a file is in the manifest. Throws with the full list of problems.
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

  for (const [relPath, expected] of Object.entries(manifest.files)) {
    if (!isSafeRegistryPath(relPath)) {
      problems.push(`unsafe path in manifest: ${JSON.stringify(relPath)}`);
      continue;
    }
    const content = await read(relPath);
    if (!content) problems.push(`missing: ${relPath}`);
    else if (sha256(content) !== expected) problems.push(`changed since bundling: ${relPath}`);
  }
  for (const entry of registryEntries(registryRaw.toString("utf8"))) {
    if (namesAFile(entry.path) && !(entry.path in manifest.files)) problems.push(`not bundled: ${entry.path}`);
  }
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
    `✓ Catalog bundled into ${DEFAULT_DATA_DIR}: registry.yaml + ${Object.keys(manifest.files).length} files` +
      (manifest.skipped.length > 0 ? ` (${manifest.skipped.length} directory entries skipped)` : "")
  );
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((err) => {
    console.error(`✗ ${err.message}`);
    process.exit(1);
  });
}
