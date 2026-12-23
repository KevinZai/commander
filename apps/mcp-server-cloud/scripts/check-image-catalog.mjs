#!/usr/bin/env node
/**
 * Acceptance check for a finished image: the built server gets, invokes,
 * installs and checks a known skill from the bundled catalog with no network.
 *
 *   node scripts/check-image-catalog.mjs
 *
 * Runs as the last step of the Docker build and can be run again on any image:
 *   docker run --rm --network none <image> node scripts/check-image-catalog.mjs
 *
 * It loads the compiled registry and the skill tools from dist/, with
 * fetch replaced by a function that fails, and compares the returned content
 * with the hash recorded from the source file when the catalog was bundled.
 */

import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { verifyCatalog } from "./bundle-catalog.mjs";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fromDist = (rel) => import(pathToFileURL(path.join(APP_ROOT, "dist", rel)).href);

function fail(message) {
  console.error(`✗ image catalog check failed: ${message}`);
  process.exit(1);
}

// 1. Every bundled file is present and unchanged.
const manifest = await verifyCatalog({ outDir: path.join(APP_ROOT, "data") }).catch((err) => fail(err.message));

// 2. The server code returns the probe skill, offline.
// The registry never needs backend credentials, but lib/env.js refuses to load
// without these names set. Placeholders only; nothing here reaches a network.
for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "JWT_SECRET"]) {
  process.env[name] ??= "unused-by-catalog-check";
}
process.env.NODE_ENV ??= "production";

const fetchCalls = [];
globalThis.fetch = async (input) => {
  fetchCalls.push(String(input instanceof Request ? input.url : input));
  throw new Error("network is disabled in the image catalog check");
};

const { initRegistry, getSkills } = await fromDist("lib/registry.js");
const { getSkill } = await fromDist("tools/get-skill.js");
await initRegistry();

const { id, path: probePath } = manifest.probe;
const skills = getSkills();
if (skills.length === 0) fail("the registry loaded no skills");

const result = await getSkill({ name: id });
if (result.path !== probePath) fail(`commander_get_skill(${id}) resolved ${JSON.stringify(result.path)}, expected ${probePath}`);
if (typeof result.content !== "string") fail(`commander_get_skill(${id}) returned no content`);

const actual = createHash("sha256").update(result.content, "utf8").digest("hex");
if (actual !== manifest.files[probePath]) {
  fail(`commander_get_skill(${id}) content does not match the source file (${result.content.slice(0, 60).replace(/\s+/g, " ")}…)`);
}

// 3. The other tools that read skill files find the same skill in the image.
const { invokeSkill } = await fromDist("tools/invoke-skill.js");
const { installSkill } = await fromDist("tools/install-skill.js");
const { compatibilityCheck } = await fromDist("tools/compatibility-check.js");
const invoked = await invokeSkill({ name: id });
if (!String(invoked.invocationGuide ?? "").includes(result.content.slice(0, 4000))) {
  fail(`commander_invoke_skill(${id}) did not return the skill's instructions`);
}
const install = installSkill({ skill_name: id, target_env: "claude-cli" });
const probeDir = path.posix.dirname(probePath);
if (install.status !== "would-install" || install.source_path !== probeDir) {
  fail(`commander_install_skill(${id}) returned ${install.status}: ${install.message}`);
}
const compat = await compatibilityCheck({ skill_name: id, target_env: "codex-cli" });
if (compat.missing_capabilities.includes("skill-source") || /hook map unavailable/i.test(compat.notes)) {
  fail(`commander_compatibility_check(${id}) could not read the bundle: ${compat.notes}`);
}
if (fetchCalls.length > 0) fail(`the server tried the network: ${fetchCalls.join(", ")}`);

console.log(
  `✓ Image catalog check: ${skills.length} registry entries, ${Object.keys(manifest.files).length} bundled files verified, ` +
    `get, invoke, install and compatibility check of ${id} work, content matches source sha256 ${actual.slice(0, 12)}, 0 network calls`
);
process.exit(0);
