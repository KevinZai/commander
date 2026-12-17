// Regression gate: scripts/bump-version.js must update the NESTED
// plugins[i].version field inside marketplace.json, not just the top-level
// version. Desktop's Plugin UI reads plugins[i].version specifically.
//
// Flagged in post-BLITZ /claude-api skill review 2026-04-24:
// beta.10 -> beta.11 bump via the old script left plugins[0].version at
// the old value and Desktop showed stale version info.
//
// #209: this test used to bump the REAL manifests to 99.99.99-test and
// restore them in `finally`. `node --test` runs files in parallel, so other
// tests reading the same manifests (version-parity, manifest-schema, ...)
// could see the bumped or half-restored files and flake. It now runs the
// script against a temp copy via BUMP_VERSION_ROOT and never writes to the
// checkout.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const BUMP = path.join(ROOT, 'scripts', 'bump-version.js');

// Every file bump-version.js reads/writes (MANIFESTS + LOCKFILES there).
const BUMPED_FILES = [
  'package.json',
  path.join('commander', 'cowork-plugin', '.claude-plugin', 'plugin.json'),
  path.join('.claude-plugin', 'marketplace.json'),
  path.join('.agents', 'plugins', 'marketplace.json'),
  path.join('commander', 'contract.json'),
  path.join('commander', 'cowork-plugin-codex', '.codex-plugin', 'plugin.json'),
  path.join('apps', 'mcp-server-cloud', 'package.json'),
  'package-lock.json',
  path.join('apps', 'mcp-server-cloud', 'package-lock.json'),
];

// Text files carrying the release tag (TEXT_FILES in bump-version.js).
const TEXT_FILES = ['install-remote.sh', path.join('guides', 'quickstart-beginner.md'),
  path.join('mintlify-docs', 'faq.mdx'), path.join('mintlify-docs', 'features', 'compatibility.mdx'),
  path.join('mintlify-docs', 'introduction.mdx'), path.join('mintlify-docs', 'plugin', 'upgrade.mdx'),
  path.join('mintlify-docs', 'quickstart.mdx'), path.join('mintlify-docs', 'why-ccc.mdx'),
  path.join('.claude', 'product-marketing-context.md'),
  path.join('site', 'components', 'install-section.tsx')];

const MARKETPLACE_REL = path.join('.claude-plugin', 'marketplace.json');

function makeTempRoot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-bump-version-'));
  for (const rel of BUMPED_FILES.concat(TEXT_FILES)) {
    const dest = path.join(tmp, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(ROOT, rel), dest);
  }
  return tmp;
}

function snapshotReal() {
  const snap = {};
  for (const rel of BUMPED_FILES.concat(TEXT_FILES)) snap[rel] = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  return snap;
}

test('bump-version.js updates nested plugins[i].version in marketplace.json (temp copy)', function (t) {
  const tmp = makeTempRoot();
  t.after(function () {
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  const realBefore = snapshotReal();

  const before = JSON.parse(fs.readFileSync(path.join(tmp, MARKETPLACE_REL), 'utf8'));
  assert.ok(
    Array.isArray(before.plugins) && before.plugins.length > 0,
    'marketplace.json must have at least one plugin entry for this test'
  );

  // Use a throwaway version that would be obviously-wrong if it leaks
  const testVersion = '99.99.99-test';

  const r = spawnSync(process.execPath, [BUMP, testVersion], {
    encoding: 'utf8',
    timeout: 10000,
    env: Object.assign({}, process.env, { BUMP_VERSION_ROOT: tmp }),
  });
  assert.strictEqual(r.status, 0, 'bump-version.js should exit 0. stderr: ' + r.stderr);

  const after = JSON.parse(fs.readFileSync(path.join(tmp, MARKETPLACE_REL), 'utf8'));
  assert.strictEqual(after.version, testVersion, 'top-level version should update');
  for (let i = 0; i < after.plugins.length; i++) {
    assert.strictEqual(
      after.plugins[i].version,
      testVersion,
      'plugins[' + i + '].version should also update'
    );
  }

  // Every other manifest in the temp root got bumped too.
  for (const rel of BUMPED_FILES) {
    const obj = JSON.parse(fs.readFileSync(path.join(tmp, rel), 'utf8'));
    assert.strictEqual(obj.version, testVersion, rel + ' version should update');
  }

  // The remote installer's default ref and every tag-pinned install URL follow the release, mode kept.
  const remote = fs.readFileSync(path.join(tmp, 'install-remote.sh'), 'utf8');
  assert.match(remote, /^CCC_SHIPPED_REF="v99\.99\.99-test"$/m);
  assert.doesNotMatch(remote, /\/commander\/v\d+\.\d+\.\d+\/install-remote\.sh/);
  assert.match(fs.readFileSync(path.join(tmp, 'guides', 'quickstart-beginner.md'), 'utf8'), /\/commander\/v99\.99\.99-test\/install-remote\.sh/);
  // CC-2226 (M10): every doc that shows the pinned installer download follows the release too.
  for (const rel of TEXT_FILES.slice(2)) {
    const text = fs.readFileSync(path.join(tmp, rel), 'utf8');
    assert.match(text, /\/commander\/v99\.99\.99-test\/install-remote\.sh/, rel);
    assert.doesNotMatch(text, /\/commander\/v\d+\.\d+\.\d+\/install-remote\.sh/, rel);
  }
  assert.ok(fs.statSync(path.join(tmp, 'install-remote.sh')).mode & 0o100, 'install-remote.sh stays executable');

  // stdout should mention the nested update (telemetry sanity)
  assert.match(r.stdout, /plugins\[\d+\]/, 'output should report plugins[i] update');

  // The real checkout must be byte-for-byte untouched.
  const realAfter = snapshotReal();
  for (const rel of BUMPED_FILES.concat(TEXT_FILES)) {
    assert.strictEqual(realAfter[rel], realBefore[rel], 'real ' + rel + ' must not be modified');
    assert.ok(!fs.existsSync(path.join(ROOT, rel + '.bump-tmp')), 'no stray .bump-tmp for ' + rel);
  }
});

// Codex #302 M10: the version is written into install-remote.sh's CCC_SHIPPED_REF="v<version>" assignment and
// becomes the release tag the remote installer accepts, so only strict semver without build metadata is taken.
test('bump-version.js refuses a version that is not strict X.Y.Z[-prerelease] and writes nothing', function () {
  const tmp = makeTempRoot();
  try {
    const before = fs.readFileSync(path.join(tmp, 'install-remote.sh'), 'utf8');
    for (const bad of ['8.1.7+build.1', '8.1.7";touch pwned;"', '8.1.7 ', '8.1.7-', '08.1.7', '8.1.7-beta..1', '8.1.7-$(id)']) {
      const r = spawnSync(process.execPath, [BUMP, bad], { env: { ...process.env, BUMP_VERSION_ROOT: tmp }, encoding: 'utf8' });
      assert.notStrictEqual(r.status, 0, bad);
      assert.match(r.stderr, /strict semver/, bad);
    }
    assert.strictEqual(fs.readFileSync(path.join(tmp, 'install-remote.sh'), 'utf8'), before);
    const ok = spawnSync(process.execPath, [BUMP, '8.2.0-beta.1'], { env: { ...process.env, BUMP_VERSION_ROOT: tmp }, encoding: 'utf8' });
    assert.strictEqual(ok.status, 0, ok.stderr);
    assert.match(fs.readFileSync(path.join(tmp, 'install-remote.sh'), 'utf8'), /^CCC_SHIPPED_REF="v8\.2\.0-beta\.1"$/m);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// CC-2226 (ex CC-2207, L302-10): the version names the git tag v<version> and install-remote.sh's default ref,
// so a version git refuses as a tag (`git check-ref-format`: a component may not end in `.lock`) or whose
// v-prefixed ref is longer than install-remote.sh's 128-character limit is refused, and nothing is written.
test('bump-version.js refuses a version whose tag git or install-remote.sh would reject', function () {
  const tmp = makeTempRoot();
  try {
    const before = fs.readFileSync(path.join(tmp, 'install-remote.sh'), 'utf8');
    const tooLong = '1.2.3-' + 'a'.repeat(128 - 'v1.2.3-'.length + 1);   // v-ref of 129 characters
    for (const bad of ['1.2.3-rc.lock', '1.2.3-lock.lock', tooLong]) {
      const r = spawnSync(process.execPath, [BUMP, bad], { env: { ...process.env, BUMP_VERSION_ROOT: tmp }, encoding: 'utf8' });
      assert.notStrictEqual(r.status, 0, bad);
      assert.match(r.stderr, /tag/, bad);
    }
    assert.strictEqual(fs.readFileSync(path.join(tmp, 'install-remote.sh'), 'utf8'), before);
    const longest = '1.2.3-' + 'a'.repeat(128 - 'v1.2.3-'.length);   // exactly 128
    for (const ok of ['1.2.3-rc.1', '1.2.3-lockfile', longest]) {
      const r = spawnSync(process.execPath, [BUMP, ok], { env: { ...process.env, BUMP_VERSION_ROOT: tmp }, encoding: 'utf8' });
      assert.strictEqual(r.status, 0, ok + ': ' + r.stderr);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
