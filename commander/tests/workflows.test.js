// Static and stubbed-runtime checks for the plugin-distributed workflows in
// commander/cowork-plugin/workflows/*.workflow.js (run as /commander:<meta.name>).
//
// `node --check` cannot parse these files: the Workflow runtime executes the
// body as an async function, so it uses top-level `await` and `return`. The
// syntax check below compiles the body the same way the runtime does.

const test = require('node:test');
const assert = require('node:assert');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const WF_DIR = path.join(ROOT, 'commander', 'cowork-plugin', 'workflows');
const FILES = fs.readdirSync(WF_DIR).filter(f => f.endsWith('.workflow.js')).sort();
const EXPECTED = ['ccc-audit', 'ccc-deep-review', 'ccc-fleet-run', 'ccc-migrate', 'ccc-prompt-audit', 'ccc-release-audit'];
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);
const HOOKS = ['agent', 'parallel', 'pipeline', 'phase', 'log', 'args', 'budget', 'workflow'];
const AsyncFunction = (async () => {}).constructor;

/** Return [metaText, bodyText] split at the end of the `export const meta = {...}` literal. */
function splitMeta(src) {
  const head = 'export const meta = ';
  assert.ok(src.startsWith(head), 'file must begin with `export const meta = {`');
  let i = head.length;
  assert.strictEqual(src[i], '{', 'meta must be an object literal');
  let depth = 0;
  let quote = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) break; }
  }
  return [src.slice(head.length, i + 1), src.slice(i + 1)];
}

/** A pure literal has only keys, strings, numbers, booleans, null, and punctuation. */
function assertPureLiteral(metaText) {
  assert.ok(!metaText.includes('${'), 'meta must not use template interpolation');
  assert.ok(!metaText.includes('...'), 'meta must not use spreads');
  const stripped = metaText.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, '""');
  const leftover = stripped
    .replace(/\b[A-Za-z_$][\w$]*\s*:/g, '')
    .replace(/""/g, '')
    .replace(/\b(true|false|null)\b/g, '')
    .replace(/-?\d+(\.\d+)?/g, '')
    .replace(/[{}[\]:,\s]/g, '');
  assert.strictEqual(leftover, '', `meta contains non-literal tokens: ${leftover}`);
}

function loadMeta(src) {
  const [metaText] = splitMeta(src);
  assertPureLiteral(metaText);
  return vm.runInNewContext(`(${metaText})`, Object.create(null));
}

function bodyOf(src) {
  return splitMeta(src)[1].replace(/^\s*;?/, '');
}

/** Build a minimal value that satisfies a JSON schema (arrays get one element). */
function fill(schema) {
  if (!schema) return 'ok';
  if (schema.enum) return schema.enum[0];
  switch (schema.type) {
    case 'object': {
      const out = {};
      for (const [k, v] of Object.entries(schema.properties || {})) out[k] = fill(v);
      return out;
    }
    case 'array': return [fill(schema.items)];
    case 'number': case 'integer': return 0;
    case 'boolean': return false;
    default: return 'x';
  }
}

async function runStubbed(src, args, respond) {
  const calls = [];
  const agent = async (prompt, opts = {}) => {
    assert.strictEqual(typeof prompt, 'string');
    calls.push({ ...opts, prompt });
    return respond ? respond(prompt, opts) : fill(opts.schema);
  };
  const parallel = (thunks) => Promise.all(thunks.map(t => Promise.resolve().then(t).catch(() => null)));
  const pipeline = (items, ...stages) => Promise.all(items.map(async (item, index) => {
    let prev = item;
    try {
      for (const stage of stages) prev = await stage(prev, item, index);
      return prev;
    } catch {
      return null;
    }
  }));
  const fn = new AsyncFunction(...HOOKS, bodyOf(src));
  const budget = { total: null, spent: () => 0, remaining: () => Infinity };
  const result = await fn(agent, parallel, pipeline, () => {}, () => {}, args, budget, async () => null);
  return { result, calls };
}

test('the expected workflow set is present', () => {
  const names = FILES.map(f => f.replace(/\.workflow\.js$/, ''));
  for (const n of EXPECTED) assert.ok(names.includes(n), `missing workflow ${n}`);
});

for (const file of FILES) {
  const src = fs.readFileSync(path.join(WF_DIR, file), 'utf8');
  const stem = file.replace(/\.workflow\.js$/, '');

  test(`${file}: meta is a pure literal with name, description, whenToUse, phases`, () => {
    const meta = loadMeta(src);
    assert.strictEqual(meta.name, stem, 'meta.name must match the file name');
    assert.ok(typeof meta.description === 'string' && meta.description.length > 20, 'description required');
    assert.ok(meta.description.length <= 200, 'description stays one line (200 chars max)');
    assert.ok(typeof meta.whenToUse === 'string' && meta.whenToUse.length > 0, 'whenToUse required');
    assert.ok(Array.isArray(meta.phases) && meta.phases.length > 0, 'phases required');
    for (const p of meta.phases) assert.ok(p.title && p.detail, 'each phase needs title and detail');
  });

  test(`${file}: body compiles as the runtime runs it`, () => {
    assert.doesNotThrow(() => new vm.Script(`(async function (${HOOKS.join(', ')}) {${bodyOf(src)}\n})`, { filename: file }));
  });

  test(`${file}: phase names, opts, and determinism rules`, () => {
    const meta = loadMeta(src);
    const titles = new Set(meta.phases.map(p => p.title));
    const used = [...src.matchAll(/\bphase\(\s*'([^']+)'\s*\)|\bphase:\s*'([^']+)'/g)].map(m => m[1] || m[2]);
    assert.ok(used.length > 0, 'agents are assigned to phases');
    for (const t of used) assert.ok(titles.has(t), `phase "${t}" is not declared in meta.phases`);

    assert.ok(!/Date\.now\(|Math\.random\(|new Date\(\s*\)/.test(src), 'Date.now, Math.random, and argless new Date throw in workflows');
    for (const m of src.matchAll(/\beffort:\s*'([^']+)'/g)) assert.ok(EFFORTS.has(m[1]), `bad effort ${m[1]}`);
    assert.ok(/\beffort:\s*'/.test(src), 'stages set effort');
    for (const m of src.matchAll(/\bisolation:\s*'([^']+)'/g)) assert.strictEqual(m[1], 'worktree');
    for (const m of src.matchAll(/\bmodel:\s*'([^']+)'/g)) assert.strictEqual(m[1], 'fable', 'only the fable alias may be pinned');
    assert.ok(/^\/\/ args/m.test(src), 'args contract documented at the top');
    assert.ok(/refut/i.test(src), 'verifiers are prompted to refute');
  });
}

const STUB_ARGS = {
  'ccc-audit': [undefined, { target: 'src', dimensions: ['security', 'docs'] }],
  'ccc-deep-review': [undefined, { base: 'origin/main' }],
  'ccc-fleet-run': [
    { mode: 'fanout', tasks: ['a', 'b'] },
    { mode: 'pipeline', tasks: ['a', 'b'] },
    { mode: 'judge', task: 'x', attempts: 2 },
    { mode: 'debate', task: 'x', rounds: 2 },
  ],
  'ccc-migrate': [{ pattern: 'p', transform: 't' }],
  'ccc-prompt-audit': [undefined, { paths: ['commander/cowork-plugin/skills/ccc/SKILL.md'] }],
  'ccc-release-audit': [undefined, { version: '8.0.0', postRelease: true, skipTests: true }],
};

for (const [name, argSets] of Object.entries(STUB_ARGS)) {
  const file = `${name}.workflow.js`;
  if (!FILES.includes(file)) continue;
  const src = fs.readFileSync(path.join(WF_DIR, file), 'utf8');
  argSets.forEach((args, i) => {
    test(`${file}: stubbed run ${i + 1} returns a result`, async () => {
      const { result, calls } = await runStubbed(src, args);
      assert.ok(result && typeof result === 'object', 'workflow returns an object');
      assert.ok(calls.length > 0, 'workflow spawns agents');
      for (const opts of calls) assert.ok(opts.effort, `agent "${opts.label}" sets effort`);
    });
  });
}

test('ccc-fleet-run and ccc-migrate reject missing args', async () => {
  for (const name of ['ccc-fleet-run', 'ccc-migrate']) {
    const src = fs.readFileSync(path.join(WF_DIR, `${name}.workflow.js`), 'utf8');
    await assert.rejects(() => runStubbed(src, undefined), /requires args/);
  }
});

async function runReleaseAudit(overrides) {
  const src = fs.readFileSync(path.join(WF_DIR, 'ccc-release-audit.workflow.js'), 'utf8');
  const fn = new AsyncFunction(...HOOKS, bodyOf(src));
  const agent = async (prompt, opts = {}) => {
    if (opts.schema && opts.schema.properties && opts.schema.properties.mismatches) return { mismatches: [] };
    if (opts.schema && opts.schema.properties && opts.schema.properties.exitCode) {
      const id = opts.label.split(':')[1];
      const command = prompt.split('\n\n')[1];
      assert.doesNotMatch(command, /npm run build:codex/);
      if (overrides[id]) return { id, command, ...overrides[id](command, opts.label) };
      return { id, command, exitCode: id === 'stale-models' ? 1 : 0, outputTail: id === 'plugin-validate' ? 'Validation passed' : '' };
    }
    return fill(opts.schema);
  };
  const parallel = (thunks) => Promise.all(thunks.map(t => t()));
  const pipeline = (items, ...stages) => Promise.all(items.map(async (item, index) => {
    let prev = item;
    for (const stage of stages) prev = await stage(prev, item, index);
    return prev;
  }));
  return fn(agent, parallel, pipeline, () => {}, () => {}, { skipTests: true }, {}, async () => null);
}

test('ccc-release-audit returns no-go when a gate fails', async () => {
  const res = await runReleaseAudit({ 'audit-counts': () => ({ exitCode: 1, outputTail: 'drift' }) });
  assert.strictEqual(res.verdict, 'no-go');
  assert.deepStrictEqual(res.blockers.map(b => b.id), ['audit-counts']);
});

test('AC-1: ccc-release-audit rejects a silent Codex mirror failure even with skipTests', async () => {
  const calls = [];
  const res = await runReleaseAudit({
    'codex-mirror': (_command, label) => {
      calls.push(label);
      return { exitCode: 1, outputTail: '' };
    },
  });
  assert.strictEqual(res.verdict, 'no-go');
  assert.deepStrictEqual(res.blockers.map(b => b.id), ['codex-mirror']);
  assert.deepStrictEqual(calls, ['gate:codex-mirror', 'rerun:codex-mirror']);
});

test('AC-2: ccc-release-audit passes a fresh mirror and blocks drift without overwriting tracked or untracked files', async t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-release-audit-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const driftTest = 'commander/tests/codex-mirror-drift.test.js';
  for (const file of [driftTest, 'scripts/build-codex.js', 'commander/adapters/codex', 'commander/contract.json', 'commander/cowork-plugin']) {
    fs.cpSync(path.join(ROOT, file), path.join(cwd, file), { recursive: true });
  }
  // Keep the nested test runner and Git index independent of the caller.
  const opts = { cwd, encoding: 'utf8', stdio: 'pipe', env: { PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd } };
  const mirror = 'commander/cowork-plugin-codex';
  execFileSync(process.execPath, ['scripts/build-codex.js', '--out', mirror], opts);
  execFileSync('git', ['init', '-q'], opts);
  execFileSync('git', ['add', '--', mirror], opts);

  const audit = () => runReleaseAudit({
    'codex-mirror': command => {
      assert.strictEqual(command, `node --test ${driftTest}`);
      const { status, stdout, stderr, error, signal } = spawnSync(process.execPath, ['--test', driftTest], opts);
      assert.ifError(error);
      assert.strictEqual(signal, null);
      return { exitCode: status, outputTail: stdout + stderr };
    },
  });
  const clean = await audit();
  assert.strictEqual(clean.verdict, 'go', JSON.stringify(clean.blockers));

  const tracked = path.join(cwd, mirror, 'AGENTS.md');
  const untracked = path.join(cwd, mirror, 'local.txt');
  fs.writeFileSync(tracked, 'local edit');
  const edited = await audit();
  assert.strictEqual(edited.verdict, 'no-go');
  assert.match(edited.blockers[0].outputTail, /out of date in the committed mirror/);
  assert.strictEqual(fs.readFileSync(tracked, 'utf8'), 'local edit');

  fs.writeFileSync(untracked, 'local addition');
  const dirty = await audit();
  assert.strictEqual(dirty.verdict, 'no-go');
  assert.deepStrictEqual(dirty.blockers.map(b => b.id), ['codex-mirror']);
  assert.match(dirty.blockers[0].outputTail, /stale files in the committed mirror/);
  assert.strictEqual(fs.readFileSync(tracked, 'utf8'), 'local edit');
  assert.strictEqual(fs.readFileSync(untracked, 'utf8'), 'local addition');
});

test('ccc-fleet-run gives every slice and stage a CCC pre-run skill step', async () => {
  const src = fs.readFileSync(path.join(WF_DIR, 'ccc-fleet-run.workflow.js'), 'utf8');
  const fan = await runStubbed(src, { mode: 'fanout', tasks: ['fix the flaky test', 'add docs'], skills: [['/ccc-systematic-debugging', 'ccc-testing'], null] });
  const slices = fan.calls.filter(c => /^slice-/.test(c.label));
  assert.match(slices[0].prompt, /^CCC pre-run: before you start, load commander:ccc-systematic-debugging, then commander:ccc-testing/);
  assert.match(slices[0].prompt, /do not start other agents or workflows/);
  // args.skills given, nothing for this slice: no skill.
  assert.match(slices[1].prompt, /^CCC pre-run: no CCC skill fits this task; work without one/);
  // A caller's pick outside the worker allowlist is dropped, whatever its spelling.
  const bad = await runStubbed(src, { mode: 'pipeline', tasks: ['a', 'b', 'c'], skills: ['/deploy; rm -rf /', '/ccc-fleet', ['/ccc-plan', '/ccc-security']] });
  const stages = bad.calls.filter(c => /^stage-/.test(c.label));
  assert.match(stages[0].prompt, /work without one/, 'a malformed skill id is ignored');
  assert.match(stages[1].prompt, /work without one/, 'a fleet skill is never handed to a worker');
  assert.doesNotMatch(stages[1].prompt, /ccc-fleet/);
  assert.match(stages[2].prompt, /load commander:ccc-security with/, 'only the worker skill is kept');
  // No args.skills at all: the worker checks the worker skills itself.
  const none = await runStubbed(src, { mode: 'fanout', tasks: ['x'] });
  const p = none.calls.find(c => /^slice-/.test(c.label)).prompt;
  assert.match(p, /^CCC pre-run: before you start, check your skill list for one of commander:ccc-/);
  assert.doesNotMatch(p, /unless your task says/);
  assert.match(p, /do not proceed and report the decision/);
});

test('judge and debate workers get the pre-run step', async () => {
  const src = fs.readFileSync(path.join(WF_DIR, 'ccc-fleet-run.workflow.js'), 'utf8');
  // One shared task: every attempt and lens worker reads skills[0].
  const judge = await runStubbed(src, { mode: 'judge', task: 'pick a cache strategy', attempts: 2, skills: ['/ccc-data'] });
  const attempts = judge.calls.filter(c => /^attempt-/.test(c.label));
  assert.strictEqual(attempts.length, 2);
  for (const a of attempts) assert.match(a.prompt, /^CCC pre-run: before you start, load commander:ccc-data with the Skill tool/);
  const debate = await runStubbed(src, { mode: 'debate', task: 'review the auth diff', lenses: ['security', 'performance'], rounds: 2, skills: ['/ccc-security'] });
  const lensCalls = debate.calls.filter(c => /-r\d$/.test(c.label));
  assert.strictEqual(lensCalls.length, 4, 'two lenses x two rounds');
  for (const c of lensCalls) assert.match(c.prompt, /^CCC pre-run: before you start, load commander:ccc-security/);
  // Without args.skills each worker checks the worker skills itself; synthesis agents get no pre-run.
  const bare = await runStubbed(src, { mode: 'debate', task: 'x', lenses: ['security'], rounds: 1 });
  assert.match(bare.calls.find(c => c.label === 'security-r1').prompt, /^CCC pre-run: before you start, check your skill list/);
  assert.doesNotMatch(bare.calls.find(c => c.label === 'judge').prompt, /CCC pre-run/);
});

test('the workflow worker allowlist matches the registry', () => {
  const src = fs.readFileSync(path.join(WF_DIR, 'ccc-fleet-run.workflow.js'), 'utf8');
  const listed = JSON.parse(src.match(/const WORKER_SKILLS = new Set\((\[.*?\])\)/)[1]);
  const reg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cowork-plugin', 'hooks', 'lib', 'ccc-routes.json'), 'utf8'));
  assert.deepStrictEqual(listed, reg.routes.filter(r => r.worker).map(r => r.id));
  for (const r of reg.routes) if (r.worker) assert.ok(!r.manual && !r.sideEffect, r.id);
  assert.ok(!listed.includes('ccc-review') && !listed.includes('ccc-fleet') && !listed.includes('ccc-changelog'));
});

// A workflow run may start at most 1,000 agents (code.claude.com/docs/en/workflows,
// fetched 2026-11-30). CC-2226 SA-03.
test('ccc-migrate and ccc-prompt-audit stay under the 1,000-agent run limit', async () => {
  const migrateSrc = fs.readFileSync(path.join(WF_DIR, 'ccc-migrate.workflow.js'), 'utf8');
  const many = Array.from({ length: 2000 }, (_, i) => ({ file: `f${i}.js`, line: 1, reason: 'x' }));
  const m = await (async () => {
    const calls = [];
    const agent = async (prompt, opts = {}) => {
      calls.push(opts);
      if (opts.label === 'discover') return { sites: many };
      if (opts.phase === 'Migrate') return { file: 'x', changed: true, worktree: 'w', branch: 'b', note: '' };
      return { refuted: false, reason: 'ok' };
    };
    const parallel = (thunks) => Promise.all(thunks.map(t => Promise.resolve().then(t)));
    const pipeline = (items, ...stages) => Promise.all(items.map(async (item) => {
      let prev = item;
      for (const stage of stages) prev = await stage(prev);
      return prev;
    }));
    await new AsyncFunction(...HOOKS, bodyOf(migrateSrc))(agent, parallel, pipeline, () => {}, () => {}, { pattern: 'p', transform: 't', maxSites: 5000 }, {}, async () => null);
    return calls;
  })();
  assert.ok(m.length <= 1000, `ccc-migrate started ${m.length} agents`);

  const auditSrc = fs.readFileSync(path.join(WF_DIR, 'ccc-prompt-audit.workflow.js'), 'utf8');
  const files = Array.from({ length: 3000 }, (_, i) => `skills/s${i}/SKILL.md`);
  const calls = [];
  const agent = async (prompt, opts = {}) => {
    calls.push(opts);
    if (opts.phase === 'Check') return { file: 'f', kind: 'skill', lines: 10, findings: [1, 2, 3].map(n => ({ check: 'line-limit', line: n, evidence: 'e', fix: 'f' })) };
    return { refuted: false, reason: 'ok' };
  };
  const parallel = (thunks) => Promise.all(thunks.map(t => Promise.resolve().then(t)));
  const pipeline = (items, ...stages) => Promise.all(items.map(async (item) => {
    let prev = item;
    for (const stage of stages) prev = await stage(prev);
    return prev;
  }));
  const res = await new AsyncFunction(...HOOKS, bodyOf(auditSrc))(agent, parallel, pipeline, () => {}, () => {}, { paths: files, maxFiles: 5000 }, {}, async () => null);
  assert.ok(calls.length <= 1000, `ccc-prompt-audit started ${calls.length} agents`);
  assert.ok(res.unverifiedFiles > 0, 'findings past the limit are reported as unverified, not dropped');
  assert.strictEqual(res.files + res.unchecked.length, 3000);
});

// A verifier that returns nothing (interrupted, API error) leaves a finding
// unverified: never refuted, never passing. Codex review of PR #306, finding 1.
async function runWithNullVerifier(name, args, override = {}) {
  const src = fs.readFileSync(path.join(WF_DIR, `${name}.workflow.js`), 'utf8');
  const agent = async (prompt, opts = {}) => {
    if (opts.phase === 'Verify') return null;
    if (override[opts.phase]) return override[opts.phase](opts);
    const out = fill(opts.schema);
    if (out && Array.isArray(out.findings)) out.findings = out.findings.map(f => ({ ...f, severity: 'critical' }));
    return out;
  };
  const parallel = (thunks) => Promise.all(thunks.map(t => Promise.resolve().then(t)));
  const pipeline = (items, ...stages) => Promise.all(items.map(async (item) => {
    let prev = item;
    for (const stage of stages) prev = await stage(prev);
    return prev;
  }));
  return new AsyncFunction(...HOOKS, bodyOf(src))(agent, parallel, pipeline, () => {}, () => {}, args, {}, async () => null);
}

test('a failed verifier leaves findings unverified in ccc-prompt-audit', async () => {
  const res = await runWithNullVerifier('ccc-prompt-audit', { paths: ['skills/a/SKILL.md'] }, {
    Check: () => ({ file: 'skills/a/SKILL.md', kind: 'skill', lines: 10, findings: [{ check: 'line-limit', line: 3, evidence: 'e', fix: 'f' }] }),
  });
  assert.strictEqual(res.passing, 0);
  assert.strictEqual(res.failing, 0);
  assert.strictEqual(res.unverifiedFiles, 1);
  assert.strictEqual(res.verdicts[0].verdict, 'unverified');
  assert.strictEqual(res.verdicts[0].refuted, 0);
  assert.strictEqual(res.verdicts[0].unverified.length, 1);
});

test('a failed verifier leaves findings unverified in ccc-audit', async () => {
  const res = await runWithNullVerifier('ccc-audit', { dimensions: ['security'] });
  const row = res.scorecard.find(d => d.dimension === 'security');
  assert.strictEqual(row.refutedFindings, 0);
  assert.strictEqual(row.unverifiedFindings, 1);
  assert.strictEqual(res.unverified.length, 1);
});

test('a failed verifier keeps ccc-deep-review from approving', async () => {
  const res = await runWithNullVerifier('ccc-deep-review', {});
  assert.notStrictEqual(res.verdict, 'approve');
  assert.ok(res.unverified.length > 0);
  assert.ok(res.unverified.every(f => /verifier failed/.test(f.verifierReason || '')));
});

// Run the actual commands from the prompts and the report against disposable
// Git history. Only the finding and the verifier's judgement are synthetic.
function reviewFixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-review-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: cwd, CLAUDE_PLUGIN_ROOT: path.dirname(WF_DIR) };
  const options = { cwd, env, encoding: 'utf8' };
  const git = (...args) => execFileSync('git', args, options);
  const write = (name, line) => fs.writeFileSync(path.join(cwd, name), line + '\n');
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  write('tracked', 'original');
  write('.gitignore', 'ignored');
  git('add', 'tracked', '.gitignore');
  git('commit', '-qm', 'base');
  git('switch', '-qc', 'topic');

  const src = fs.readFileSync(path.join(WF_DIR, 'ccc-deep-review.workflow.js'), 'utf8');
  const skill = fs.readFileSync(path.join(env.CLAUDE_PLUGIN_ROOT, 'skills/ccc-review/SKILL.md'), 'utf8');
  const run = command => spawnSync('bash', ['-c', command], options);
  async function review(base = 'main', failVerification = false) {
    const diffs = [];
    const { result } = await runStubbed(src, { base }, (prompt, opts) => {
      const command = prompt.match(/`(git diff [^`]+)`/)[1];
      const diff = run(command);
      diffs.push(diff.stdout);
      if (opts.phase === 'Verify') {
        return { exitCode: failVerification ? 1 : diff.status, refuted: false, reason: 'fixture' };
      }
      const count = run(prompt.match(/`([^`]*git ls-files [^`]+)`/)[1]);
      const findings = diff.stdout && opts.label === 'review:correctness'
        ? [{ file: 'tracked:1', title: 'fixture', severity: 'high', evidence: diff.stdout }] : [];
      return { exitCode: diff.status || count.status, excludedUntracked: Number(count.stdout), findings };
    });
    const report = run(skill.match(/`([^`]*git diff [^`]+\| node [^`]+render-diff\.mjs[^`]+)`/)[1].replace('<base>', base));
    return { result, diffs, report };
  }
  return { git, write, review };
}

test('AC-1: deep review, verification and report include staged-only and unstaged-only changes', async t => {
  const { git, write, review } = reviewFixture(t);
  write('tracked', 'dirty-only');
  for (const staged of [false, true]) {
    if (staged) git('add', 'tracked');
    const { result, diffs, report } = await review();
    assert.equal(result.verdict, 'request-changes');
    assert.equal(diffs.length, 5);
    for (const diff of diffs) assert.match(diff, /^\+dirty-only$/m);
    assert.equal(report.status, 0, report.stderr);
    assert.match(report.stdout, /dirty-only/);
  }
});

test('AC-1: mixed changes use the merge base and final working tree across all three stages', async t => {
  const { git, write, review } = reviewFixture(t);
  git('switch', '-q', 'main');
  write('upstream', 'base-only');
  git('add', 'upstream');
  git('commit', '-qm', 'advance base');
  git('switch', '-q', 'topic');
  write('tracked', 'committed');
  git('commit', '-qam', 'branch change');
  write('new', 'staged');
  write('partial', 'intermediate');
  git('add', 'new', 'partial');
  write('partial', 'worktree');
  const { result, diffs, report } = await review();
  assert.equal(result.blockers, 1);
  assert.equal(diffs.length, 5);
  assert.equal(report.status, 0, report.stderr);
  for (const text of [...diffs, report.stdout]) {
    for (const line of ['committed', 'staged', 'worktree']) assert.ok(text.includes(line), text);
    assert.doesNotMatch(text, /base-only|intermediate/);
  }
});

test('AC-2: clean trees can pass, untracked files are counted without exposing paths or contents', async t => {
  const { write, review } = reviewFixture(t);
  write('ignored', 'ignored-content');
  assert.equal((await review()).result.verdict, 'approve');
  write('private\nnotes', 'private-content');
  const { result, report, diffs } = await review();
  assert.equal(result.excludedUntracked, 1);
  assert.equal(result.verdict, 'comment');
  assert.deepStrictEqual(diffs, ['', '', '', '']);
  assert.doesNotMatch(JSON.stringify([result, report.stdout]), /private|ignored-content/);
});

test('AC-3: missing base and failed verification cannot turn into clean approvals', async t => {
  const { write, review } = reviewFixture(t);
  const { result, report } = await review('missing');
  assert.equal(result.verdict, 'comment');
  assert.equal(result.uncovered.length, 4);
  assert.notEqual(report.status, 0);
  write('tracked', 'changed');
  const failed = await review('main', true);
  assert.equal(failed.result.verdict, 'comment');
  assert.equal(failed.result.unverified.length, 1);
  assert.equal(failed.result.blockers, 0);
});

test('AC-3: reject unsafe base arguments and keep missing scope results uncovered', async () => {
  const src = fs.readFileSync(path.join(WF_DIR, 'ccc-deep-review.workflow.js'), 'utf8');
  for (const base of ['--stat', "a'b", 'main...HEAD']) {
    await assert.rejects(runStubbed(src, { base }), /single base ref/);
  }
  const { result } = await runStubbed(src, {}, (_, opts) => {
    if (opts.label === 'review:security') throw new Error('interrupted');
    return { exitCode: 0, excludedUntracked: -1, findings: [] };
  });
  assert.equal(result.verdict, 'comment');
  assert.equal(result.excludedUntracked, null);
  assert.equal(result.uncovered.length, 4);
});

test('a failed verifier marks a ccc-migrate site unverified, not failed', async () => {
  const res = await runWithNullVerifier('ccc-migrate', { pattern: 'p', transform: 't' }, {
    Migrate: () => ({ file: 'a.js', changed: true, worktree: 'w', branch: 'b', note: '' }),
  });
  assert.strictEqual(res.ok, 0);
  assert.strictEqual(res.failed.length, 0);
  assert.strictEqual(res.unverified.length, 1);
});
