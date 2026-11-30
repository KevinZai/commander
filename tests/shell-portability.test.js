'use strict';
// Stock macOS ships bash 3.2, which mis-parses a quoted heredoc inside $(...)
// when the heredoc body has an odd number of apostrophes (Codex #302 delta4).
// Keep heredocs out of command substitutions in the shipped shell scripts.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const scripts = ['install.sh', 'uninstall.sh', 'install-remote.sh',
  'scripts/reset-commander-install.sh', 'scripts/diagnose-ccc-sources.sh']
  .filter((f) => fs.existsSync(path.join(root, f)));

test('no heredoc starts inside a $(...) command substitution', () => {
  const offenders = [];
  for (const rel of scripts) {
    fs.readFileSync(path.join(root, rel), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*#/.test(line)) return;
      if (/\$\([^)]*<<-?\s*['"]?[A-Za-z_]+/.test(line)) offenders.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepStrictEqual(offenders, []);
});

// CC-2226 (Upstream Sync failing since 2026-11-02): `git submodule foreach` runs its script with sh, which is dash
// on the Ubuntu runner, so bash-only `${VAR:0:7}` aborted with "Bad substitution". The workflow's foreach script
// must run under dash; here it runs in a scratch repo with two commits (HEAD@{1} differs from HEAD).
const dash = ['/bin/dash', '/usr/bin/dash'].find((p) => fs.existsSync(p));
test('the Upstream Sync submodule foreach script runs under dash', { skip: !dash && 'dash not installed' }, (t) => {
  const { execFileSync, spawnSync } = require('child_process');
  const os = require('os');
  const wf = fs.readFileSync(path.join(root, '.github', 'workflows', 'upstream-sync.yml'), 'utf8');
  const m = wf.match(/git submodule foreach --quiet '\n([\s\S]*?)\n\s*'\n/);
  assert.ok(m, 'foreach script found');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-upstream-sync-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const body = path.join(tmp, 'pr-body.md');
  const script = m[1].split('/tmp/pr-body.md').join(body);
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: tmp, encoding: 'utf8' });
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'one');
  git('commit', '-q', '--allow-empty', '-m', 'two');
  const r = spawnSync(dash, ['-c', script], { cwd: tmp, encoding: 'utf8', env: { ...process.env, name: 'vendor/example' } });
  assert.strictEqual(r.status, 0, r.stderr);
  const out = fs.readFileSync(body, 'utf8');
  const short = (ref) => git('rev-parse', ref).trim().slice(0, 7);
  assert.ok(out.includes('Updated from `' + short('HEAD@{1}') + '` to `' + short('HEAD') + '`'), out);
});
