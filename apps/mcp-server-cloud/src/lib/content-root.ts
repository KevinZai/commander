// Where the catalog lives on disk.
//
// In a checkout that is the repo root. The container image has no repo around
// it (four folders up from dist/ is "/"), so there it is the bundled data/ dir,
// which keeps the same relative paths (scripts/bundle-catalog.mjs).

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The repo root when running from a checkout (apps/mcp-server-cloud/{src,dist}/lib/ is four folders down). */
export const REPO_ROOT = path.resolve(HERE, "../../../../");
export const REPO_REGISTRY_PATH = path.join(REPO_ROOT, "commander/core/registry.yaml");

export const BUNDLED_DATA_DIR = path.resolve(HERE, "../../data");
export const BUNDLED_REGISTRY_PATH = path.join(BUNDLED_DATA_DIR, "registry.yaml");

/** The directory registry `path:` entries are relative to. */
export function contentRoot(): string {
  return existsSync(REPO_REGISTRY_PATH) ? REPO_ROOT : BUNDLED_DATA_DIR;
}

/** The registry file that belongs to contentRoot(). */
export function contentRegistryPath(): string {
  return existsSync(REPO_REGISTRY_PATH) ? REPO_REGISTRY_PATH : BUNDLED_REGISTRY_PATH;
}
