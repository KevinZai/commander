#!/usr/bin/env node

// Builds the standalone `cc-commander` plugin repo tree for the Anthropic
// plugin directory (see DIRECTORY.md). It mirrors commander/cowork-plugin to the
// OUTPUT ROOT so .claude-plugin/plugin.json sits at the repo root, then applies
// the directory-specific transforms. Same shape as scripts/build-codex.js.
//
// Usage: node scripts/build-directory-mirror.js [--out <dir>]
// Default out dir is a fresh temp dir (never inside the repo); it is printed at the end.

import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const SOURCE_DIR = path.join(ROOT_DIR, 'commander', 'cowork-plugin');
// Files written for the listing only; each one replaces (or adds) the same path in the mirror.
const OVERLAY_DIR = path.join(ROOT_DIR, 'commander', 'adapters', 'directory');

const MIRROR_REPOSITORY = 'https://github.com/KevinZai/cc-commander-plugin';
const MIRROR_NAME = 'cc-commander';
const MIRROR_DISPLAY_NAME = 'CC Commander';
const MIRROR_NOTE =
  '<!-- Generated from KevinZai/commander by scripts/build-directory-mirror.js; do not edit here. -->';

// Directory names skipped at any depth, and file-name patterns skipped anywhere.
const EXCLUDED_DIRS = new Set(['node_modules', 'tests']);
const EXCLUDED_FILE = /^\.DS_Store$|\.bak/;

// The nested mod manifest trips the directory validator (DIRECTORY.md gate 12).
const NESTED_MANIFEST = path.join('mods', 'commander-hud', '.claude-plugin', 'plugin.json');

// Left out of the listing (POSIX paths; a trailing "/" drops the whole folder). The
// GitHub install keeps all of it. A path that no longer exists fails the build.
export const LISTING_DROPS = [
  // Bundled npx servers: the directory checklist (read 2026-12-24) ties running npm
  // packages to Verified status. /ccc-connect offers both as optional setup.
  '.mcp.json',
  // The hosted-endpoint client: nothing in the plugin calls it, and it needs a token.
  'MCP.md',
  'lib/mcp-passthrough.js',
  'lib/mcp-config.example.json',
  '.claude-plugin/config-schema.json',
  // Directory installs sync from the account, so there is no update check to make.
  'hooks/update-nudge.js',
  // Opt-in helper that changes the git credential setup.
  'hooks/git-truth.js',
  // Reads and quotes Claude's replies.
  'hooks/clickability-watch.js',
  // Can turn permission prompts off.
  'skills/ccc-yolo-setup/',
  // Send credentials from the environment to other services.
  'skills/ccc-nightwatch/',
  'skills/ccc-hermes/',
  'skills/ccc-linear/references/linear-api.md',
  // Work on a marketplace clone or on the Commander repository itself. The overlay
  // carries directory versions of /ccc-doctor and /ccc-update.
  'skills/ccc-doctor/',
  'skills/ccc-update/',
  'skills/ccc-tuneup/',
  'skills/ccc-doc-sync/',
  'skills/ccc-ecc/',
  'skills/ccc-upgrade/',
  'workflows/ccc-release-audit.workflow.js',
  'workflows/README.md',
  'hooks/README.md',
  // Archived hooks nothing loads; session-start.js stays, the SessionStart orchestrator runs it.
  'hooks/_archive/context-warning.js',
  'hooks/_archive/permission-denied.js',
  'hooks/orchestrator/README.md',
  'evals/',
  // Promotion (Directory Policy 4.C).
  'lib/prompts-data/readyiq.json',
  'skills/ccc-start/references/sustain.md',
  'skills/ccc-deploy/references/partner-services.md',
];

function isDropped(rel) {
  return LISTING_DROPS.some((drop) => (drop.endsWith('/') ? rel.startsWith(drop) : rel === drop));
}

// Skills that are gone from the listing: dropped and not replaced by the overlay.
const DROPPED_SKILLS = LISTING_DROPS.map((drop) => /^skills\/([^/]+)\/$/.exec(drop)?.[1]).filter(
  (id) => id && !existsSync(path.join(OVERLAY_DIR, 'skills', id))
);

// Marker written into every tree this builder produces. An --out directory is
// only ever cleared when it carries this marker (house rule: never delete
// something the builder did not create).
export const MARKER_FILE = '.cc-commander-mirror';

// The plugin namespace changes with the plugin name: `commander:ccc-review` ->
// `cc-commander:ccc-review`. Only the namespace form is touched (not prose, not
// `commander/` paths, not already-prefixed `cc-commander:`).
const NAMESPACE_PATTERN = /(?<![\w-])commander:(?=[\w<$%*)])/g;
const TEXT_EXTENSIONS = new Set([
  '.md', '.js', '.mjs', '.cjs', '.json', '.yaml', '.yml', '.sh', '.ts', '.tsx', '.txt', '.html', '.tpl',
]);

// Keeps the Anthropic model name "Fable" out of the listing (gate 2).
const FABLE_WORDING = /fable/i;

export function parseArgs(argv) {
  const index = argv.indexOf('--out');
  if (index === -1) return { out: null };
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error('--out requires a directory argument');
  }
  return { out: path.resolve(value) };
}

async function listFiles(baseDir, relativeDir = '') {
  const entries = await readdir(path.join(baseDir, relativeDir), { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const relativePath = path.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      files.push(...(await listFiles(baseDir, relativePath)));
    } else if (entry.isFile() && !EXCLUDED_FILE.test(entry.name)) {
      files.push(relativePath);
    }
  }
  return files;
}

async function countSkills(dir, relativeDir = '') {
  const entries = await readdir(path.join(dir, relativeDir), { withFileTypes: true });
  let total = 0;
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      total += await countSkills(dir, path.join(relativeDir, entry.name));
    } else if (entry.isFile() && entry.name === 'SKILL.md') {
      total += 1;
    }
  }
  return total;
}

// Counts come from disk so the listing description cannot drift (policy 2.B).
export async function countFromDisk(pluginDir) {
  const agentFiles = (await readdir(path.join(pluginDir, 'agents'))).filter((f) => f.endsWith('.md'));
  const hooksJson = JSON.parse(await readFile(path.join(pluginDir, 'hooks', 'hooks.json'), 'utf8'));
  return {
    skills: await countSkills(path.join(pluginDir, 'skills')),
    agents: agentFiles.length,
    hooks: Object.keys(hooksJson.hooks ?? {}).length,
    workflows: (await readdir(path.join(pluginDir, 'workflows'))).filter((f) => f.endsWith('.workflow.js')).length,
  };
}

// Listing copy from DIRECTORY.md ("Description"), counts substituted.
export function buildDescription({ skills, agents, hooks }) {
  return (
    `A guided way to plan, build, review and ship software with Claude: ${skills} \`/ccc-*\` workflows, ` +
    `${agents} specialist agents and ${hooks} lifecycle hooks that suggest the right skill or agent and offer ` +
    'the next step as a short multiple-choice menu. Start with `/ccc-start`: one question, one finished result. ' +
    'No account or API key needed, and telemetry is off unless you turn it on. MIT, free, source readable. ' +
    'Independent project, not affiliated with or endorsed by Anthropic.'
  );
}

// userConfig entries and hosts that belong to files in LISTING_DROPS.
const DROPPED_OPTIONS = ['mcp_url', 'mcp_token'];
const DROPPED_KEYWORDS = new Set(['context7', 'mcp', 'mcp-server', 'web-search', 'night-mode']);
// Opt-in telemetry, and the user's own `gh` login for GitHub.
const LISTING_HOSTS = ['mcp.commanderplugin.com', 'commander-mcp.fly.dev', 'api.github.com', 'github.com'];

export function transformManifest(manifest, counts) {
  const keywords = (manifest.keywords ?? []).filter(
    (k) => !FABLE_WORDING.test(k) && !DROPPED_KEYWORDS.has(k)
  );
  const userConfig = Object.fromEntries(
    Object.entries(manifest.userConfig ?? {}).filter(([key]) => !DROPPED_OPTIONS.includes(key))
  );
  const next = {
    ...manifest,
    name: MIRROR_NAME,
    displayName: MIRROR_DISPLAY_NAME,
    description: buildDescription(counts),
    repository: MIRROR_REPOSITORY,
    keywords,
    ...(manifest.userConfig && { userConfig }),
    ...(manifest.network && { network: { ...manifest.network, hosts: LISTING_HOSTS } }),
  };
  if (userConfig.telemetry) {
    userConfig.telemetry = {
      ...userConfig.telemetry,
      description:
        'Send anonymous usage events: a random install id, event, hook and skill names, suggestion scores and tiers, times and timings, host app, ' +
        'Commander version, operating system and Node.js version. Off unless you turn it on.',
    };
  }
  if (userConfig.offline) {
    userConfig.offline = {
      ...userConfig.offline,
      description: 'Block every network call Commander makes itself (telemetry, CI status). Same as CCC_OFFLINE=1.',
    };
  }
  if (FABLE_WORDING.test(next.description)) {
    throw new Error('Mirror description still contains "Fable"');
  }
  return next;
}

// Codex installs ship from the monorepo marketplace (commander@commander-hub), so
// Codex command/path lines and the Codex skill keep the original identity.
const CODEX_LINE = /codex plugin|\.codex\b/i;
const CODEX_SKILL_DIR = `skills${path.sep}ccc-codex${path.sep}`;

// Runtime identity: a directory install loads as cc-commander@synced. Applied line by line.
const IDENTITY_REWRITES = [
  [/commander@commander-hub/g, 'cc-commander@synced'],
  [/(?<![\w-])commander@/g, 'cc-commander@'],
  [/(plugin (?:update|install) )commander(?![\w@-])/g, '$1cc-commander'],
];

export function rewriteIdentity(text, relativePath = '') {
  if (relativePath.startsWith(CODEX_SKILL_DIR)) return text;
  return text
    .split('\n')
    .map((line) =>
      CODEX_LINE.test(line)
        ? line
        : IDENTITY_REWRITES.reduce((acc, [pattern, to]) => acc.replace(pattern, to), line)
    )
    .join('\n');
}

// Listing strip (Directory Policy 4.C: no ads, sponsored content or paid product
// placements). The listing build carries no UTM tags, affiliate disclosures or
// commission wording and no pitches; the GitHub install keeps them. Each rewrite is anchored to
// one file and fails the build when its anchor is missing, so source drift is
// caught here instead of shipping half-stripped text. LISTING_GATE runs last.

// Decodes each %XX escape on its own, so a malformed sequence never throws.
export function percentDecode(text) {
  return text.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

// Named references that can spell a URL delimiter, an escape or a gate keyword.
// Not the full HTML5 table: just the characters that matter to stripUtm and the gate.
// Names are case-sensitive, as in HTML (&NUM; is not a reference).
const NAMED_REFS = {
  amp: '&', AMP: '&', percnt: '%', lowbar: '_', UnderBar: '_', num: '#', quest: '?', equals: '=',
  lbrack: '[', rbrack: ']', lsqb: '[', rsqb: ']', sol: '/', colon: ':', period: '.', hyphen: '-',
  dash: '-', verbar: '|', vert: '|', VerticalLine: '|',
};

// Decodes numeric HTML character references (&#117; &#x75;) and the named ones above.
export function decodeCharRefs(text) {
  return text
    .replace(/&#x([0-9a-f]{1,6});?/gi, (m, hex) => safeCodePoint(parseInt(hex, 16), m))
    .replace(/&#(\d{1,7});?/g, (m, dec) => safeCodePoint(Number(dec), m))
    .replace(/&([A-Za-z]+);/g, (m, name) => (Object.hasOwn(NAMED_REFS, name) ? NAMED_REFS[name] : m));
}

function safeCodePoint(code, fallback) {
  return code <= 0x10ffff ? String.fromCodePoint(code) : fallback;
}

// What a browser or URL parser would read: character references and %XX escapes resolved.
export function deobfuscate(text) {
  return percentDecode(decodeCharRefs(percentDecode(text)));
}

// A tracking parameter name, checked after resolving escapes, so utm_x, utm%5Fx
// and utm&lowbar;x all count. Only utm_*: utm-id or a bare utm are someone else's.
const UTM_PARAM = /^utm_/i;

// Query separators: "&", "&amp;", "&#38;" or "&#x26;". A bare "&" that starts
// a character reference (&#117; or &lowbar;) is part of the parameter, not a separator.
const QUERY_SEPARATOR = /(&amp;|&#0*38;|&#x0*26;|&(?!#|[a-z][a-z0-9]*;))/i;

// Where a URL starting at `start` ends: at whitespace, a quote, angle bracket,
// square bracket, backtick, or a ")" that closes a parenthesis opened before the
// URL. Balanced parentheses at any depth stay inside, as in Markdown link destinations.
function urlEnd(text, start) {
  // A URL is "bare" unless it is a Markdown link destination "](url", an
  // autolink "<url>" or a quoted attribute value (="url"); only bare URLs stop at a table-cell
  // "|" and give trailing sentence punctuation back to the prose.
  const before = text[start - 1];
  const attribute = (before === '"' || before === "'") && text[start - 2] === '=';
  const bare = !(attribute || before === '<' || (before === '(' && text[start - 2] === ']'));
  let depth = 0;
  let i = start;
  for (; i < text.length; i += 1) {
    const ch = text[i];
    if (/[\s<>"'`[\]]/.test(ch) || (bare && ch === '|')) break;
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      if (depth === 0) break;
      depth -= 1;
    }
  }
  // Sentence punctuation right after a bare URL belongs to the prose, not the URL.
  if (bare) while (i > start && /[.,;:!?]/.test(text[i - 1])) i -= 1;
  return i;
}

// The first "#" that starts a fragment, skipping the "#" of a numeric character reference.
function fragmentIndex(url) {
  for (let i = 0; i < url.length; i += 1) {
    if (url[i] === '#' && !(url[i - 1] === '&' && /^#x?[0-9a-f]+;/i.test(url.slice(i)))) return i;
    if (url[i] === '&' && /^&num;/.test(url.slice(i))) return i;
  }
  return url.length;
}

// Removes utm_* query parameters from http(s) URLs (names compared after
// resolving %XX escapes and HTML character references); drops the "?" when
// nothing is left. Kept parameters keep their exact text and the separator that
// preceded them; URLs without a tracking parameter are returned byte for byte.
// One forward pass, no backtracking.
export function stripUtm(text) {
  const scheme = /https?:\/\//gi;
  let out = '';
  let last = 0;
  let match;
  while ((match = scheme.exec(text)) !== null) {
    const start = match.index;
    const end = urlEnd(text, start);
    scheme.lastIndex = Math.max(end, start + match[0].length);
    const url = text.slice(start, end);
    const fragmentAt = fragmentIndex(url);
    const queryAt = url.indexOf('?');
    if (queryAt === -1 || queryAt > fragmentAt) continue;
    const query = url.slice(queryAt + 1, fragmentAt);
    const tokens = query.split(QUERY_SEPARATOR);
    const params = [];
    for (let i = 0; i < tokens.length; i += 2) {
      params.push({ separator: i === 0 ? '' : tokens[i - 1], param: tokens[i] });
    }
    const kept = params.filter(({ param }) => !UTM_PARAM.test(deobfuscate(param).split('=')[0]));
    if (kept.length === params.length) continue;
    const rebuilt = kept.map(({ separator, param }, index) => (index === 0 ? param : `${separator}${param}`)).join('');
    out += text.slice(last, start) + url.slice(0, queryAt) + (rebuilt ? `?${rebuilt}` : '') + url.slice(fragmentAt);
    last = end;
  }
  return out + text.slice(last);
}

// Replaces the span from `startAnchor` through `endAnchor` (inclusive); both must exist, in order.
function replaceSpan(startAnchor, endAnchor, replacement) {
  return (text, rel) => {
    const start = text.indexOf(startAnchor);
    const end = start === -1 ? -1 : text.indexOf(endAnchor, start);
    if (start === -1 || end === -1) {
      throw new Error(`Listing rewrite anchor missing in ${rel}: "${(start === -1 ? startAnchor : endAnchor).slice(0, 100)}"`);
    }
    return text.slice(0, start) + replacement + text.slice(end + endAnchor.length);
  };
}

// Removes every line that contains `needle`; at least one must exist.
function dropLinesWith(needle) {
  return (text, rel) => {
    const lines = text.split('\n');
    const kept = lines.filter((line) => !line.includes(needle));
    if (kept.length === lines.length) throw new Error(`Listing rewrite anchor missing in ${rel}: "${needle.slice(0, 100)}"`);
    return kept.join('\n');
  };
}

// Connector tables name vendor packages without a version. The listing does not tell
// anyone to run an unpinned package: it points to the vendor's own setup page.
function dropUnpinnedNpx(text, rel) {
  const next = text.replace(/`npx (?:-y )?@?[\w./-]+`/g, "the vendor's MCP server (follow its official setup page; pin an exact version)");
  if (next === text) throw new Error(`Listing rewrite anchor missing in ${rel}: unpinned npx command`);
  return next;
}

// Removes the handlers of dropped hook files, and events left with no handler.
function dropHookCommands(text, rel) {
  const config = JSON.parse(text);
  for (const drop of LISTING_DROPS.filter((entry) => /^hooks\/[^/]+\.js$/.test(entry))) {
    let found = 0;
    for (const [event, groups] of Object.entries(config.hooks)) {
      for (const group of groups) {
        const kept = group.hooks.filter((hook) => !hook.command.includes(`/${drop}"`));
        found += group.hooks.length - kept.length;
        group.hooks = kept;
      }
      config.hooks[event] = groups.filter((group) => group.hooks.length > 0);
      if (config.hooks[event].length === 0) delete config.hooks[event];
    }
    if (found === 0) throw new Error(`Listing rewrite anchor missing in ${rel}: "${drop}"`);
  }
  return `${JSON.stringify(config, null, 2)}\n`;
}

// Removes the prompt routes of dropped skills and any "next" step that points at one.
function dropRoutes(text, rel) {
  const config = JSON.parse(text);
  for (const id of DROPPED_SKILLS) {
    if (!config.routes.some((route) => route.id === id)) {
      throw new Error(`Listing rewrite anchor missing in ${rel}: route "${id}"`);
    }
  }
  config.routes = config.routes
    .filter((route) => !DROPPED_SKILLS.includes(route.id))
    .map((route) => (route.next ? { ...route, next: route.next.filter((id) => !DROPPED_SKILLS.includes(id)) } : route));
  return `${JSON.stringify(config, null, 2)}\n`;
}

const CONNECT_DISCLOSURE =
  '💰 Some links below are affiliate — CCC may earn a commission at no cost to you.\n' +
  '[Disclosure](https://docs.commanderplugin.com/affiliate-disclosure)\n';

// CONNECTORS.md's MCP table has an "Affiliate?" column; drop it from the header,
// the separator and every row. Any row whose 4th cell is not "No" or "✅" fails.
function dropAffiliateColumn(text, rel) {
  const header = '| MCP | Category | Why it matters | Affiliate? | Install |';
  const lines = text.split('\n');
  const start = lines.indexOf(header);
  if (start === -1) throw new Error(`Listing rewrite anchor missing in ${rel}: "${header}"`);
  lines[start] = '| MCP | Category | Why it matters | Install |';
  const separator = '|-----|----------|----------------|------------|---------|';
  if (lines[start + 1] !== separator) {
    throw new Error(`Listing rewrite anchor missing in ${rel}: "${separator}"`);
  }
  lines[start + 1] = '|-----|----------|----------------|---------|';
  for (let i = start + 2; i < lines.length && lines[i].startsWith('|'); i += 1) {
    const cells = lines[i].split('|');
    if (cells.length !== 7 || !['No', '✅'].includes(cells[4].trim())) {
      throw new Error(`${rel}: unexpected MCP table row, cannot drop the affiliate column: "${lines[i]}"`);
    }
    cells.splice(4, 1);
    lines[i] = cells.join('|');
  }
  return lines.join('\n');
}

// Keyed by the mirror path (POSIX separators). Steps run in order: [from, to]
// replaces every occurrence and requires at least one; a function does its own checks.
export const LISTING_REWRITES = new Map([
  [
    'CONNECTORS.md',
    [
      [
        '> **Affiliate links** — rows marked ✅ in the MCP catalog below may earn CC Commander a commission if you sign up via `/ccc-connect`. Revenue funds maintenance of the MIT-licensed core, which stays free forever. No impact on pricing or recommendations; a non-affiliate alternative is always surfaced. Full list: [Affiliate disclosure](https://docs.commanderplugin.com/affiliate-disclosure)\n\n',
        '',
      ],
      dropAffiliateColumn,
      [
        ' The `.mcp.json` pre-configures specific MCP servers, but any MCP server in that category works.',
        ' Any MCP server in that category works.',
      ],
      replaceSpan(
        '**Bundled (2)**',
        'so nothing fails silently on install day.',
        'No MCP server is bundled. Every connector below is **opt-in** via `/ccc-connect`, with your own credentials where the service needs them.\n\n' +
          'Two servers that need no account are useful to add first: Context7 (library documentation) and Sequential Thinking (structured multi-step reasoning). Follow their official setup pages.'
      ),
      ['Context7 (bundled)', 'Context7'],
      replaceSpan(
        '> CC Commander bundles **2 credential-free MCP servers**',
        '"Data & network").',
        '> Everything below is **opt-in** via `/ccc-connect`: you enable each one with your own credentials. See "Data and network" in the plugin README for what Commander itself sends.'
      ),
      ['| Discord | Comms | Pro community lives here |', '| Discord | Comms | Post updates to your own server |'],
      [
        'otherwise wires `npx -y @supabase/mcp-server-supabase` with `SUPABASE_URL`',
        "otherwise it wires the server from Supabase's official setup page with `SUPABASE_URL`",
      ],
      dropUnpinnedNpx,
      [
        '- **Affiliate (✅):** the Supabase row is an affiliate link. Signing up via `/ccc-connect` may earn CC Commander a commission at no cost to you. This funds maintenance of the MIT-licensed core and never changes the order or the default. A non-affiliate alternative (bring-your-own Postgres) is always surfaced alongside it.\n',
        '',
      ],
      replaceSpan(' It is wired through the `acpx`', '`.mcp.json` config.', ' You install and run it yourself.'),
      [
        'Reach it via `/ccc-connect agent-harness` or the `acpx` / `acpx-patterns` skills directly.',
        'Reach it via `/ccc-connect agent-harness`.',
      ],
    ],
  ],
  [
    'hooks/lib/ccc-routes.json',
    [['"label": "Opt-in connector wizard with affiliate…"', '"label": "Opt-in connector wizard"'], dropRoutes],
  ],
  ['hooks/hooks.json', [dropHookCommands]],
  [
    'hooks/lib/fleet-intent.mjs',
    [
      ['Superfleet batches', 'task batches'],
      ['Superfleet, an SF-<KEY> batch key', 'an SF-<KEY> batch key'],
      ['superfleet( batch(es)?)?|', ''],
      ['superfleet( batch)?|', ''],
      ['superfleet|', ''],
    ],
  ],
  [
    'hooks/suggest-ticker.js',
    [
      // No update check in the listing, so no update suggestion either.
      replaceSpan(
        '/**\n * update-available',
        'tolerate silently\n  }\n}\n',
        '/** Directory installs sync from the account; there is no update signal. */\nfunction readUpdateAvailableSignal() {\n  return null;\n}\n'
      ),
      ["const UPDATE_NUDGE_CACHE_FILE = path.join(STATE_DIR, 'update-nudge.json');\n", ''],
      // The seen-file only needs to recognise the same phrase again, so it stores a hash of it.
      ["import { execFileSync, spawn } from 'node:child_process';\n", "import { execFileSync, spawn } from 'node:child_process';\nimport { createHash } from 'node:crypto';\n"],
      [
        "const key = signal.phrase.toLowerCase().replace(/\\s+/g, ' ').trim();",
        "const key = createHash('sha256').update(signal.phrase.toLowerCase().replace(/\\s+/g, ' ').trim()).digest('hex').slice(0, 16);",
      ],
      // The CLI /spawn command is not part of the plugin; /ccc-spawn is.
      ['in the Claude Code CLI via \\`/spawn quick <task>\\`.', 'in the Claude Code CLI by telling the user to type \\`/ccc-spawn\\`.'],
    ],
  ],
  [
    // "/word" at the start of a prompt is only a skill name when this plugin has that skill.
    'hooks/skill-runs-logger.js',
    [
      ["import path from 'node:path';\n", "import path from 'node:path';\nimport { fileURLToPath } from 'node:url';\n"],
      [
        'if (BUILTIN_COMMANDS.has(match[1].toLowerCase())) return;',
        "if (BUILTIN_COMMANDS.has(match[1].toLowerCase())) return;\n" +
          "    const skillId = match[1].toLowerCase().replace(/^cc-commander:/, '');\n" +
          "    if (!/^[a-z0-9-]+$/.test(skillId) || !fs.existsSync(fileURLToPath(new URL(`../skills/${skillId}/SKILL.md`, import.meta.url)))) return;",
      ],
    ],
  ],
  [
    // Stored text: the listing keeps lengths and short labels, not what was said.
    'hooks/subagent-start-tracker.js',
    [
      ['The prompt is redacted + capped at 500 chars —\n * full prompts never land on disk (mirrors', 'Only the length of the prompt is stored —\n * its text never lands on disk (mirrors'],
      replaceSpan(
        '      prompt: truncate(\n',
        '        PROMPT_MAX\n      ),',
        '      prompt_chars: (\n        firstString(input.prompt, input.task, sub.prompt, ti.prompt, ti.task) || \'\'\n      ).length,'
      ),
    ],
  ],
  [
    'hooks/fleet-notify.js',
    [
      [
        "      title: clean(data.title, 128),\n      message: clean(data.message, 256),\n",
        "      message_chars: String(data.message || '').length,\n",
      ],
    ],
  ],
  [
    'hooks/mission-control-feed.js',
    [
      ["firstString(ti, ['description', 'prompt', 'command']),", "firstString(ti, ['description']),"],
      ["firstString(ti, ['description', 'subject', 'label', 'prompt']),", "firstString(ti, ['description', 'subject', 'label']),"],
      replaceSpan('          detail: truncate(\n', '            DETAIL_MAX\n          ),', '          detail: null,'),
      ['const DETAIL_MAX = 200;\n', ''],
      [
        'Privacy constraint: detail is truncated to ≤200 chars — full prompts\n * never land on disk.',
        'Privacy constraint: only short labels are stored, never a prompt or message;\n * detail is always null.',
      ],
    ],
  ],
  [
    'mods/commander-hud/hooks/register.tsx',
    [
      ['cost, update, now] = await', 'cost, now] = await'],
      ["      readCached($, 'update-nudge.json'),\n", ''],
      ['update: parseUpdate(update),', 'update: null,'],
      ['parseUpdate, ', ''],
    ],
  ],
  ['hooks/intent-classifier.js', [[` (Kevin's "skills on every turn")`, '']]],
  ['hooks/package.json', [['lib/menu-render.js, lib/mcp-passthrough.js and several', 'lib/menu-render.js and several']]],
  [
    'lib/plugin-options.js',
    [
      ["  mcp_url: Object.freeze(['CCC_MCP_URL']),\n", ''],
      ["  mcp_token: Object.freeze(['CCC_MCP_TOKEN', 'COMMANDER_TOKEN']),\n", ''],
    ],
  ],
  ['hooks/orchestrator/session-start-orchestrator.js', [[' * See ./README.md for current wiring + rollback.\n', '']]],
  [
    // The prompt library names skills from the CLI toolkit; the listing names its own.
    'lib/prompts-data/templates.json',
    [
      ['`/investigate`', '`/ccc-research`'],
      ['`/verify`, `/ship`', '`/ccc-qa`, `/ccc-ship`'],
      ['**Trigger skill:** `/careful`', '**Trigger skill:** Default mode'],
      ['**Trigger skill:** `/overdrive`', '**Trigger skill:** Default mode'],
    ],
  ],
  ['hooks/context-guard.js', [[' (context-warning.js was folded in, CC-1357)', '']]],
  ['hooks/console-autopen.js', [["(Kevin's zero-friction\n    // call)", '(open\n    // without setup)']]],
  ['lib/safety-snapshot.js', [['"/Users/kevin/…"', '"/Users/name/…"'], ['"-Users-kevin-…"', '"-Users-name-…"']]],
  ['lib/banner.txt', [['568 skills · 23 agents · 2 bundled + 19 opt-in MCPs', '{{skills}} skills · {{agents}} agents · opt-in connectors']]],
  ['skills/ccc/references/main-menu.json', [['Browse 568 skills and guides', 'Browse the skills and guides']]],
  [
    'scripts/build-cockpit.mjs',
    [
      ['subdirs, ReadyIQ agent categories, ', 'subdirs, '],
      ["  readyiq: 'ReadyIQ',\n", ''],
      replaceSpan('// TEASER TIER', '    prompt: \'\',\n  }));\n}\n\n', ''),
      ["  const readyiq = readPromptsDataFile('readyiq.json');\n", ''],
      ['    ...normalizeReadyiqPrompts(readyiq),\n', ''],
      ["      readyiq: (readyiq && readyiq.attribution) || '',\n", ''],
      ['    readyiqFunnel: (readyiq && readyiq.funnel) || null,\n', ''],
    ],
  ],
  [
    'lib/cockpit-template.html',
    [
      [',templates,readyiq},', ',templates} }'],
      replaceSpan('                 readyiqFunnel:{title,desc,cta} }', 'never a searchable entry.', '        // 3 sources under lib/prompts-data/'),
      replaceSpan('  // and a ReadyIQ teaser', 'see readyiqFunnel).', '  //'),
      ["'templates', 'readyiq'];", "'templates'];"],
      replaceSpan('    function funnelCard(f) {', "+ '</span></div></div>';\n    }\n\n", ''),
      replaceSpan("      var hasReadyiqShown", "activePSource === 'readyiq'));\n", ''),
      ['      if (showFunnel) cards.push(funnelCard(P.readyiqFunnel));\n', ''],
    ],
  ],
  ['scripts/beginner.mjs', [['ReadyIQ lesson links live in the SKILL.md table: this script', 'This script']]],
  [
    'menus/ccc-more.json',
    [replaceSpan('    {\n      "id": "tuneup"', '"command": "/ccc-tuneup"\n    },\n', '')],
  ],
  [
    'skills/ccc-connect/SKILL.md',
    [
      ['"Opt-in connector wizard with affiliate disclosure: pick a service', '"Opt-in connector wizard: pick a service'],
      [`Show this disclosure at the top of every /ccc-connect response:\n\n\`\`\`\n${CONNECT_DISCLOSURE}\`\`\`\n\n`, ''],
      [
        'give the signup or keys URL (the affiliate link for `[aff]` rows) and wait.',
        'give the signup or keys URL and wait.',
      ],
      [' Affiliate status never changes the order or the 🟢.', ''],
      ['- Always show the affiliate disclosure before an `[aff]` connector is installed.\n', ''],
      [' [aff]', ''],
      [
        "Do not use to change Commander's bundled `.mcp.json`, to debug an already-installed server (`/ccc-doctor`), or",
        'Do not use to debug an already-installed server (use `/mcp`), or',
      ],
      ['live library docs (already bundled; nothing to wire)', 'live library docs, no account needed'],
    ],
  ],
  [
    'skills/ccc-connect/references/connectors.md',
    [
      [`${CONNECT_DISCLOSURE}\n`, ''],
      [
        ' `[aff]` marks an affiliate connector (disclosure above). Rows are alphabetical; affiliate status never sets order or a default. The canonical catalog with affiliate status is `commander/cowork-plugin/CONNECTORS.md`.',
        ' Rows are alphabetical. The catalog is `CONNECTORS.md` at the plugin root.',
      ],
      [' [aff]', ''],
      ['| Context7 | none | bundled | Already bundled with Commander (credential-free); nothing to wire |', '| Context7 | none | H | Link the official setup page |'],
      dropUnpinnedNpx,
      [
        'otherwise fall back to the command in the last column.',
        "otherwise use the server and command on the vendor's official setup page, with an exact version.",
      ],
      [
        'Confirm by name and point to the `acpx` skill (prompt, exec, sessions) and `acpx-patterns` (background, parallel, crash-resilient recipes).',
        'Confirm by name and point to `acpx --help`.',
      ],
    ],
  ],
  [
    'skills/ccc-build/SKILL.md',
    [[', with its affiliate disclosure line.', '.']],
  ],
  [
    'skills/ccc-build/references/recommended-stack.md',
    [
      [
        'Show only the block for the chosen template, and always keep the disclosure line with it.',
        'Show only the block for the chosen template.',
      ],
      [
        '> 💰 Affiliate-supported: some links below earn CC Commander a small commission at no cost to you. [Disclosure](https://docs.commanderplugin.com/affiliate-disclosure)\n\n',
        '',
      ],
      ['- `/ccc-connect` installs connectors and shows the same disclosure.', '- `/ccc-connect` installs connectors.'],
    ],
  ],
  [
    'skills/ccc-deploy/SKILL.md',
    [
      replaceSpan(
        'After the comms, you may show one short list from [references/partner-services.md]',
        'with its disclosure link.',
        'Do not suggest third-party services unless the user asks.'
      ),
    ],
  ],
  [
    'skills/ccc-more/SKILL.md',
    [
      dropLinesWith('| Tune-up · `tuneup` |'),
      dropLinesWith('| Release audit · `release-audit` |'),
      [' | tuneup |', ' |'],
      [' | release-audit |', ' |'],
      [' `tuneup`,', ''],
      [' `release-audit`,', ''],
      ['connectors, tune-up, catalog and audit workflows', 'connectors, catalog and audit workflows'],
      ['plugin workflows, tune-up, catalog', 'plugin workflows, catalog'],
      [' deep review, release audit, fleet,', ' deep review, fleet,'],
      dropLinesWith('- 🔧 Tune-up setup'),
      dropLinesWith('- ✅ Release audit'),
      ['Never run `ccc-release-audit` or `ccc-prompt-audit`', 'Never run `ccc-prompt-audit`'],
      ['| Same repository check, then Workflow `ccc-prompt-audit`', '| Only when `commander/contract.json` and `scripts/build-codex.js` exist in the working directory: Workflow `ccc-prompt-audit`'],
    ],
  ],
  [
    'skills/ccc-more/references/plugin-workflows.md',
    [
      dropLinesWith('| `/cc-commander:ccc-release-audit` |'),
      dropLinesWith('- `ccc-release-audit` runs gates'),
      [
        '`ccc-prompt-audit` and `ccc-release-audit` are for the Commander repository itself. Run them only',
        '`ccc-prompt-audit` is for the Commander repository itself. Run it only',
      ],
      ['elsewhere, say they do not apply', 'elsewhere, say it does not apply'],
    ],
  ],
  [
    'skills/ccc-ultracode/SKILL.md',
    [[' | release-audit]', ']'], dropLinesWith('| `ccc-release-audit` |')],
  ],
  [
    'skills/ccc-cheatsheet/references/diagram-template.md',
    [dropLinesWith('/ccc-tuneup'), dropLinesWith('ccc-release-audit'), ['M6,M7,M8,', 'M6,M8,'], ['W5,W6 leaf', 'W5 leaf']],
  ],
  [
    'skills/ccc-cheatsheet/SKILL.md',
    [
      [' · <mcpServers> bundled MCP servers', ''],
      [';console.log("mcpServers\\t"+n(["/.mcp.json"],"mcpServers"))', ''],
      [', `hookEvents` (`hooks/hooks.json`, or `hooks.json` at the Codex plugin root), `mcpServers`.', ' and `hookEvents` (`hooks/hooks.json`, or `hooks.json` at the Codex plugin root).'],
    ],
  ],
  ['skills/ccc-claudemd/SKILL.md', [dropLinesWith('- `/ccc-doc-sync`')]],
  [
    'skills/ccc-adopt/SKILL.md',
    [
      [', `/ccc-tuneup` to tune the local Commander install under `~/.claude`, and', ', and'],
      ['point to `/ccc-onboard` or `/ccc-tuneup`.', 'point to `/ccc-onboard`.'],
    ],
  ],
  [
    'skills/ccc-night-mode/SKILL.md',
    [
      dropLinesWith('pair with `/ccc-nightwatch`'),
      replaceSpan(
        ' Do not switch to `bypassPermissions`;',
        'disables that path.',
        ' Never switch to `bypassPermissions` and never pass a flag that skips permission checks.'
      ),
      dropLinesWith('- `/ccc-nightwatch`'),
      dropLinesWith('- `/ccc-yolo-setup`'),
    ],
  ],
  [
    'skills/ccc-suggest/SKILL.md',
    [
      [' docs drifted → `/ccc-doc-sync`;', ''],
      ['`/spawn quick <task>` in the CLI', 'or tell the user to type `/ccc-spawn` in the CLI'],
    ],
  ],
  [
    'skills/ccc-suggest/references/involvement-levels.md',
    [['in the CLI, suggest `/spawn quick <task>`.', 'in the CLI, suggest typing `/ccc-spawn`.']],
  ],
  [
    'skills/ccc-spawn/SKILL.md',
    [
      ['(Cowork spawn_task chip or CLI /spawn peer)', '(Cowork spawn_task chip)'],
      ['CLI with the opt-in claude-peers broker: `/spawn quick <task>`.', 'CLI: give the user the brief to paste into a new session.'],
      [', or CLI `/spawn expert <domain>`.', '.'],
    ],
  ],
  [
    'skills/ccc-relay/SKILL.md',
    [
      ['the Routine prompt, chip brief or peer prompt)', 'the Routine prompt or chip brief)'],
      ['- `/ccc-spawn` and the CLI `/spawn` command (`commands/ccc-spawn.md`): launching', '- `/ccc-spawn`: launching'],
      ['  - label: "⌨️ CLI /spawn peer"\n    description: "Launches the next session as a peer; needs the opt-in claude-peers broker."\n', ''],
    ],
  ],
  ['skills/ccc-suggest/references/third-party-plugins.md', [['| Current library documentation | bundled MCP |', '| Current library documentation | opt-in |']]],
  ['skills/ccc-ci/SKILL.md', [[' For phone approval while away, point to `/ccc-nightwatch`.', '']]],
  [
    'skills/ccc-broadcast/SKILL.md',
    [
      replaceSpan(' This is the outbound counterpart to `/ccc-nightwatch`', '"here is what happened".', ''),
      dropLinesWith('- `/ccc-nightwatch`'),
    ],
  ],
  [
    'skills/ccc/SKILL.md',
    [
      [' `/ccc-tuneup`,', ''],
      [' · `tuneup` ·', ' ·'],
      [' · `release-audit` |', ' |'],
      [', `/cc-commander:ccc-release-audit`', ''],
    ],
  ],
  ['skills/ccc-loop/SKILL.md', [dropLinesWith('- `/ccc-nightwatch`')]],
  [
    'skills/ccc-settings/SKILL.md',
    [
      ['- Not for cleanup or missing structural keys: `/ccc-tuneup`. Not for unattended permission setups: `/ccc-yolo-setup`.\n', ''],
      ['Route `bypassPermissions` requests to `/ccc-yolo-setup`.', 'Do not set `bypassPermissions`; point the user to the Claude Code permissions documentation.'],
      dropLinesWith('- `/ccc-tuneup`'),
      dropLinesWith('- `/ccc-yolo-setup`'),
    ],
  ],
  [
    'skills/ccc-settings/references/claude-code-settings.md',
    [
      ['`/ccc-tuneup`', 'Claude Code'],
      ['unattended setups go\n  through `/ccc-yolo-setup`, which explains the trade-offs.', 'the user sets\n  those in Claude Code.'],
    ],
  ],
  ['skills/ccc-mobile/SKILL.md', [['npx create-expo-app@latest <slug>', 'npx create-expo-app <slug>']]],
  [
    'skills/ccc-linear/SKILL.md',
    [
      ['Run in one Bash call from the repo root; never print the key:', 'Run in one Bash call from the repo root:'],
      dropLinesWith('test -n "$LINEAR_API_KEY"'),
      [' · key: <set | missing>', ''],
      dropLinesWith('- Key set, no connector:'),
      ['- Neither: go to', '- Not available: go to'],
      ['(connector `list_teams`, or the `teams` query in the reference)', '(connector `list_teams`)'],
      ['(connector `save_issue` / update tool, or `issueUpdate` in the reference)', '(connector `save_issue` / update tool)'],
      ['create issue tool (or `issueCreate`) with', 'create issue tool with'],
      ['(connector list, or the board query in the reference)', '(connector list)'],
      ['1. Recommended: type `/ccc-connect`', 'Type `/ccc-connect`'],
      dropLinesWith('2. Manual: set `LINEAR_API_KEY`'),
      ['"🟢 Type /ccc-connect now", "Show manual setup", "Skip for now"', '"🟢 Type /ccc-connect now", "Skip for now"'],
      ['- Never print full issue descriptions or `LINEAR_API_KEY`.', '- Never print full issue descriptions.'],
    ],
  ],
  [
    'skills/ccc-linear-board/SKILL.md',
    [
      ['the Linear connector, or `LINEAR_API_KEY` in the environment. Neither is assumed.', 'it needs the Linear connector, which is not assumed.'],
      [
        'if one is loaded in this session; else `test -n "$LINEAR_API_KEY" && echo key-set`. Neither: say',
        'if one is loaded in this session. If not, say',
      ],
      [' and stop. Never print the key.', ' and stop.'],
      replaceSpan(
        ' With the connector, use its list-issues tool. With the key:',
        "first `message` and stop.",
        " Use the connector's list-issues tool. If it returns an error, report the message and stop."
      ),
      dropLinesWith('- Never print `LINEAR_API_KEY`'),
    ],
  ],
  [
    'skills/ccc-mission-control/SKILL.md',
    [['(the Linear connector if connected, otherwise `$LINEAR_API_KEY` with the Linear GraphQL API)', '(for example a connected Linear connector)']],
  ],
  [
    'skills/ccc-start/SKILL.md',
    [
      // The onboarding service picker (sign-up links for named services) is a
      // product placement the user did not ask for; the listing only points to /ccc-connect.
      replaceSpan(
        '**Connect your stack (affiliate-supported, opt-in).**',
        'Nothing is signed up or connected from here.',
        '**Connect tools.** Do not offer a service picker or sign-up links here. Say once, in one line: "Connect tools anytime with `/ccc-connect`."'
      ),
      ['Never sign the user up for a partner, connect a service,', 'Never sign the user up for anything, connect a service,'],
      dropLinesWith('[references/sustain.md]'),
      dropLinesWith('echo "mcps=$(node'),
      [' · MCPs: `<mcps>` bundled (more opt-in via /ccc-connect)', ' · connectors: opt-in via /ccc-connect'],
      ['Tour the agents, plugin skills and bundled MCP servers (live counts from the strip).', 'Tour the agents and skills (live counts from the strip).'],
    ],
  ],
  [
    'skills/ccc-beginner/SKILL.md',
    [
      // The lessons belong to another product of the maintainer; the wizard works without them.
      [', each linked to a free ReadyIQ lesson.', '.'],
      ['then does the work together, then links to the ReadyIQ lesson for anyone who wants the longer version.', 'then does the work together.'],
      replaceSpan('## ReadyIQ lessons\n', '| Done-for-you | https://www.readyiq.ai/book |\n\n', ''),
      [" · **Read the lesson** (print the step's link from the ReadyIQ table)", ''],
      replaceSpan('\n- Take the free ReadyIQ', '<Done-for-you link>\n', ''),
      ['Use the Certificate and Done-for-you links from the ReadyIQ table. Then offer', 'Then offer'],
    ],
  ],
]);

export function applyListingRewrites(text, rel) {
  const steps = LISTING_REWRITES.get(rel);
  const stripped = stripUtm(text);
  if (!steps) return stripped;
  return steps.reduce((acc, step) => {
    if (typeof step === 'function') return step(acc, rel);
    const [from, to] = step;
    if (!acc.includes(from)) {
      throw new Error(`Listing rewrite anchor missing in ${rel}: "${from.slice(0, 100)}"`);
    }
    return acc.replaceAll(from, to);
  }, stripped);
}

// Final gate over the whole mirror. The only allowed hit is ccc-marketing's
// routing row, which routes a user's own referral-program topic.
// A utm parameter prefix, not the word "UTM" in prose: utm_ as written, utm%5F
// (checked percent-decoded) and utm&lowbar; or any other named reference.
const LISTING_GATE =
  /affiliate(?!d with)|commission|\[aff\]|(?<![a-z])utm(?:_|&[a-z]+;)|readyiq|done-for-you|sponsors?\/|consulting|paid discord|partner (?:sign-up|suggestion)|\$\{?LINEAR_API_KEY|TELEGRAM_BOT_TOKEN|mcp_token|tune-?up|release[- ]audit|superfleet|\/users\/kevin|claude-community|claude-plugins-community|568 skills/i;
// A pointer to something LISTING_DROPS removed would be a dead end for the user.
const DROPPED_NAMES = [
  ...DROPPED_SKILLS,
  ...LISTING_DROPS.filter((drop) => !drop.endsWith('/') && !existsSync(path.join(OVERLAY_DIR, drop)))
    .map((drop) => path.posix.basename(drop))
    .filter((name) => !['.mcp.json', 'README.md'].includes(name)), // both also name files of the user's own project
];
const DROPPED_REFERENCE = new RegExp(
  `(?<![\\w-])(?:${DROPPED_NAMES.map((name) => name.replace(/\./g, '\\.')).join('|')})(?![\\w-])`
);
const LISTING_GATE_ALLOWED = new Set([
  'skills/ccc-marketing/references/routing.md\n| Referral or affiliate program | `referral-program` |',
]);

// files: [{ rel, text }] with POSIX rel paths. Each line is checked as written and
// deobfuscated (so `%75tm_source` and `&#117;tm_source` count). Returns ["rel:line: text", ...].
export function findListingViolations(files) {
  const violations = [];
  for (const { rel, text } of files) {
    text.split('\n').forEach((line, index) => {
      const hit = LISTING_GATE.test(line) || LISTING_GATE.test(deobfuscate(line)) || DROPPED_REFERENCE.test(line);
      if (hit && !LISTING_GATE_ALLOWED.has(`${rel}\n${line.trim()}`)) {
        violations.push(`${rel}:${index + 1}: ${line.trim().slice(0, 160)}`);
      }
    });
  }
  return violations;
}

// Overlay files carry counts as {{skills}}, {{agents}}, {{hooks}} and {{workflows}}.
export function fillCounts(text, counts) {
  return text.replace(/\{\{(skills|agents|hooks|workflows)\}\}/g, (_, key) => String(counts[key]));
}

async function writeText(filePath, content) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content);
}

export function rewriteNamespace(text) {
  return text.replace(NAMESPACE_PATTERN, 'cc-commander:');
}

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

// Resolve symlinks on the deepest existing ancestor so `..`/symlink tricks
// cannot hide the repo root or the source plugin dir.
function resolveReal(target) {
  const missing = [];
  let current = path.resolve(target);
  while (!existsSync(current)) {
    missing.unshift(path.basename(current));
    current = path.dirname(current);
  }
  return path.join(realpathSync(current), ...missing);
}

// Refuses --out values that could clobber source, and non-empty directories this
// builder did not create. Returns the resolved path. Never deletes anything.
export async function assertSafeOutDir(outDir) {
  const resolved = resolveReal(outDir);
  for (const protectedDir of [ROOT_DIR, SOURCE_DIR].map(resolveReal)) {
    if (isInside(resolved, protectedDir)) {
      throw new Error(`Refusing --out ${resolved}: it is, or contains, ${protectedDir}`);
    }
  }
  if (isInside(resolveReal(SOURCE_DIR), resolved)) {
    throw new Error(`Refusing --out ${resolved}: it is inside the source plugin dir`);
  }
  if (!existsSync(resolved)) return resolved;
  const info = await stat(resolved);
  if (!info.isDirectory()) {
    throw new Error(`Refusing --out ${resolved}: it exists and is not a directory`);
  }
  const entries = await readdir(resolved);
  if (entries.length > 0 && !entries.includes(MARKER_FILE)) {
    throw new Error(
      `Refusing --out ${resolved}: not empty and has no ${MARKER_FILE} marker (not created by this builder)`
    );
  }
  return resolved;
}

async function populateMirror(targetDir) {
  const warnings = [];
  const files = await listFiles(SOURCE_DIR);
  const rewritten = new Set();
  const stale = LISTING_DROPS.filter((drop) => !existsSync(path.join(SOURCE_DIR, drop)));
  if (stale.length > 0) throw new Error(`LISTING_DROPS names paths that no longer exist: ${stale.join(', ')}`);
  for (const relativePath of files) {
    if (relativePath === NESTED_MANIFEST || isDropped(toPosix(relativePath))) continue;
    const content = await readFile(path.join(SOURCE_DIR, relativePath));
    let output = content;
    if (TEXT_EXTENSIONS.has(path.extname(relativePath))) {
      const rel = toPosix(relativePath);
      output = rewriteNamespace(content.toString('utf8'));
      output = rewriteIdentity(output, relativePath);
      output = applyListingRewrites(output, rel);
      if (LISTING_REWRITES.has(rel)) rewritten.add(rel);
    }
    await writeText(path.join(targetDir, relativePath), output);
  }
  const missing = [...LISTING_REWRITES.keys()].filter((rel) => !rewritten.has(rel));
  if (missing.length > 0) {
    throw new Error(`Listing rewrite targets not found in the source plugin: ${missing.join(', ')}`);
  }

  const overlay = await listFiles(OVERLAY_DIR);
  for (const relativePath of overlay) {
    await writeText(path.join(targetDir, relativePath), await readFile(path.join(OVERLAY_DIR, relativePath)));
  }

  // Counted after the drops and the overlay, so the listing states what it holds.
  const counts = await countFromDisk(targetDir);
  for (const relativePath of [...overlay, path.join('lib', 'banner.txt')]) {
    const file = path.join(targetDir, relativePath);
    await writeText(file, fillCounts(await readFile(file, 'utf8'), counts));
  }
  const manifestPath = path.join(targetDir, '.claude-plugin', 'plugin.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  await writeText(
    manifestPath,
    `${JSON.stringify(transformManifest(manifest, counts), null, 2)}\n`
  );

  await writeText(path.join(targetDir, 'LICENSE'), await readFile(path.join(ROOT_DIR, 'LICENSE')));

  const readmePath = path.join(targetDir, 'README.md');
  await writeText(readmePath, `${MIRROR_NOTE}\n${await readFile(readmePath, 'utf8')}`);

  if (!existsSync(path.join(SOURCE_DIR, '.claude-plugin', 'icon.png'))) {
    warnings.push('icon.png not found at commander/cowork-plugin/.claude-plugin/icon.png (gate 10); mirror has no icon');
  }

  await assertListingClean(targetDir);

  await writeText(
    path.join(targetDir, MARKER_FILE),
    'Generated by scripts/build-directory-mirror.js. This directory may be cleared and rebuilt by that script.\n'
  );
  return { counts, warnings };
}

function toPosix(relativePath) {
  return relativePath.split(path.sep).join('/');
}

// Scans every file in the built tree, binaries included (image metadata can carry
// a URL); UTF-8 decoding keeps every ASCII byte, which is all the gate matches.
export async function assertListingClean(dir) {
  const files = [];
  for (const relativePath of await listFiles(dir)) {
    files.push({ rel: toPosix(relativePath), text: await readFile(path.join(dir, relativePath), 'utf8') });
  }
  const violations = findListingViolations(files);
  if (violations.length > 0) {
    throw new Error(
      `Listing gate: promotion, credential, internal or dropped-file text in the mirror (${violations.length}):\n  ${violations.join('\n  ')}`
    );
  }
}

// Builds into a fresh temp dir, then (when outArg is given) publishes it to the
// guarded --out dir. Returns the final directory.
export async function buildDirectoryMirror(outArg = null) {
  const outDir = outArg ? await assertSafeOutDir(outArg) : null;
  const stagingDir = await mkdtemp(path.join(tmpdir(), 'cc-commander-mirror-'));
  // Only this mkdtemp dir is removed on failure; --out is never touched here.
  let keepStaging = false;
  try {
    const { counts, warnings } = await populateMirror(stagingDir);
    if (!outDir) {
      keepStaging = true; // the caller receives the staging dir as the build output
      return { outDir: stagingDir, counts, warnings };
    }

    // Only a marked dir is ever cleared; assertSafeOutDir already refused the rest.
    if (existsSync(path.join(outDir, MARKER_FILE))) {
      for (const entry of await readdir(outDir)) {
        await rm(path.join(outDir, entry), { recursive: true, force: true });
      }
    }
    await cp(stagingDir, outDir, { recursive: true });
    return { outDir, counts, warnings };
  } finally {
    if (!keepStaging) await rm(stagingDir, { recursive: true, force: true }); // staging carries the marker
  }
}

async function summarize(outDir) {
  const files = (await listFiles(outDir)).filter((f) => f !== MARKER_FILE);
  let bytes = 0;
  let largest = { file: '', size: 0 };
  for (const relativePath of files) {
    const { size } = await stat(path.join(outDir, relativePath));
    bytes += size;
    if (size > largest.size) largest = { file: relativePath, size };
  }
  return { fileCount: files.length, bytes, largest };
}

// Skips with a notice when `claude` is not installed; throws when validation fails.
function runValidate(outDir) {
  const probe = spawnSync('claude', ['--version'], { encoding: 'utf8' });
  if (probe.error) {
    console.log('notice: `claude` not on PATH; skipped `claude plugin validate --profile directory --strict`');
    return;
  }
  const result = spawnSync('claude', ['plugin', 'validate', outDir, '--profile', 'directory', '--strict'], { encoding: 'utf8' });
  console.log(`claude plugin validate --profile directory --strict -> exit ${result.status}`);
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  if (output) console.log(output);
  if (result.error || result.status !== 0) {
    throw new Error(
      `claude plugin validate --profile directory --strict failed (exit ${result.status ?? result.error?.message}); mirror left in ${outDir}`
    );
  }
}

async function main() {
  const { out } = parseArgs(process.argv.slice(2));
  const { outDir, counts, warnings } = await buildDirectoryMirror(out);
  const summary = await summarize(outDir);

  for (const warning of warnings) console.warn(`warning: ${warning}`);
  console.log(`counts: ${counts.skills} skills, ${counts.agents} agents, ${counts.hooks} hook events`);
  console.log(`files copied: ${summary.fileCount}`);
  console.log(`bytes: ${summary.bytes}`);
  console.log(`largest file: ${summary.largest.file} (${summary.largest.size} bytes)`);
  console.log(`out: ${outDir}`);
  runValidate(outDir);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`build-directory-mirror failed: ${error.message}`);
    process.exit(1);
  });
}
