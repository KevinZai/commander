#!/usr/bin/env node

import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const SOURCE_DIR = path.join(ROOT_DIR, 'commander', 'cowork-plugin');
const ADAPTER_DIR = path.join(ROOT_DIR, 'commander', 'adapters', 'codex');

// Allow callers to override the output directory via env var or --out CLI arg.
// Default: commander/cowork-plugin-codex/ (existing behaviour, backwards-compatible).
function resolveOutputDir() {
  const outArgIndex = process.argv.indexOf('--out');
  if (outArgIndex !== -1 && process.argv[outArgIndex + 1]) {
    return path.resolve(process.argv[outArgIndex + 1]);
  }
  if (process.env.BUILD_CODEX_OUT_DIR) {
    return path.resolve(process.env.BUILD_CODEX_OUT_DIR);
  }
  return path.join(ROOT_DIR, 'commander', 'cowork-plugin-codex');
}

const OUTPUT_DIR = resolveOutputDir();

// --no-hooks (or BUILD_CODEX_NO_HOOKS=1) builds the hook-free variant for the
// Codex public plugin directory, which does not accept plugins that register
// lifecycle hooks. It writes no hooks.json, drops the manifest `hooks` entry and
// the `hooks` capability, and keeps hooks/ runtime scripts that skills call
// directly. It must write to its own --out directory so the committed mirror
// (commander/cowork-plugin-codex/) keeps its hook subset.
const NO_HOOKS =
  process.argv.includes('--no-hooks') || process.env.BUILD_CODEX_NO_HOOKS === '1';
// Compare real paths, so a symlinked parent or `..` cannot point the
// hook-free build at the committed mirror.
function realPathOfMaybeMissing(target) {
  let existing = path.resolve(target);
  const rest = [];
  while (!existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  // realpathSync.native returns the on-disk spelling, so a case-insensitive volume cannot hide the mirror.
  return path.join(realpathSync.native(existing), ...rest);
}
const COMMITTED_MIRROR = path.join(ROOT_DIR, 'commander', 'cowork-plugin-codex');
// A hook-free build writes to a directory of the caller's choice, so it never deletes anything: it refuses an --out
// that overlaps the repo's sources or the committed mirror, that is the repo root or one of its ancestors, or that
// already exists; main() creates it with a non-recursive mkdir, so a directory that appears meanwhile fails. To rebuild, remove the old output yourself (e.g. `rm -rf dist/codex-directory`).
// Not covered, as in the default build: another local process that writes into the new directory, or swaps a
// symlinked parent of it, while the build runs.
if (NO_HOOKS) {
  const out = realPathOfMaybeMissing(OUTPUT_DIR);
  const within = (dir, p) => {
    const rel = path.relative(dir, p);
    return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
  };
  const guarded = [COMMITTED_MIRROR, SOURCE_DIR, ADAPTER_DIR, ROOT_DIR].map(realPathOfMaybeMissing);
  const root = guarded[3];
  if (guarded.slice(0, 3).some((dir) => within(dir, out) || within(out, dir)) || within(out, root)) {
    throw new Error('--no-hooks needs its own --out directory; it must not overlap the plugin source, the adapter or commander/cowork-plugin-codex/');
  }
  if (existsSync(OUTPUT_DIR)) {
    throw new Error(`--out ${OUTPUT_DIR} already exists; a hook-free build only writes into a directory it creates, so remove it first or choose a new directory`);
  }
}

// The dropped-event set is derived from hook-event-map.json (the single
// per-event table): an event is kept only when the map names a Codex target.
// Events the map marks `drop` (or maps to null) are dropped, and events the
// map does not list at all are dropped with a warning, because Codex has a
// fixed hook surface and an unmapped Claude event has no verified target.
const HOOK_EVENT_MAP = JSON.parse(
  await readFile(path.join(ADAPTER_DIR, 'hook-event-map.json'), 'utf8')
);

function hookEventDisposition(event, hookMap = HOOK_EVENT_MAP) {
  const mapping = hookMap.events?.[event];
  if (!mapping) return 'unmapped';
  if (mapping.status === 'drop' || mapping.codex == null) return 'drop';
  return 'keep';
}

// Plugin-only Claude surfaces with no Codex equivalent. Never copied into the
// mirror, even if a later edit adds them to SUPPORT_DIRS.
const CLAUDE_ONLY_DIRS = new Set(['mods', 'evals', 'workflows', 'monitors']);

const SUPPORT_DIRS = ['hooks', 'lib', 'menus', 'rules', 'scripts'];

for (const dirName of SUPPORT_DIRS) {
  if (CLAUDE_ONLY_DIRS.has(dirName)) {
    throw new Error(`SUPPORT_DIRS must not include Claude-only directory ${dirName}/`);
  }
}

const translatorModule = await import(
  pathToFileURL(path.join(ADAPTER_DIR, 'translate.js')).href
);
const translator = translatorModule.default ?? translatorModule;

const {
  translateManifest,
  translateAgent,
  translateHooks,
  translateSkill,
  translateMcp,
  mcpToToml,
  remapModel,
  skillDisablesModelInvocation,
  codexSkillPolicyYaml,
  IMPLICIT_INVOCATION_OFF,
} = translator;

const { agentMarkdownToToml } = await import(
  pathToFileURL(path.join(ADAPTER_DIR, 'agents-toml.js')).href
);

for (const [name, fn] of Object.entries({
  translateManifest,
  translateAgent,
  translateHooks,
  translateSkill,
  translateMcp,
  mcpToToml,
  remapModel,
  skillDisablesModelInvocation,
  codexSkillPolicyYaml,
  agentMarkdownToToml,
})) {
  if (typeof fn !== 'function') {
    throw new TypeError(`Codex translator export ${name} is not a function`);
  }
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, 'utf8'));
}

function stableJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function writeText(filePath, text) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, text);
}

async function writeJson(filePath, value) {
  await writeText(filePath, stableJson(value));
}

async function listFiles(baseDir) {
  const entries = await readdir(baseDir, { withFileTypes: true });
  const files = [];

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const absolutePath = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      const nestedFiles = await listFiles(absolutePath);
      files.push(...nestedFiles.map((file) => path.join(entry.name, file)));
      continue;
    }

    if (entry.isFile()) {
      files.push(entry.name);
    }
  }

  return files;
}

// Copies a file with its permission bits, so an executable script (pr-wait)
// stays executable in the Codex mirror (CC-2126).
async function copyFileWithMode(inputPath, outputPath) {
  const content = await readFile(inputPath);
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, content);
  await chmod(outputPath, (await stat(inputPath)).mode & 0o777);
}

async function copyTree(sourceDir, targetDir, options = {}) {
  const files = await listFiles(sourceDir);
  let copied = 0;

  for (const relativePath of files) {
    if (options.skip?.(relativePath)) {
      continue;
    }

    await copyFileWithMode(path.join(sourceDir, relativePath), path.join(targetDir, relativePath));
    copied += 1;
  }

  return copied;
}

// Hook-free build: remove every hook declaration the Codex manifest carries,
// at the top level and in the `extensions["com.openai"]` overlay.
function stripHookInterface(iface) {
  if (!iface || typeof iface !== 'object') return;
  if (Array.isArray(iface.capabilities)) {
    iface.capabilities = iface.capabilities.filter((c) => c !== 'hooks');
  }
  if (typeof iface.shortDescription === 'string') {
    iface.shortDescription = iface.shortDescription
      .replace(/workflows, specialist agents, and the Codex-supported hook subset\./, 'workflows and specialist agents.');
  }
}

function stripHooksFromManifest(manifest) {
  delete manifest.hooks;
  if (typeof manifest.description === 'string') {
    manifest.description = manifest.description.replace(/,? the Codex-supported hook subset,/, ',');
  }
  stripHookInterface(manifest.interface);
  const openai = manifest.extensions?.['com.openai'];
  if (openai) {
    delete openai.hooks;
    stripHookInterface(openai.interface);
  }
  return manifest;
}

async function buildManifest() {
  const manifest = await readJson(
    path.join(SOURCE_DIR, '.claude-plugin', 'plugin.json')
  );
  const translatedManifest = translateManifest(manifest, manifest.version);
  if (NO_HOOKS) stripHooksFromManifest(translatedManifest);
  await writeJson(
    path.join(OUTPUT_DIR, '.codex-plugin', 'plugin.json'),
    translatedManifest
  );
  console.log(`✓ manifest ${translatedManifest.name} translated`);
}

async function buildSkills() {
  const sourceSkillsDir = path.join(SOURCE_DIR, 'skills');
  const outputSkillsDir = path.join(OUTPUT_DIR, 'skills');
  const files = await listFiles(sourceSkillsDir);
  let skillCount = 0;
  let supportFileCount = 0;
  const explicitOnlySkills = [];

  for (const relativePath of files) {
    if (relativePath.split(path.sep).some((part) => CLAUDE_ONLY_DIRS.has(part))) {
      continue;
    }
    const inputPath = path.join(sourceSkillsDir, relativePath);
    const outputPath = path.join(outputSkillsDir, relativePath);

    if (path.basename(relativePath) === 'SKILL.md') {
      const skillMd = await readFile(inputPath, 'utf8');
      await writeText(outputPath, translateSkill(skillMd));
      if (skillDisablesModelInvocation(skillMd)) explicitOnlySkills.push(path.dirname(relativePath));
      skillCount += 1;
      console.log(`✓ skill ${path.dirname(relativePath)} passthrough`);
      continue;
    }

    await copyFileWithMode(inputPath, outputPath);
    supportFileCount += 1;
  }

  console.log(`✓ skills support files copied (${supportFileCount})`);

  // disable-model-invocation: true -> agents/openai.yaml policy.allow_implicit_invocation: false.
  let generatedPolicies = 0;
  for (const skillDir of explicitOnlySkills) {
    const rel = path.join(skillDir, 'agents', 'openai.yaml');
    let handWritten = null;
    try {
      handWritten = await readFile(path.join(sourceSkillsDir, rel), 'utf8');
    } catch { /* none: generate below */ }
    if (handWritten !== null) {
      if (!IMPLICIT_INVOCATION_OFF.test(handWritten)) {
        throw new Error(`skills/${rel} must set policy.allow_implicit_invocation: false (SKILL.md disables model invocation)`);
      }
      continue;
    }
    await writeText(path.join(outputSkillsDir, rel), codexSkillPolicyYaml(path.basename(skillDir)));
    generatedPolicies += 1;
  }
  console.log(`✓ skills explicit-only policy: ${explicitOnlySkills.length} (${generatedPolicies} generated agents/openai.yaml)`);
  return skillCount;
}

// agents/<name>.md -> agents/<name>.toml (Codex custom-agent format, facts
// §3.4). The files are valid standalone TOML: `/ccc-codex agents` copies the
// ones the user picks into ~/.codex/agents/.
async function buildAgents() {
  const sourceAgentsDir = path.join(SOURCE_DIR, 'agents');
  const outputAgentsDir = path.join(OUTPUT_DIR, 'agents');
  const agentFiles = (await listFiles(sourceAgentsDir)).filter((file) =>
    file.endsWith('.md')
  );

  for (const agentFile of agentFiles) {
    const markdown = await readFile(path.join(sourceAgentsDir, agentFile), 'utf8');
    const agentName = path.basename(agentFile, '.md');
    const result = agentMarkdownToToml(markdown, {
      fallbackName: agentName,
      sourcePath: `commander/cowork-plugin/agents/${agentFile}`,
    });
    if (result.name !== agentName) {
      throw new Error(`Agent ${agentFile} declares name "${result.name}"; it must match the file name`);
    }

    await writeText(path.join(outputAgentsDir, `${agentName}.toml`), result.toml);
    console.log(`→ agent ${agentName} translated (${result.model}, ${result.sandboxMode})`);
  }

  return agentFiles.length;
}

function filterHooksForCodexBuild(claudeHooks) {
  const filteredHooks = { hooks: {} };

  for (const [event, handlers] of Object.entries(claudeHooks.hooks ?? {})) {
    const disposition = hookEventDisposition(event);
    if (disposition === 'drop') {
      console.log(`⚠ event ${event} dropped (hook-event-map: no Codex target)`);
      continue;
    }
    if (disposition === 'unmapped') {
      console.log(`⚠ event ${event} dropped (not listed in hook-event-map.json)`);
      continue;
    }

    filteredHooks.hooks[event] = handlers;
  }

  return filteredHooks;
}

async function buildHooks() {
  if (NO_HOOKS) {
    const copiedHooks = await copyTree(
      path.join(SOURCE_DIR, 'hooks'),
      path.join(OUTPUT_DIR, 'hooks'),
      { skip: (relativePath) => relativePath === 'hooks.json' }
    );
    console.log(`✓ hook-free build: no hooks.json; hooks runtime files copied for skills (${copiedHooks})`);
    return 0;
  }
  const claudeHooks = await readJson(path.join(SOURCE_DIR, 'hooks', 'hooks.json'));
  const translatedHooks = translateHooks(filterHooksForCodexBuild(claudeHooks));

  await writeJson(path.join(OUTPUT_DIR, 'hooks.json'), translatedHooks);

  for (const event of Object.keys(translatedHooks.hooks)) {
    console.log(`✓ event ${event} mapped`);
  }

  const copiedHooks = await copyTree(
    path.join(SOURCE_DIR, 'hooks'),
    path.join(OUTPUT_DIR, 'hooks'),
    { skip: (relativePath) => relativePath === 'hooks.json' }
  );
  console.log(`✓ hooks runtime files copied (${copiedHooks})`);

  return Object.keys(translatedHooks.hooks).length;
}

async function buildMcp() {
  const claudeMcp = await readJson(path.join(SOURCE_DIR, '.mcp.json'));
  const translatedMcp = translateMcp(claudeMcp);
  const tomlPreview = mcpToToml(translatedMcp);
  const serverNames = Object.keys(translatedMcp.mcpServers ?? {});

  if (serverNames.length > 0 && !tomlPreview.includes('[mcp_servers.')) {
    throw new Error('MCP TOML conversion produced no server blocks');
  }

  await writeJson(path.join(OUTPUT_DIR, '.mcp.json'), translatedMcp);
  console.log(`✓ mcp ${serverNames.length} servers passthrough`);

  return serverNames.length;
}

// AGENTS.md is the Codex/ChatGPT Work-side instruction surface (read from repo
// root down to cwd, ~32 KiB combined cap — see docs/compat/chatgpt-work.md).
// Emit a deterministic one at the mirror root from contract.json + the manifest.
async function buildAgentsMd() {
  const contract = await readJson(path.join(ROOT_DIR, 'commander', 'contract.json'));
  const manifest = await readJson(
    path.join(SOURCE_DIR, '.claude-plugin', 'plugin.json')
  );

  const lines = [
    '# AGENTS.md — CC Commander (Codex / ChatGPT Work mirror)',
    '',
    `> Generated by \`npm run build:codex\` from \`commander/contract.json\` v${manifest.version}. Do not edit by hand.`,
    '',
    '## What this directory is',
    '',
    'The Codex-format mirror of the CC Commander plugin: ' +
      `${contract.plugin_skills} skills (\`skills/*/SKILL.md\`, translated from the ` +
      `Claude Code tree), ${contract.specialist_agents} specialist agent personas ` +
      (NO_HOOKS
        ? '(`agents/*.toml`), no lifecycle hooks (hook-free directory build), and '
        : '(`agents/*.toml`), the Codex-supported hook subset (`hooks.json`), and ') +
      `${contract.bundled_mcp_servers} credential-free MCP servers (\`.mcp.json\`).`,
    '',
    '## How to use it',
    '',
    `- Start with the \`ccc\` skill (\`$ccc\`) — the guided hub for the ${contract.command_prefix}* workflows.`,
    '- Skills load from `skills/`; invoke explicitly with `$<skill-name>` or let the task match implicitly.',
    '- Agent personas in `agents/*.toml` define specialist voices (architect, reviewer, security-auditor, …). Adopt the matching persona when a task fits one.',
    '- Skill/hook commands reference `${CLAUDE_PLUGIN_ROOT}` — Codex exposes it as a documented compatibility alias for its native `PLUGIN_ROOT`, so it resolves correctly here unmodified.',
    '',
    '## Operating rules for agents working here',
    '',
    '- This tree is GENERATED. Never edit it directly — change `commander/cowork-plugin/` and run `npm run build:codex`.',
    '- Plan before building; verify before declaring done. Prefer small, reviewed diffs.',
    '- Never commit secrets. Use env vars for anything sensitive.',
    '- Run the repo gates before pushing: `npm test`, `node scripts/check-product-contract.js --check`, `node scripts/check-compat.js`.',
    '',
    '## Links',
    '',
    `- Homepage: ${manifest.homepage}`,
    `- Repo: ${manifest.repository}`,
    '- Compat matrix (Claude Cowork / Claude Code CLI / Codex CLI / ChatGPT Work): `docs/compat/chatgpt-work.md`',
    '',
  ];

  const content = lines.join('\n');
  const byteLength = Buffer.byteLength(content, 'utf8');
  const CODEX_PROJECT_DOC_MAX_BYTES = 32 * 1024;
  if (byteLength >= CODEX_PROJECT_DOC_MAX_BYTES) {
    throw new Error(
      `AGENTS.md would be ${byteLength} bytes — exceeds Codex project_doc_max_bytes (${CODEX_PROJECT_DOC_MAX_BYTES})`
    );
  }

  await writeText(path.join(OUTPUT_DIR, 'AGENTS.md'), content);
  console.log(`✓ AGENTS.md emitted (${byteLength} bytes)`);
}

async function buildSupportDirs() {
  for (const dirName of SUPPORT_DIRS) {
    if (dirName === 'hooks') {
      continue;
    }
    if (CLAUDE_ONLY_DIRS.has(dirName)) {
      continue;
    }

    const copied = await copyTree(
      path.join(SOURCE_DIR, dirName),
      path.join(OUTPUT_DIR, dirName)
    );
    console.log(`✓ support ${dirName}/ copied (${copied})`);
  }
}

let createdOutput = false; // the hook-free build made OUTPUT_DIR

async function main() {
  console.log(NO_HOOKS ? 'Codex plugin build starting (hook-free)' : 'Codex plugin build starting');
  // README.md is hand-authored (CC-859 mirror-workflow doc) — preserve across the wipe. A hook-free build checked
  // above that its directory does not exist, and never deletes.
  let readme = null;
  if (!NO_HOOKS) {
    try {
      readme = await readFile(path.join(OUTPUT_DIR, 'README.md'), 'utf8');
    } catch { /* first build or already gone */ }
    await rm(OUTPUT_DIR, { recursive: true, force: true });
    await mkdir(OUTPUT_DIR, { recursive: true });
  } else {
    await mkdir(path.dirname(OUTPUT_DIR), { recursive: true });
    await mkdir(OUTPUT_DIR); // EEXIST if something created it after the check above
    createdOutput = true;
  }
  if (readme) {
    await writeFile(path.join(OUTPUT_DIR, 'README.md'), readme);
    console.log('✓ README.md preserved');
  }

  await buildManifest();
  const skillCount = await buildSkills();
  const agentCount = await buildAgents();
  const hookEventCount = await buildHooks();
  const mcpServerCount = await buildMcp();
  await buildAgentsMd();
  await buildSupportDirs();
  if (NO_HOOKS) {
    // A directory submission is a standalone tree: carry the repo's MIT LICENSE.
    await writeFile(path.join(OUTPUT_DIR, 'LICENSE'), await readFile(path.join(ROOT_DIR, 'LICENSE'), 'utf8'));
    console.log('✓ LICENSE copied');
  }

  console.log(
    `Codex plugin build complete: ${skillCount} skills, ${agentCount} agents, ` +
      `${hookEventCount} hook events, ${mcpServerCount} MCP servers`
  );
}

try {
  await main();
} catch (err) {
  // The hook-free build never deletes, so a failed one leaves what it wrote; the next run refuses that directory.
  if (createdOutput) console.error(`The build failed and left a partial ${OUTPUT_DIR}. Remove it before building again.`);
  throw err;
}
