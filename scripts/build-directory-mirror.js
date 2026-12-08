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
  };
}

// Listing copy from DIRECTORY.md ("Description"), counts substituted.
export function buildDescription({ skills, agents, hooks }) {
  return (
    `CC Commander adds a guided PM layer to Claude Code: ${skills} \`/ccc-*\` workflows, ` +
    `${agents} specialist agents and ${hooks} lifecycle hooks that route each prompt to the right ` +
    'skill or agent and end every step with a short multiple-choice next-step menu. ' +
    'It loads most skills on demand (about 3k tokens at session start, down from 6.7k), shows 5-hour and 7-day usage limits ' +
    'in the status line, and keeps a local knowledge base of lessons. MIT, free, source readable.'
  );
}

export function transformManifest(manifest, counts) {
  const keywords = (manifest.keywords ?? []).filter((k) => !FABLE_WORDING.test(k));
  const next = {
    ...manifest,
    name: MIRROR_NAME,
    displayName: MIRROR_DISPLAY_NAME,
    description: buildDescription(counts),
    repository: MIRROR_REPOSITORY,
    keywords,
  };
  if (FABLE_WORDING.test(next.description)) {
    throw new Error('Mirror description still contains "Fable"');
  }
  return next;
}

// Install strings that name the monorepo plugin; rewritten to the directory listing.
const README_REWRITES = [
  [
    '/plugin install commander --marketplace KevinZai/commander',
    '/plugin install cc-commander@claude-community',
  ],
  [
    'This adds the `commander-hub` marketplace from `KevinZai/commander` and installs the plugin. On older builds:',
    'This installs the plugin from the `claude-community` marketplace. If that marketplace is not added yet:',
  ],
  [
    '/plugin marketplace add KevinZai/commander\n/plugin install commander',
    'claude plugin marketplace add anthropics/claude-plugins-community\nclaude plugin install cc-commander@claude-community',
  ],
  [
    'claude plugin marketplace update commander-hub && claude plugin update commander',
    'claude plugin marketplace update claude-community && claude plugin update cc-commander',
  ],
  [
    '2. Click **Add → Add marketplace** → enter `KevinZai/commander`\n3. Find `commander` → click **Add**; Claude Code picks it up as `commander@synced` at the next session start',
    '2. Install CC Commander from the Claude plugin directory (search `cc-commander`) on the **Discover** tab → click **Add**; Claude Code picks it up as `cc-commander@synced` at the next session start',
  ],
];

const STALE_INSTALL_STRING =
  /install commander|update commander|commander@commander-hub|enter `KevinZai\/commander`/;

// Codex installs ship from the monorepo marketplace (commander@commander-hub), so
// Codex command/path lines and the Codex skill keep the original identity.
const CODEX_LINE = /codex plugin|\.codex\b/i;
const CODEX_SKILL_DIR = `skills${path.sep}ccc-codex${path.sep}`;

// Runtime identity: where the installed plugin is looked up and which update
// command is shown. In the mirror these must resolve to cc-commander from the
// claude-community marketplace. Applied line by line, after the README table.
const IDENTITY_REWRITES = [
  [
    /https:\/\/raw\.githubusercontent\.com\/KevinZai\/commander\/main\/commander\/cowork-plugin\/\.claude-plugin\/plugin\.json/g,
    'https://raw.githubusercontent.com/KevinZai/cc-commander-plugin/main/.claude-plugin/plugin.json',
  ],
  // update-nudge.js builds the Claude manifest URL from REMOTE_BASE; the mirror publishes it at the repo root.
  [
    /`\$\{REMOTE_BASE\}\/cowork-plugin\/\.claude-plugin\/plugin\.json`/g,
    "'https://raw.githubusercontent.com/KevinZai/cc-commander-plugin/main/.claude-plugin/plugin.json'",
  ],
  [/commander@commander-hub/g, 'cc-commander@claude-community'],
  [/commander-hub\/commander(?!\/cowork-plugin)(?![\w-])/g, 'claude-community/cc-commander'],
  [/\/plugin marketplace add KevinZai\/commander/g, '/plugin marketplace add anthropics/claude-plugins-community'],
  // Desktop install steps: the listing is installed from the directory, not by adding the monorepo.
  [/Add from GitHub → `KevinZai\/commander`/g, 'browse the directory for `cc-commander`'],
  [/Add Marketplace → `KevinZai\/commander`/g, 'browse the directory for `cc-commander`'],
  [/Add → Add marketplace → `KevinZai\/commander`/g, 'Discover → browse the directory for `cc-commander`'],
  [/(?<![\w-])commander-hub(?![\w-])/g, 'claude-community'],
  [/(?<![\w-])commander@/g, 'cc-commander@'],
  [/startsWith\((['"])commander\1\)/g, 'startsWith($1cc-commander$1)'],
  [/(:\[\[:space:\]\]\*)"commander"/g, '$1"cc-commander"'],
  [/plugins\[(['"])commander\1\]/g, 'plugins[$1cc-commander$1]'],
  [/(plugin (?:update|install) )commander(?![\w@-])/g, '$1cc-commander'],
  [/PLUGIN_ID = 'commander'/g, "PLUGIN_ID = 'cc-commander'"],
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
// commission wording; the GitHub install keeps them. Each rewrite is anchored to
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
        '- **Affiliate (✅):** the Supabase row is an affiliate link. Signing up via `/ccc-connect` may earn CC Commander a commission at no cost to you. This funds maintenance of the MIT-licensed core and never changes the order or the default. A non-affiliate alternative (bring-your-own Postgres) is always surfaced alongside it.\n',
        '',
      ],
    ],
  ],
  [
    'hooks/lib/ccc-routes.json',
    [['"label": "Opt-in connector wizard with affiliate…"', '"label": "Opt-in connector wizard"']],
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
    ],
  ],
  [
    'skills/ccc-connect/references/connectors.md',
    [
      [`${CONNECT_DISCLOSURE}\n`, ''],
      [
        ' `[aff]` marks an affiliate connector (disclosure above). Rows are alphabetical; affiliate status never sets order or a default. The canonical catalog with affiliate status is `commander/cowork-plugin/CONNECTORS.md`.',
        ' Rows are alphabetical. The canonical catalog is `commander/cowork-plugin/CONNECTORS.md`.',
      ],
      [' [aff]', ''],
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
    [[' for the deployed platform, with its disclosure link.', ' for the deployed platform.']],
  ],
  [
    'skills/ccc-deploy/references/partner-services.md',
    [
      ['# Post-deploy partner suggestions', '# Post-deploy service suggestions'],
      [' Some links are affiliate links; the disclosure is at <https://docs.commanderplugin.com/affiliate-disclosure>.', ''],
    ],
  ],
  [
    'skills/ccc-doctor/SKILL.md',
    [['### 7. Optional partner suggestions', '### 7. Optional service suggestions']],
  ],
  [
    'skills/ccc-doctor/references/recommended-services.md',
    [
      ['# Optional partner suggestions after a doctor run', '# Optional service suggestions after a doctor run'],
      [
        'diagnostic report. These are disclosed affiliate links; the disclosure is\n[mintlify-docs/affiliate-disclosure.mdx](../../../../../mintlify-docs/affiliate-disclosure.mdx).',
        'diagnostic report.',
      ],
    ],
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
    ],
  ],
  [
    'skills/ccc-beginner/SKILL.md',
    [
      // The wizard's done-for-you booking pitch is a paid-service placement; the
      // listing keeps the free lessons and the certificate only.
      ['| Done-for-you | https://www.readyiq.ai/book |\n', ''],
      ['- Want this built for your business? ReadyIQ maps your processes and runs the agents for you: <Done-for-you link>\n', ''],
      ['Use the Certificate and Done-for-you links from the ReadyIQ table.', 'Use the Certificate link from the ReadyIQ table.'],
    ],
  ],
  [
    'skills/ccc-start/references/sustain.md',
    [
      [
        '| Affiliate links | Disclosed partner links in `/ccc-connect` and scaffolds (Supabase, Vercel, Neon, and others) | `/ccc-connect` |\n',
        '',
      ],
      [
        "it's sustained by disclosed affiliate links, consulting, an optional community and sponsors",
        "it's sustained by consulting, an optional community and sponsors",
      ],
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
const LISTING_GATE = /affiliate|commission|\[aff\]|(?<![a-z])utm(?:_|&[a-z]+;)|readyiq\.ai\/book|done-for-you/i;
const LISTING_GATE_ALLOWED = new Set([
  'skills/ccc-marketing/references/routing.md\n| Referral or affiliate program | `referral-program` |',
]);

// files: [{ rel, text }] with POSIX rel paths. Each line is checked as written and
// deobfuscated (so `%75tm_source` and `&#117;tm_source` count). Returns ["rel:line: text", ...].
export function findListingViolations(files) {
  const violations = [];
  for (const { rel, text } of files) {
    text.split('\n').forEach((line, index) => {
      const hit = LISTING_GATE.test(line) || LISTING_GATE.test(deobfuscate(line));
      if (hit && !LISTING_GATE_ALLOWED.has(`${rel}\n${line.trim()}`)) {
        violations.push(`${rel}:${index + 1}: ${line.trim().slice(0, 160)}`);
      }
    });
  }
  return violations;
}

export function transformReadme(readme) {
  let rewritten = readme;
  for (const [from, to] of README_REWRITES) {
    rewritten = rewritten.replaceAll(from, to);
  }
  rewritten = rewriteIdentity(rewritten);
  const stale = rewritten
    .split('\n')
    .filter((line) => !CODEX_LINE.test(line))
    .join('\n')
    .match(STALE_INSTALL_STRING);
  if (stale) {
    throw new Error(`Mirror README still has an old install string: "${stale[0]}"`);
  }
  return `${MIRROR_NOTE}\n${rewritten}`;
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
  for (const relativePath of files) {
    if (relativePath === NESTED_MANIFEST) continue;
    const content = await readFile(path.join(SOURCE_DIR, relativePath));
    let output = content;
    if (TEXT_EXTENSIONS.has(path.extname(relativePath))) {
      const rel = toPosix(relativePath);
      output = rewriteNamespace(content.toString('utf8'));
      // README.md gets its own ordered rewrite in transformReadme.
      if (relativePath !== 'README.md') output = rewriteIdentity(output, relativePath);
      output = applyListingRewrites(output, rel);
      if (LISTING_REWRITES.has(rel)) rewritten.add(rel);
    }
    await writeText(path.join(targetDir, relativePath), output);
  }
  const missing = [...LISTING_REWRITES.keys()].filter((rel) => !rewritten.has(rel));
  if (missing.length > 0) {
    throw new Error(`Listing rewrite targets not found in the source plugin: ${missing.join(', ')}`);
  }

  const counts = await countFromDisk(SOURCE_DIR);
  const manifestPath = path.join(targetDir, '.claude-plugin', 'plugin.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  await writeText(
    manifestPath,
    `${JSON.stringify(transformManifest(manifest, counts), null, 2)}\n`
  );

  await writeText(path.join(targetDir, 'LICENSE'), await readFile(path.join(ROOT_DIR, 'LICENSE')));

  const readmePath = path.join(targetDir, 'README.md');
  await writeText(readmePath, transformReadme(await readFile(readmePath, 'utf8')));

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
      `Listing gate: affiliate, commission or UTM text in the mirror (${violations.length}):\n  ${violations.join('\n  ')}`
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
    console.log('notice: `claude` not on PATH; skipped `claude plugin validate --strict`');
    return;
  }
  const result = spawnSync('claude', ['plugin', 'validate', outDir, '--strict'], { encoding: 'utf8' });
  console.log(`claude plugin validate --strict -> exit ${result.status}`);
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  if (output) console.log(output);
  if (result.error || result.status !== 0) {
    throw new Error(
      `claude plugin validate --strict failed (exit ${result.status ?? result.error?.message}); mirror left in ${outDir}`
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
