/* eslint-disable test-quality/no-unscoped-service-test --
 * Static checks on mirror build output; the word that trips the rule is fixture text.
 * No service client, no tenant concept.
 */
'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const REPO_ROOT = path.resolve(__dirname, '..');
const SOURCE_PLUGIN = path.join(REPO_ROOT, 'commander', 'cowork-plugin');
const BUILD_SCRIPT = path.join(REPO_ROOT, 'scripts', 'build-directory-mirror.js');

function walk(dir, relative = '') {
  const found = [];
  for (const entry of fs.readdirSync(path.join(dir, relative), { withFileTypes: true })) {
    const rel = path.join(relative, entry.name);
    found.push(rel);
    if (entry.isDirectory()) found.push(...walk(dir, rel));
  }
  return found;
}

function countSkillFiles() {
  return walk(path.join(outDir, 'skills')).filter(
    (rel) => path.basename(rel) === 'SKILL.md'
  ).length;
}

// An empty directory used as the whole PATH: the build is spawned by absolute
// node path, so no `claude` binary (even one installed beside node) can be found.
const EMPTY_BIN = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-directory-mirror-emptybin-'));
process.on('exit', () => fs.rmSync(EMPTY_BIN, { recursive: true, force: true }));

let outDir;
let manifest;
let buildOutput;

test.before(() => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-directory-mirror-test-'));
  // PATH without `claude` keeps the build hermetic; it must still succeed.
  buildOutput = execFileSync(process.execPath, [BUILD_SCRIPT, '--out', outDir], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, PATH: EMPTY_BIN },
  });
  manifest = JSON.parse(fs.readFileSync(path.join(outDir, '.claude-plugin', 'plugin.json'), 'utf8'));
});

test.after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('plugin.json sits at the out root with the mirror identity', () => {
  assert.ok(fs.existsSync(path.join(outDir, '.claude-plugin', 'plugin.json')));
  assert.equal(manifest.name, 'cc-commander');
  assert.equal(manifest.displayName, 'CC Commander');
  assert.equal(manifest.repository, 'https://github.com/KevinZai/cc-commander-plugin');
});

test('plugin.json keeps version, author, homepage, license and keywords', () => {
  const source = JSON.parse(
    fs.readFileSync(path.join(SOURCE_PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')
  );
  for (const key of ['version', 'author', 'homepage', 'license']) {
    assert.deepEqual(manifest[key], source[key], key);
  }
  assert.ok(manifest.keywords.length > 0);
  assert.ok(!manifest.keywords.some((k) => /fable/i.test(k)));
});

test('description has no Fable wording, counts match what the listing holds, and it states no affiliation', () => {
  assert.doesNotMatch(manifest.description, /fable/i);
  const skills = countSkillFiles();
  const agents = fs.readdirSync(path.join(outDir, 'agents')).filter((f) => f.endsWith('.md')).length;
  const hooks = Object.keys(
    JSON.parse(fs.readFileSync(path.join(outDir, 'hooks', 'hooks.json'), 'utf8')).hooks
  ).length;
  assert.match(manifest.description, new RegExp(`\\b${skills} \`/ccc-\\*\` workflows`));
  assert.match(manifest.description, new RegExp(`\\b${agents} specialist agents`));
  assert.match(manifest.description, new RegExp(`\\b${hooks} lifecycle hooks`));
  assert.match(manifest.description, /not affiliated with or endorsed by Anthropic/);
  // Savings and usage-limit claims are held for review in the directory.
  assert.doesNotMatch(manifest.description, /token|usage limit|save/i);
  assert.deepEqual(Object.keys(manifest.userConfig).sort(), ['cost_ceiling', 'offline', 'telemetry']);
});

test('LICENSE is the repo MIT license', () => {
  assert.equal(
    fs.readFileSync(path.join(outDir, 'LICENSE'), 'utf8'),
    fs.readFileSync(path.join(REPO_ROOT, 'LICENSE'), 'utf8')
  );
});

test('nested mod manifest is removed but the rest of the mod stays', () => {
  assert.ok(!fs.existsSync(path.join(outDir, 'mods', 'commander-hud', '.claude-plugin', 'plugin.json')));
  assert.ok(fs.existsSync(path.join(outDir, 'mods', 'commander-hud', 'hooks', 'hooks.json')));
});

test('README is the listing version: generated note, directory install, real counts, data disclosure', () => {
  const readme = mirrorText('README.md');
  assert.ok(
    readme.startsWith(
      '<!-- Generated from KevinZai/commander by scripts/build-directory-mirror.js; do not edit here. -->\n'
    )
  );
  assert.doesNotMatch(readme, /\{\{|commander-hub|marketplace/);
  assert.match(readme, /Search for `cc-commander` and click \*\*Add\*\*/);
  assert.match(readme, new RegExp(`\\| ${countSkillFiles()} skills \\|`));
  assert.match(readme, /not affiliated with or endorsed by Anthropic/);
  assert.match(readme, /## Data and network/);
  for (const host of ['mcp.commanderplugin.com', 'commander-mcp.fly.dev']) assert.ok(readme.includes(host), host);
});

test('README names every program the listing scripts start, and no write that no longer happens', () => {
  const readme = mirrorText('README.md');
  const started = new Set();
  for (const rel of walk(outDir).filter((file) => /\.(js|mjs|cjs)$/.test(file))) {
    for (const [, program] of mirrorText(rel).matchAll(/\b(?:exec|execFile|spawn)(?:Sync|Fn)?\(\s*'([^']+)'/g)) started.add(program);
  }
  for (const program of ['git', '/bin/sh', 'ccusage']) assert.ok(started.has(program), `the scan finds ${program}`);
  // Scripts with no extension, such as ccc-babysit-pr's pr-wait, name their program in the first line.
  for (const { text } of readTree(outDir).filter((file) => path.extname(file.rel) === '')) {
    const program = /^#!\/usr\/bin\/env (\S+)/.exec(text)?.[1];
    if (program) started.add(program);
  }
  assert.ok(started.has('python3'), 'the scan finds python3');
  for (const program of started) assert.ok(readme.includes(`\`${program}`), `README does not name ${program}`);
  assert.doesNotMatch(readme, /marker file/); // 8.4.1 stopped writing one at 95% context
});

test('excluded paths are not copied', () => {
  const all = walk(outDir);
  assert.ok(!all.some((rel) => rel.split(path.sep).some((part) => part === 'node_modules' || part === 'tests')));
  assert.ok(!all.some((rel) => /(^|\/)\.DS_Store$|\.bak/.test(rel)));
});

test('build prints a summary and tolerates a missing claude binary', () => {
  assert.match(buildOutput, /files copied: \d+/);
  assert.match(buildOutput, /largest file: /);
  assert.match(buildOutput, /skipped `claude plugin validate --profile directory --strict`/);
  assert.ok(buildOutput.includes(`out: ${fs.realpathSync(outDir)}`));
});

function runBuild(args, { extraPath = '' } = {}) {
  return spawnSync(process.execPath, [BUILD_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, PATH: extraPath ? `${extraPath}${path.delimiter}${EMPTY_BIN}` : EMPTY_BIN },
  });
}

function tempDir(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `cc-directory-mirror-${label}-`));
}

test('--out refuses the repo root, its ancestors and the source plugin dir', () => {
  for (const target of [REPO_ROOT, path.dirname(REPO_ROOT), SOURCE_PLUGIN]) {
    const result = runBuild(['--out', target]);
    assert.notEqual(result.status, 0, target);
    assert.match(result.stderr, /Refusing --out/);
  }
  const dot = runBuild(['--out', '.']);
  assert.notEqual(dot.status, 0);
  assert.match(dot.stderr, /Refusing --out/);
  assert.ok(fs.existsSync(path.join(SOURCE_PLUGIN, '.claude-plugin', 'plugin.json')));
});

test('--out refuses a non-empty directory without the marker and leaves it intact', () => {
  const dir = tempDir('unmarked');
  try {
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'precious');
    const result = runBuild(['--out', dir]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Refusing --out .*no \.cc-commander-mirror marker/);
    assert.equal(fs.readFileSync(path.join(dir, 'keep.txt'), 'utf8'), 'precious');
    assert.deepEqual(fs.readdirSync(dir), ['keep.txt']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('--out accepts an empty dir, and a marked dir is rebuilt', () => {
  const empty = tempDir('empty');
  const marked = tempDir('marked');
  try {
    assert.equal(runBuild(['--out', empty]).status, 0);
    assert.ok(fs.existsSync(path.join(empty, '.cc-commander-mirror')));

    fs.writeFileSync(path.join(marked, '.cc-commander-mirror'), 'x');
    fs.writeFileSync(path.join(marked, 'stale.txt'), 'old');
    const result = runBuild(['--out', marked]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!fs.existsSync(path.join(marked, 'stale.txt')));
    assert.ok(fs.existsSync(path.join(marked, '.claude-plugin', 'plugin.json')));
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
    fs.rmSync(marked, { recursive: true, force: true });
  }
});

test('plugin namespace is rewritten to cc-commander: across the tree', () => {
  const stale = /(?<![\w-])commander:(?=[\w<$%*)])/;
  const offenders = walk(outDir).filter((rel) => {
    const abs = path.join(outDir, rel);
    return fs.statSync(abs).isFile() && stale.test(fs.readFileSync(abs, 'utf8'));
  });
  assert.deepEqual(offenders, []);

  const all = walk(outDir)
    .filter((rel) => fs.statSync(path.join(outDir, rel)).isFile())
    .map((rel) => fs.readFileSync(path.join(outDir, rel), 'utf8'))
    .join('\n');
  assert.doesNotMatch(all, /(?<![\w-])(Skill commander:|commander:ccc-|commander:builder)/);

  // Every source file that named commander:ccc-review now names cc-commander:ccc-review.
  const sources = walk(SOURCE_PLUGIN).filter((rel) => {
    const abs = path.join(SOURCE_PLUGIN, rel);
    return fs.statSync(abs).isFile() && /(?<![\w-])commander:ccc-review/.test(fs.readFileSync(abs, 'utf8'));
  });
  assert.ok(sources.length > 0);
  for (const rel of sources) {
    assert.match(fs.readFileSync(path.join(outDir, rel), 'utf8'), /cc-commander:ccc-review/, rel);
  }
  assert.match(
    fs.readFileSync(path.join(outDir, 'hooks', 'lib', 'route-scorer.mjs'), 'utf8'),
    /invoke Skill cc-commander:\$\{route\.id\}/
  );
  // Paths and prose stay untouched.
  assert.match(fs.readFileSync(path.join(outDir, 'README.md'), 'utf8'), /Commander/);
});

// Default builds go to a builder-created temp dir; clean it up from the printed path.
function removeBuiltOut(stdout) {
  const match = /^out: (.+)$/m.exec(stdout);
  if (match && match[1].startsWith(os.tmpdir()) && fs.existsSync(path.join(match[1], '.cc-commander-mirror'))) {
    fs.rmSync(match[1], { recursive: true, force: true });
  }
}

function fakeClaude(exitCode) {
  const bin = tempDir('fakebin');
  const script = path.join(bin, 'claude');
  fs.writeFileSync(
    script,
    `#!/bin/sh\nif [ "$1" = "--version" ]; then echo 0.0.0; exit 0; fi\necho "fake validate output"\nexit ${exitCode}\n`
  );
  fs.chmodSync(script, 0o755);
  return bin;
}

test('a failing `claude plugin validate --profile directory --strict` fails the build; a passing one does not', () => {
  const failBin = fakeClaude(3);
  const passBin = fakeClaude(0);
  try {
    const failed = runBuild([], { extraPath: failBin });
    removeBuiltOut(failed.stdout);
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /claude plugin validate --profile directory --strict failed \(exit 3\)/);
    assert.match(failed.stdout, /fake validate output/);

    const passed = runBuild([], { extraPath: passBin });
    removeBuiltOut(passed.stdout);
    assert.equal(passed.status, 0, passed.stderr);
    assert.match(passed.stdout, /claude plugin validate --profile directory --strict -> exit 0/);
  } finally {
    fs.rmSync(failBin, { recursive: true, force: true });
    fs.rmSync(passBin, { recursive: true, force: true });
  }
});

function readTree(dir) {
  return walk(dir)
    .filter((rel) => fs.statSync(path.join(dir, rel)).isFile())
    .map((rel) => ({ rel, text: fs.readFileSync(path.join(dir, rel), 'utf8') }));
}

// Codex installs ship from the monorepo marketplace, so Codex lines keep the original identity.
function nonCodexLines({ rel, text }) {
  if (rel.startsWith(`skills${path.sep}ccc-codex${path.sep}`)) return [];
  return text.split('\n').filter((line) => !/codex plugin|\.codex\b/i.test(line));
}

test('runtime install identity resolves to the synced directory install', () => {
  const stale = /commander@commander-hub|commander-hub\/commander|claude-community|claude-plugins-community/;
  const hits = readTree(outDir).filter((file) => nonCodexLines(file).some((line) => stale.test(line)));
  assert.deepEqual(hits.map((f) => f.rel), []);

  // Desktop/Code install steps must name the directory listing, never add the monorepo marketplace.
  const addMonorepo = /(add from github|add marketplace|marketplace add)\W*`?KevinZai\/commander/i;
  const addHits = readTree(outDir).filter((file) => nonCodexLines(file).some((line) => addMonorepo.test(line)));
  assert.deepEqual(addHits.map((f) => f.rel), []);
  assert.match(mirrorText('README.md'), /cc-commander@synced/);
  assert.match(mirrorText('skills/ccc-doctor/SKILL.md'), /cc-commander/);
});

test('dropped files are gone, hooks.json names only files that ship, and no MCP server is bundled', async () => {
  const { LISTING_DROPS } = await loadBuilder();
  const overlay = path.join(REPO_ROOT, 'commander', 'adapters', 'directory');
  for (const drop of LISTING_DROPS) {
    assert.ok(fs.existsSync(path.join(SOURCE_PLUGIN, drop)), `source still has ${drop}`);
    if (!fs.existsSync(path.join(overlay, drop))) assert.ok(!fs.existsSync(path.join(outDir, drop)), drop);
  }
  assert.ok(!fs.existsSync(path.join(outDir, '.mcp.json')));
  const scripts = [...mirrorText('hooks/hooks.json').matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\\]+)/g)].map((m) => m[1]);
  assert.ok(scripts.length > 30);
  for (const rel of scripts) assert.ok(fs.existsSync(path.join(outDir, rel)), rel);
  // Every relative import still resolves after the drops.
  for (const { rel, text } of readTree(outDir).filter((f) => /\.(?:m|c)?js$/.test(f.rel))) {
    for (const [, spec] of text.matchAll(/(?:from\s+|import\(|require\()'(\.{1,2}\/[^']+)'/g)) {
      const target = path.join(outDir, path.dirname(rel), spec);
      assert.ok([target, `${target}.js`, path.join(target, 'index.js')].some((t) => fs.existsSync(t)), `${rel} -> ${spec}`);
    }
    // Paths kept as plain strings and loaded later, such as the SessionStart orchestrator's handler list.
    for (const [, spec] of text.matchAll(/['"](\.{1,2}\/[\w./-]+\.(?:m|c)?js)['"]/g)) {
      assert.ok(fs.existsSync(path.join(outDir, path.dirname(rel), spec)), `${rel} -> ${spec}`);
    }
  }
});

test('every route and menu command in the listing points at a skill it ships', () => {
  const skills = new Set(fs.readdirSync(path.join(outDir, 'skills')));
  const routes = JSON.parse(mirrorText('hooks/lib/ccc-routes.json')).routes;
  const isSkill = (id) => /^ccc(-|$)/.test(id);
  const dead = routes.filter((r) => isSkill(r.id) && !skills.has(r.id) && !fs.existsSync(path.join(outDir, 'workflows', `${r.id}.workflow.js`)));
  assert.deepEqual(dead.map((r) => r.id), []);
  for (const { rel, text } of readTree(path.join(outDir, 'menus'))) {
    for (const [, id] of text.matchAll(/"command": "\/(ccc[a-z-]*)/g)) assert.ok(skills.has(id), `${rel}: /${id}`);
  }
});

test('no skill text names a Commander command or workflow the listing does not ship', () => {
  const known = new Set([
    'ccc-hud', // registered by the HUD mod
    ...fs.readdirSync(path.join(outDir, 'skills')),
    ...fs.readdirSync(path.join(outDir, 'workflows')).map((name) => name.replace(/\.workflow\.js$/, '')),
  ]);
  const dead = [];
  for (const { rel, text } of readTree(outDir).filter((f) => /\.(?:md|json)$/.test(f.rel))) {
    for (const [, id] of text.matchAll(/(?<![\w./-])(?:\/(?:cc-commander:)?|cc-commander:)(ccc-[a-z]+(?:-[a-z]+)*)(?![\w*<./-])/g)) {
      if (!known.has(id)) dead.push(`${rel}: ${id}`);
    }
  }
  // Commands of the CLI toolkit that the plugin does not have.
  for (const { rel, text } of readTree(outDir)) {
    if (/(?<![\w-])\/spawn (?:quick|expert|peer)|`\/(?:investigate|careful|overdrive)`/.test(text)) dead.push(`${rel}: CLI-only command`);
  }
  assert.deepEqual(dead, []);
});

test('Codex surfaces keep the monorepo identity', () => {
  const codexSkill = fs.readFileSync(path.join(outDir, 'skills', 'ccc-codex', 'SKILL.md'), 'utf8');
  assert.match(codexSkill, /codex plugin add commander@commander-hub/);
});

// A failed build removes the staging dir it created (and nothing else); a good --out build leaves none.
test('staging temp dir is removed when the build fails and after a successful --out build', (t) => {
  if (typeof process.getuid === 'function' && process.getuid() === 0) return t.skip('root ignores directory permissions');
  const tmpRoot = tempDir('tmproot');
  const out = tempDir('cleanup-out');
  const stagingLeft = () => fs.readdirSync(tmpRoot).filter((name) => name.startsWith('cc-commander-mirror-'));
  const build = () =>
    spawnSync(process.execPath, [BUILD_SCRIPT, '--out', out], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: { ...process.env, PATH: EMPTY_BIN, TMPDIR: tmpRoot },
    });
  try {
    const ok = build();
    assert.equal(ok.status, 0, ok.stderr);
    assert.deepEqual(stagingLeft(), [], 'successful --out build leaves no staging dir');

    // The marked out dir is cleared before publishing; a read-only one makes that step fail.
    fs.chmodSync(out, 0o555);
    const failed = build();
    assert.notEqual(failed.status, 0, 'build into a read-only marked dir must fail');
    assert.match(failed.stderr, /build-directory-mirror failed/);
    assert.deepEqual(stagingLeft(), [], 'failed build removed its own staging dir');
    assert.ok(fs.existsSync(out), '--out itself is never removed');
  } finally {
    fs.chmodSync(out, 0o755);
    fs.rmSync(out, { recursive: true, force: true });
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

// ── Listing strip (Directory Policy 4.C): no affiliate, commission or UTM text ──

const { pathToFileURL } = require('node:url');
const { labelFrom } = require('../scripts/build-routes.js');

const loadBuilder = () => import(pathToFileURL(BUILD_SCRIPT).href);
const mirrorText = (rel) => fs.readFileSync(path.join(outDir, rel), 'utf8');
const sourceText = (rel) => fs.readFileSync(path.join(SOURCE_PLUGIN, rel), 'utf8');

test('stripUtm removes utm_* params and keeps everything else', async () => {
  const { stripUtm } = await loadBuilder();
  assert.equal(stripUtm('[a](https://supabase.com?utm_source=ccc&utm_medium=plugin)'), '[a](https://supabase.com)');
  assert.equal(stripUtm('https://x.io/p?utm_source=a&ref=b&UTM_campaign=c#top'), 'https://x.io/p?ref=b#top');
  assert.equal(stripUtm('<https://x.io/?utm_content=z>'), '<https://x.io/>');
  assert.equal(stripUtm('https://x.io/?q=1&page=2 stays'), 'https://x.io/?q=1&page=2 stays');
  assert.equal(stripUtm('no url, utm_source in prose'), 'no url, utm_source in prose');
  // Percent-encoded names, any order, uppercase scheme, HTML-escaped separators.
  assert.equal(stripUtm('https://x.io/?%75tm_source=ccc'), 'https://x.io/');
  assert.equal(stripUtm('https://x.io/p?ref=b&utm_source=a'), 'https://x.io/p?ref=b');
  assert.equal(stripUtm('HTTPS://X.IO/?utm_source=a#f'), 'HTTPS://X.IO/#f');
  assert.equal(stripUtm('<a href="https://x.io/?utm_source=a&amp;q=b">'), '<a href="https://x.io/?q=b">');
  assert.equal(stripUtm('https://x.io/?a=1&UTM_x=2&amp;b=%2F3#frag'), 'https://x.io/?a=1&amp;b=%2F3#frag');
  // Balanced parentheses stay in the URL, so a Markdown link keeps its destination.
  assert.equal(stripUtm('[Docs](https://example.org/?utm_content=api(v2)&lang=en)'), '[Docs](https://example.org/?lang=en)');
  assert.equal(stripUtm('[W](https://en.wikipedia.org/wiki/Foo_(bar)?utm_source=x)'), '[W](https://en.wikipedia.org/wiki/Foo_(bar))');
  assert.equal(stripUtm('(see https://x.io/?utm_a=1)'), '(see https://x.io/)');
  assert.equal(stripUtm('https://x.io/?q=(a)b'), 'https://x.io/?q=(a)b');
  // HTML character references: an encoded name or separator is resolved before matching.
  assert.equal(stripUtm('href="https://example.org/?q=1&amp;&#117;tm_source=ccc"'), 'href="https://example.org/?q=1"');
  assert.equal(
    stripUtm('href="https://example.org/?q=1&#38;&#x75;tm_source=ccc&amp;z=2"'),
    'href="https://example.org/?q=1&amp;z=2"'
  );
  assert.equal(stripUtm('https://x.io/?a=1&#frag'), 'https://x.io/?a=1&#frag');
  // Named references and nested parentheses (Codex round 3).
  assert.equal(stripUtm('href="https://example.org/?q=1&amp;utm&lowbar;source=ccc"'), 'href="https://example.org/?q=1"');
  assert.equal(stripUtm('href="https://example.org/?utm&lowbar;source=ccc&amp;q=1"'), 'href="https://example.org/?q=1"');
  assert.equal(stripUtm('[Docs](https://example.org/p?utm_content=a(b(c))&lang=en)'), '[Docs](https://example.org/p?lang=en)');
  assert.equal(stripUtm('https://x.io/?utmost=1&utm=2&utm_x=3'), 'https://x.io/?utmost=1&utm=2');
  assert.equal(stripUtm('<a href="https://x.org/?utm-id=sku&amp;q=1">'), '<a href="https://x.org/?utm-id=sku&amp;q=1">');
  assert.equal(stripUtm('a https://x.io b https://y.io/?utm_a=1 c http://z'), 'a https://x.io b https://y.io/ c http://z');
  // URLs without a tracking parameter come back byte for byte, and long lines stay linear.
  const plain = '[x](https://a.io/p_(1)?q=a%20b&amp;r=(2)#h) <https://b.io/?z=1&#38;y=2> HTTPS://C.IO';
  assert.equal(stripUtm(plain), plain);
  const started = Date.now();
  assert.equal(stripUtm('https://'.repeat(100000)), 'https://'.repeat(100000));
  assert.ok(Date.now() - started < 2000, 'stripUtm must not backtrack on long lines');
});

test('a missing listing anchor fails loudly instead of shipping half-stripped text', async () => {
  const { applyListingRewrites } = await loadBuilder();
  const drifted = sourceText('skills/ccc-build/SKILL.md').replace(', with its affiliate disclosure line.', ', with a note.');
  assert.throws(
    () => applyListingRewrites(drifted, 'skills/ccc-build/SKILL.md'),
    /Listing rewrite anchor missing in skills\/ccc-build\/SKILL\.md/
  );
  const badRow = sourceText('CONNECTORS.md').replace('| AgentMail | Email | Agent-native inbox (new) | No |', '| AgentMail | Email | Agent-native inbox (new) | Maybe |');
  assert.throws(() => applyListingRewrites(badRow, 'CONNECTORS.md'), /unexpected MCP table row/);
  // Files without per-file rewrites still lose UTM tags.
  assert.equal(applyListingRewrites('see https://a.io?utm_source=x', 'skills/other/SKILL.md'), 'see https://a.io');
});

test('beginner wizard ships without the lesson-site links', () => {
  const text = mirrorText('skills/ccc-beginner/SKILL.md');
  assert.doesNotMatch(text, /readyiq|done-for-you|built for your business|print the step's link/i);
  assert.match(text, /then does the work together\./);
});

test('every listing rewrite target exists in the source plugin', async () => {
  const { LISTING_REWRITES } = await loadBuilder();
  for (const rel of LISTING_REWRITES.keys()) {
    assert.ok(fs.existsSync(path.join(SOURCE_PLUGIN, rel)), rel);
  }
});

test('listing gate flags affiliate, commission, utm_ and [aff] text except the ccc-marketing routing row', async () => {
  const { findListingViolations } = await loadBuilder();
  const allowedRow = '| Referral or affiliate program | `referral-program` |';
  assert.deepEqual(findListingViolations([{ rel: 'skills/ccc-marketing/references/routing.md', text: `x\n${allowedRow}\n` }]), []);
  const flagged = findListingViolations([
    { rel: 'skills/ccc-marketing/references/other.md', text: allowedRow },
    { rel: 'a.md', text: 'ok\nWe may earn a Commission.' },
    { rel: 'b.js', text: "const u = 'utm_source';" },
    { rel: 'c.md', text: '| Neon [aff] |' },
    { rel: 'skills/ccc-marketing/references/routing.md', text: 'Affiliate links pay us.' },
    { rel: 'd.md', text: 'https://x.io/?%75tm_source=ccc' },
    { rel: 'e.html', text: 'href="https://example.org/?q=1&amp;&#117;tm_source=ccc"' },
    { rel: 'f.html', text: 'href="https://example.org/?utm&lowbar;source=ccc"' },
    { rel: 'g.md', text: 'outmost and utmost are words; https://x.io/#/r?utm_source=x is not' },
  ]);
  assert.deepEqual(flagged.map((v) => v.split(':').slice(0, 2).join(':')), [
    'skills/ccc-marketing/references/other.md:1',
    'a.md:2',
    'b.js:1',
    'c.md:1',
    'skills/ccc-marketing/references/routing.md:1',
    'd.md:1',
    'e.html:1',
    'f.html:1',
    'g.md:1',
  ]);
  assert.deepEqual(findListingViolations([{ rel: 'h.md', text: 'outmost, utmost, Hutmacher; wire analytics with UTM handling' }]), []);
});

test('assertListingClean rejects a tree with affiliate text and accepts a clean one', async () => {
  const { assertListingClean } = await loadBuilder();
  const dir = tempDir('gate');
  try {
    fs.mkdirSync(path.join(dir, 'skills', 'x'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'skills', 'x', 'SKILL.md'), 'clean\n');
    await assertListingClean(dir);
    fs.writeFileSync(path.join(dir, 'README.md'), 'Sign up: https://a.io?utm_source=ccc\n');
    await assert.rejects(assertListingClean(dir), /Listing gate: .*\(1\):\n {2}README\.md:1: /);
    // Binary files are scanned too: a PNG tEXt chunk can carry a tracked URL.
    fs.rmSync(path.join(dir, 'README.md'));
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x2c]),
      Buffer.from('tEXtComment\0https://a.io/?utm_source=ccc\0\xff\xfe', 'latin1'),
    ]);
    fs.writeFileSync(path.join(dir, 'icon.png'), png);
    await assert.rejects(assertListingClean(dir), /icon\.png:\d+: .*utm_source=ccc/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the built mirror passes the listing gate; the source still carries the GitHub-install text', () => {
  const gate = /affiliate(?!d with)|commission|\[aff\]|(?<![a-z])utm(?:_|%5f|&[a-z]+;)/i;
  const hits = [];
  for (const { rel, text } of readTree(outDir)) {
    text.split('\n').forEach((line, i) => {
      if (gate.test(line)) hits.push(`${rel.split(path.sep).join('/')}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(hits, [
    `skills/ccc-marketing/references/routing.md:${
      sourceText('skills/ccc-marketing/references/routing.md').split('\n').indexOf('| Referral or affiliate program | `referral-program` |') + 1
    }: | Referral or affiliate program | \`referral-program\` |`,
  ]);
  // The canonical source (GitHub install) is unchanged by the build.
  assert.match(sourceText('skills/ccc-connect/SKILL.md'), /affiliate disclosure/);
  assert.match(sourceText('skills/ccc-start/SKILL.md'), /utm_source=ccc/);
});

test('mirror: UTM tags are gone and the sign-up links still point at the service', () => {
  assert.match(mirrorText('skills/ccc-build/references/recommended-stack.md'), /\[Supabase\]\(https:\/\/supabase\.com\) — Postgres/);
});

test('mirror: /ccc-connect reads coherently without the disclosure or [aff] markers', () => {
  const skill = mirrorText('skills/ccc-connect/SKILL.md');
  assert.match(skill, /^description: "Opt-in connector wizard: pick a service \(Supabase/m);
  assert.doesNotMatch(skill, /Show this disclosure|💰|\[Disclosure\]/);
  assert.match(skill, /without secrets in chat\. Use when connecting an MCP server or service\."/);
  assert.match(skill, /transcript\.\n\n## When to use \/ when not to/);
  assert.match(skill, /if not, give the signup or keys URL and wait\./);
  assert.match(skill, /\| Backend \| Neon — serverless Postgres · Postgres — bring your own database · Supabase — auth/);
  assert.match(skill, /its package in `package\.json`\)\.\n/);
  assert.match(skill, /- Never treat acpx as an MCP server: no `claude mcp add acpx`, no acpx credential file\.\n- Suggest at most five/);

  const refs = mirrorText('skills/ccc-connect/references/connectors.md');
  assert.match(refs, /^# \/ccc-connect connector reference\n\nLoaded by `\.\.\/SKILL\.md`/);
  assert.match(refs, /guessing a command\. Rows are alphabetical\. The catalog is `CONNECTORS\.md` at the plugin root\./);
  assert.match(refs, /^\| Supabase \| API key \|/m);

  // The route label is what build-routes would derive from the mirror's description.
  const description = /^description: "(.*)"$/m.exec(skill)[1];
  const routes = JSON.parse(mirrorText('hooks/lib/ccc-routes.json')).routes;
  assert.equal(routes.find((r) => r.id === 'ccc-connect').label, labelFrom(description));
  assert.equal(labelFrom(description), 'Opt-in connector wizard');
});

test('mirror: CONNECTORS.md drops the affiliate banner, column and Supabase note', () => {
  const text = mirrorText('CONNECTORS.md');
  assert.match(text, /^# Connectors\n\n## How tool references work/);
  assert.match(text, /\| MCP \| Category \| Why it matters \| Install \|\n\|-----\|----------\|----------------\|---------\|\n/);
  assert.match(text, /\| Neon \| Database \| Postgres serverless, lighter than Supabase for tiny projects \| the vendor's MCP server \(follow its official setup page; pin an exact version\) \|/);
  assert.ok(!readTree(outDir).some((f) => f.rel.endsWith('.md') && /npx -y (?!\S*@\d)\S*mcp/.test(f.text)), 'no unpinned npx server command');
  const rows = text.split('\n').filter((line) => /^\| \S/.test(line) && line.split('|').length === 6);
  assert.ok(rows.length >= 20, `expected the MCP table rows, found ${rows.length}`);
  assert.match(text, /edge functions in one MCP\.\n- \*\*Codex plugin too:\*\*.*\n- \*\*Install:\*\*/);
});

test('mirror: build, deploy and start wording carries no affiliate or partner pitch', () => {
  assert.match(mirrorText('skills/ccc-build/SKILL.md'), /references\/recommended-stack\.md\)\.\n/);
  const stack = mirrorText('skills/ccc-build/references/recommended-stack.md');
  assert.match(stack, /Show only the block for the chosen template\.\n\n## Web app \/ SaaS/);
  assert.match(stack, /- `\/ccc-connect` installs connectors\.$/m);

  assert.doesNotMatch(mirrorText('skills/ccc-deploy/SKILL.md'), /partner|service suggestion/i);

  const start = mirrorText('skills/ccc-start/SKILL.md');
  // The onboarding service picker and its sign-up links are gone; /ccc-connect remains the path.
  assert.doesNotMatch(start, /Connect your stack|Sign up free|supabase\.com|vercel\.com|cloudflare\.com|header: "Connect"/);
  assert.match(
    start,
    /Otherwise write nothing\.\n\n\*\*Connect tools\.\*\* Do not offer a service picker or sign-up links here\. Say once, in one line: "Connect tools anytime with `\/ccc-connect`\."\n/
  );
  assert.match(start, /Never sign the user up for anything, connect a service,/);
});

test('Codex round 3 (#318): encoded names, table cells, prose punctuation, &num; fragments', async () => {
  const { stripUtm, findListingViolations } = await loadBuilder();
  assert.equal(stripUtm('<a href="https://x.org/?q=1&amp;&percnt;75tm_source=ccc">'), '<a href="https://x.org/?q=1">');
  assert.equal(stripUtm('|https://x.org/?utm_source=ccc|Setup|'), '|https://x.org/|Setup|');
  assert.equal(stripUtm('See https://x.org/?utm_source=docs. Next step.'), 'See https://x.org/. Next step.');
  assert.equal(stripUtm('<a href="https://x.org/?utm_source=ccc&num;installation">'), '<a href="https://x.org/&num;installation">');
  assert.ok(findListingViolations([{ rel: 'page.html', text: '<p>&lbrack;aff&rbrack;</p>' }]).length > 0);
  assert.ok(findListingViolations([{ rel: 'page.html', text: 'href="https://x.org/?q=1&amp;&percnt;75tm_source=ccc"' }]).length > 0);
  // Confirm pass: boundary rules are for bare URLs only; entity names are exact.
  assert.equal(stripUtm('[Guide](https://x.org/docs?utm_source=a!)'), '[Guide](https://x.org/docs)');
  assert.equal(stripUtm('<a href="https://x.org/?a=1|2&amp;utm_source=x">'), '<a href="https://x.org/?a=1|2">');
  assert.equal(stripUtm('https://x.org/?utm&UnderBar;source=ccc'), 'https://x.org/');
  assert.equal(stripUtm('https://x.org/?utm_source=ccc&NUM;top'), 'https://x.org/');
  assert.equal(stripUtm('She wrote, "https://x.org/?utm_source=docs. Next step."'), 'She wrote, "https://x.org/. Next step."');
});
