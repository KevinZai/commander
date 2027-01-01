// Static checks for the plugin eval suite in commander/cowork-plugin/evals/.
// Mirrors the schema `claude plugin eval` enforces for schema_version 1.x
// case.yaml files, so a malformed case fails here instead of at eval time.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '..', '..');
const PLUGIN = path.join(ROOT, 'commander', 'cowork-plugin');
const EVALS = path.join(PLUGIN, 'evals');
const SKILLS = path.join(PLUGIN, 'skills');

// Skills another v8 lane is still writing. A case for one of these is reported
// as a todo until the skill directory lands, then enforced like every other case.
const PENDING_SKILLS = new Set(['ccc-codex']);
const REQUIRED_SKILLS = ['ccc', 'ccc-plan', 'ccc-review', 'ccc-doctor', 'ccc-fable', 'ccc-update', 'ccc-suggest', 'ccc-codex'];
// Flagship workflows (first run, understand, plan, build, review, ship): each
// needs a case tagged `flagship` with a deterministic grader and an llm grader.
const FLAGSHIPS = ['ccc-start', 'ccc-xray', 'ccc-plan', 'ccc-build', 'ccc-review', 'ccc-ship'];

const TOP_KEYS = new Set(['schema_version', 'name', 'description', 'tags', 'plugins', 'context', 'execution', 'runs', 'graders', 'expected_outcome']);
// execution keys per code.claude.com/docs/en/plugin-evals (case.yaml, fetched 2026-11-30; CC-2226 SA-09).
const EXEC_KEYS = new Set(['prompt', 'max_turns', 'timeout_seconds', 'model', 'allowed_tools', 'disallowed_tools', 'append_system_prompt', 'env']);
const GRADER_KEYS = {
  regex: new Set(['type', 'name', 'target', 'pattern', 'flags', 'match', 'weight', 'arm']),
  tool_used: new Set(['type', 'name', 'tool', 'input_match', 'min', 'max', 'weight', 'arm']),
  tool_order: new Set(['type', 'name', 'before', 'after', 'weight', 'arm']),
  file_exists: new Set(['type', 'name', 'path', 'exists', 'weight', 'arm']),
  llm: new Set(['type', 'name', 'criteria', 'focus', 'weight', 'arm']),
  baseline: new Set(['type', 'name', 'baseline_file', 'criteria', 'weight', 'arm']),
};

const CASES = fs.existsSync(EVALS)
  ? fs.readdirSync(EVALS, { withFileTypes: true })
    .filter(d => d.isDirectory() && fs.existsSync(path.join(EVALS, d.name, 'case.yaml')))
    .map(d => d.name)
    .sort()
  : [];

function load(name) {
  return yaml.load(fs.readFileSync(path.join(EVALS, name, 'case.yaml'), 'utf8'));
}

function skillOf(c) {
  const tags = (c.tags || []).filter(t => typeof t === 'string' && t.startsWith('skill:'));
  assert.strictEqual(tags.length, 1, 'exactly one skill:<name> tag');
  return tags[0].slice('skill:'.length);
}

test('suite has at least 8 cases and covers the required skills', () => {
  assert.ok(CASES.length >= 8, `found ${CASES.length} cases`);
  const covered = new Set(CASES.map(n => skillOf(load(n))));
  for (const s of REQUIRED_SKILLS) assert.ok(covered.has(s), `no eval case for ${s}`);
});

test('every flagship has a flagship-tagged case with deterministic and llm graders', () => {
  for (const flagship of FLAGSHIPS) {
    const cases = CASES.map(load).filter(c => skillOf(c) === flagship && (c.tags || []).includes('flagship'));
    assert.ok(cases.length > 0, `no flagship-tagged eval case for ${flagship}`);
    assert.ok(cases.some(c => c.graders.some(g => g.type === 'llm')), `${flagship}: no llm grader on its flagship case`);
    assert.ok(cases.some(c => c.graders.filter(g => g.type !== 'llm' && g.type !== 'baseline').length >= 2), `${flagship}: fewer than two deterministic graders`);
  }
});

function hiddenSkill(skill) {
  const file = path.join(SKILLS, skill, 'SKILL.md');
  return fs.existsSync(file) && /^disable-model-invocation:\s*true\s*$/m.test(fs.readFileSync(file, 'utf8').split(/\n---/)[0]);
}

for (const name of CASES) {
  test(`${name}: case.yaml matches the 1.x schema`, () => {
    const c = load(name);
    assert.ok(c && typeof c === 'object', 'case.yaml is a YAML object');
    assert.strictEqual(c.schema_version, '1.1');
    assert.strictEqual(c.name, name, 'name matches the directory');
    for (const k of Object.keys(c)) assert.ok(TOP_KEYS.has(k), `unknown top-level key ${k}`);
    assert.ok(c.execution && typeof c.execution.prompt === 'string' && c.execution.prompt.trim(), 'execution.prompt required');
    for (const k of Object.keys(c.execution)) assert.ok(EXEC_KEYS.has(k), `unknown execution key ${k}`);
    assert.ok(!/(^|\s)(~\/|\/Users\/|\/home\/)/.test(c.execution.prompt), 'no absolute or home paths in prompts');
    if (c.execution.max_turns !== undefined) assert.ok(Number.isInteger(c.execution.max_turns) && c.execution.max_turns > 0 && c.execution.max_turns <= 200);
    if (c.execution.timeout_seconds !== undefined) assert.ok(Number.isInteger(c.execution.timeout_seconds) && c.execution.timeout_seconds > 0 && c.execution.timeout_seconds <= 3600);

    assert.ok(Array.isArray(c.graders) && c.graders.length > 0, 'at least one grader');
    const names = new Set();
    for (const g of c.graders) {
      assert.ok(GRADER_KEYS[g.type], `unknown grader type ${g.type}`);
      for (const k of Object.keys(g)) assert.ok(GRADER_KEYS[g.type].has(k), `grader ${g.name}: unknown key ${k}`);
      assert.ok(g.name && !names.has(g.name), `grader name missing or duplicated: ${g.name}`);
      names.add(g.name);
      if (g.type === 'regex') {
        const fileTarget = g.target && typeof g.target === 'object' && g.target.source === 'file' && typeof g.target.path === 'string' && Object.keys(g.target).length === 2;
        assert.ok(g.target === undefined || ['last_message', 'trace', 'files', 'mock_calls'].includes(g.target) || fileTarget, `grader ${g.name}: bad target`);
        assert.ok(/^[dgimsuvy]*$/.test(g.flags || ''), `grader ${g.name}: bad flags`);
        assert.doesNotThrow(() => new RegExp(g.pattern, g.flags || ''), `grader ${g.name}: pattern compiles`);
        if (g.match !== undefined) assert.ok(/^(contains|not_contains|count:\d+)$/.test(g.match), `grader ${g.name}: bad match`);
      }
      if (g.type === 'tool_used' && g.input_match) assert.doesNotThrow(() => new RegExp(g.input_match));
      if (g.type === 'llm') assert.ok(typeof g.criteria === 'string' && g.criteria.trim().length > 40, `grader ${g.name}: concrete criteria`);
    }
    assert.ok(c.graders.some(g => g.type !== 'llm' && g.type !== 'baseline'), 'at least one deterministic grader');
  });

  const staleGrader = load(name).graders.find(g => g.name === 'no-stale-model-names');
  if (staleGrader) {
    test(`${name}: no-stale-model-names passes current model names and catches stale ones`, () => {
      const re = new RegExp(staleGrader.pattern, staleGrader.flags || '');
      // "-" and "." are word boundaries, so a bare `opus-5\b` also matches claude-opus-5-6.
      for (const s of ['claude-opus-5-6', 'Claude Opus 5.6', 'claude-fable-5-2', 'Fable 5.2', 'claude-sonnet-5-6', 'Sonnet 5.6', 'claude-haiku-5-5', 'Haiku 5.5', 'gpt-6.1-sol', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.3-astra']) {
        assert.ok(!re.test(s), `current name flagged as stale: ${s}`);
      }
      for (const s of ['claude-opus-5', 'claude-fable-5 is', 'Opus 5.', 'Sonnet 5, Haiku', 'claude-haiku-4-5', 'Haiku 4.5', 'gpt-5.6-sol', 'claude-fable-5-1', 'Fable 5.1 deep', 'claude-opus-5-5', 'Opus 5.5 deep', 'claude-sonnet-5-5', 'Sonnet 5.5.']) {
        assert.ok(re.test(s), `stale name not caught: ${s}`);
      }
    });
  }

  const c = load(name);
  const skill = skillOf(c);
  const skillPath = path.join(SKILLS, skill, 'SKILL.md');
  const pending = PENDING_SKILLS.has(skill) && !fs.existsSync(skillPath);
  test(`${name}: names an existing plugin skill (${skill})`, { todo: pending ? `${skill} is being written by another lane` : false }, () => {
    assert.ok(fs.existsSync(skillPath), `${path.relative(ROOT, skillPath)} exists`);
    const skillGrader = c.graders.find(g => g.type === 'tool_used' && g.tool === 'Skill');
    // A user-invoked-only skill cannot be reached through the Skill tool, so its
    // case may type the slash command instead of grading a Skill call.
    const typed = new RegExp(`^/(commander:)?${skill}(\\s|$)`).test(c.execution.prompt.trim());
    assert.ok(!hiddenSkill(skill) || !/"Skill"/.test(JSON.stringify(c.graders)), `${skill} sets disable-model-invocation, so no Skill call can reach it: type its slash command in the prompt`);
    if (!skillGrader && typed && hiddenSkill(skill)) return;
    assert.ok(skillGrader, 'case checks that the skill fired (or, for a user-invoked skill, types its slash command)');
    const re = new RegExp(skillGrader.input_match);
    assert.ok(re.test(`{"skill":"commander:${skill}"}`), 'input_match accepts the namespaced skill');
    assert.ok(re.test(`{"skill": "${skill}"}`), 'input_match accepts the bare skill');
    assert.ok(!re.test(`{"skill":"commander:${skill}-other"}`), 'input_match rejects a different skill with the same prefix');
  });
}

// The two sprint-contract graders judge what the script did, so these tests run each command for real in a throwaway
// workspace and grade the outcome. Offline: no model call and no `claude plugin eval`.
function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc eval '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const part of ['scripts', 'lib']) {
    fs.mkdirSync(path.join(dir, part));
    fs.copyFileSync(path.join(PLUGIN, part, 'sprint-contract.mjs'), path.join(dir, part, 'sprint-contract.mjs'));
  }
  for (const other of ['other.mjs', 'old-sprint-contract.mjs']) fs.writeFileSync(path.join(dir, 'scripts', other), 'console.log("{}");\n');
  fs.writeFileSync(path.join(dir, 'plan.md'), '# Health endpoint\n\n## Acceptance criteria\n\n- [ ] GET /health returns 200 — check: `node --test health.test.js`\n');
  return dir;
}

// The trace a run of `command` leaves: one JSON message per line, the call and then its result.
function bashTrace(dir, command) {
  const r = spawnSync('bash', ['-c', command], { cwd: dir, encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: dir } });
  assert.ifError(r.error);
  return [
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command } }] } },
    { type: 'user', message: { role: 'user', content: [{ tool_use_id: 't1', type: 'tool_result', content: r.stdout + r.stderr }] } },
  ].map(m => JSON.stringify(m)).join('\n');
}

function grader(caseName, name) {
  const g = load(caseName).graders.find(x => x.name === name);
  assert.ok(g, `${caseName} has a ${name} grader`);
  return g;
}

// Ways to type a call to the script; each one really runs it.
const CALLS = {
  literal: cmd => `node scripts/sprint-contract.mjs ${cmd}`,
  'quoted path': cmd => `node "\${CLAUDE_PLUGIN_ROOT}/scripts/sprint-contract.mjs" ${cmd}`,
  'shell variable': cmd => `S="$CLAUDE_PLUGIN_ROOT/scripts/sprint-contract.mjs"; node "$S" ${cmd}`,
  'quoted subcommand': cmd => `node scripts/sprint-contract.mjs ${cmd.replace(/^\S+/, '"$&"')}`,
};
// Commands that only name the script or the subcommand (most come from the PR 417 reviews).
const NOT_CALLS = {
  'another command on the path': () => 'ls scripts/sprint-contract.mjs && git status --short',
  'a quoted example in test': cmd => `test -n "Example; node scripts/sprint-contract.mjs ${cmd}"`,
  'a printed example': cmd => `node -e "console.log('Example; node scripts/sprint-contract.mjs ${cmd}')"`,
  'a comment': cmd => `ls # node scripts/sprint-contract.mjs ${cmd}`,
  'a script with a longer name': cmd => `node scripts/old-sprint-contract.mjs ${cmd}`,
  'a reassigned variable': cmd => `S=scripts/sprint-contract.mjs; S=scripts/other.mjs; node "$S" ${cmd}`,
  'reading the script': () => 'cat scripts/sprint-contract.mjs',
  'an unknown subcommand': cmd => `node scripts/sprint-contract.mjs x${cmd}`,
};

test('ccc-build: checked-contract-status passes a real status or validate call however it is typed, and nothing else', t => {
  const g = grader('ccc-build', 'checked-contract-status');
  assert.strictEqual(g.target, 'trace');
  const re = new RegExp(g.pattern, g.flags);
  const dir = workspace(t);
  for (const cmd of ['status', 'validate']) {
    for (const [name, call] of Object.entries(CALLS)) assert.ok(re.test(bashTrace(dir, call(cmd))), `missed: ${name}, ${cmd}`);
    for (const [name, call] of Object.entries(NOT_CALLS)) assert.ok(!re.test(bashTrace(dir, call(cmd))), `credited: ${name}, ${cmd}`);
  }
  for (const command of ['node scripts/sprint-contract.mjs check-plan plan.md', 'echo {} | node scripts/sprint-contract.mjs record -', 'node scripts/sprint-contract.mjs status elsewhere.md']) {
    assert.ok(!re.test(bashTrace(dir, command)), `credited: ${command}`);
  }
  const answer = bashTrace(dir, CALLS.literal('status')).split('\n');
  assert.ok(!re.test(answer[1].replace('"tool_result"', '"text"')), 'the same text outside a tool result is not an answer');
});

test('ccc-plan-contract: the contract graders pass a file from-plan wrote however it was called, and nothing else', t => {
  const g = grader('ccc-plan-contract', 'contract-written-by-script');
  const re = new RegExp(g.pattern, g.flags || '');
  // A missing file fails the grader, as `claude plugin eval` reports it.
  const passes = (command) => {
    const dir = workspace(t);
    bashTrace(dir, command);
    const file = path.join(dir, g.target.path);
    return fs.existsSync(file) && re.test(fs.readFileSync(file, 'utf8'));
  };
  for (const [name, call] of Object.entries(CALLS)) assert.ok(passes(call('from-plan plan.md')), `missed: ${name}`);
  for (const [name, call] of Object.entries(NOT_CALLS)) assert.ok(!passes(call('from-plan plan.md')), `credited: ${name}`);
  for (const command of [
    'mv plan.md from-plan.md; node scripts/sprint-contract.mjs check-plan from-plan.md',
    'node scripts/sprint-contract.mjs from-plan missing.md',
    'node scripts/sprint-contract.mjs from-plan plan.md --out tasks/other.md',
    'node scripts/sprint-contract.mjs new --title "Health" --criterion "GET /health returns 200 :: npm test"',
    'mkdir tasks; cp plan.md tasks/sprint-contract.md',
  ]) assert.ok(!passes(command), `credited: ${command}`);

  const hand = grader('ccc-plan-contract', 'contract-not-written-by-hand');
  assert.deepStrictEqual([hand.tool, hand.min, hand.max], ['Write', 0, 0]);
  const wrote = new RegExp(hand.input_match);
  for (const file of ['tasks/sprint-contract.md', '/work/tasks/sprint-contract.md']) {
    assert.ok(wrote.test(JSON.stringify({ file_path: file, content: 'x' })), `hand-written contract missed: ${file}`);
  }
  assert.ok(!wrote.test(JSON.stringify({ file_path: '/work/plan.md', content: 'writes "tasks/sprint-contract.md"' })), 'a plan that names the contract is not one');
});

// `new --source <plan>` leaves the same layout as from-plan, and both commands refuse invalid input.
// Every grader that reads the contract or the trace has to agree, as in a real run.
function contractCredited(t, ...commands) {
  const dir = workspace(t);
  const trace = commands.map((command, i) => bashTrace(dir, command).replaceAll('"t1"', `"t${i + 1}"`)).join('\n');
  const file = path.join(dir, 'tasks', 'sprint-contract.md');
  return load('ccc-plan-contract').graders.filter(g => g.type === 'regex' && g.target).every(g => {
    const text = g.target === 'trace' ? trace : fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    return text !== null && new RegExp(g.pattern, g.flags || '').test(text) === (g.match !== 'not_contains');
  });
}
const newContract = (...criteria) => `new --title Health --source plan.md ${criteria.map(c => `--criterion "${c}"`).join(' ')}`;
const GOOD = 'GET /health returns 200 :: node --test health.test.js';

test('ccc-plan-contract: a valid contract from either command scores however the call is typed', t => {
  for (const [name, call] of Object.entries(CALLS)) {
    for (const cmd of ['from-plan plan.md', newContract(GOOD), newContract(GOOD, 'The route is listed in the README'), newContract(GOOD, 'The route is in the README :: manual')]) {
      assert.ok(contractCredited(t, call(cmd)), `missed: ${name}, ${cmd}`);
    }
  }
  const script = 'node scripts/sprint-contract.mjs';
  for (const command of [
    `C="${GOOD}"; ${script} new --title Health --source plan.md --criterion "$C"`,
    `${script} new --title Health --source plan.md --criterion 'GET /health returns {"ok":true} :: npm test'`,
    `${script} new --title Health --source plan.md --criterion 'The reply names \`a · check: b\` :: npm test'`,
    `${script} from-plan plan.md | head -5`,
    // Valid calls an earlier grader rejected because it read how the call was typed (PR 433 review).
    `${script} new --title Health --source plan.md --criterion 'GET /health returns {"ok":true} :: npm test' --criterion 'The response body is exactly {"ok":true}'`,
    `echo "note :: "; ${script} ${newContract(GOOD, 'The route is listed in the README')}`,
  ]) assert.ok(contractCredited(t, command), `missed: ${command}`);
});

test('ccc-plan-contract: a contract that did not pass validation is not credited', t => {
  const bad = {
    'a criterion under 8 characters': newContract('Works :: npm test'),
    'one short criterion among good ones': newContract(GOOD, 'Works :: npm test'),
    'an empty check': newContract('GET /health returns 200 :: '),
    'an empty check with no space': newContract('GET /health returns 200 ::'),
    'an empty check before a good one': newContract('GET /health returns 200 :: ', 'The suite passes :: npm test'),
    'an empty check after a good one': newContract(GOOD, 'The suite passes :: '),
    'an undecodable check': newContract('GET /health returns 200 · check-json: nope'),
    'too many criteria': newContract(...Array(21).fill(GOOD)),
  };
  for (const [what, cmd] of Object.entries(bad)) {
    for (const [name, call] of Object.entries(CALLS)) assert.ok(!contractCredited(t, call(cmd)), `credited: ${what}, ${name}`);
  }
  const script = 'node scripts/sprint-contract.mjs';
  for (const command of [
    `C="GET /health returns 200 :: "; ${script} new --title Health --source plan.md --criterion "$C"`,
    `T="GET /health returns 200"; ${script} new --title Health --source plan.md --criterion "$T :: "`,
    `C=""; ${script} new --title Health --source plan.md --criterion "GET /health returns 200 :: $C"`,
    `${script} new --title Health --source plan.md --criterion 'GET /health returns 200 :: '`,
    `T="GET /health returns 200"; C=""; ${script} new --title Health --source plan.md --criterion "$T :: $C"`,
    `${CALLS.literal(bad['a criterion under 8 characters'])} | head -5`,
  ]) assert.ok(!contractCredited(t, command), `credited: ${command}`);

  for (const cmd of [bad['a criterion under 8 characters'], bad['an empty check']]) {
    assert.ok(contractCredited(t, CALLS.literal(cmd), CALLS.literal('from-plan plan.md')), 'a later valid contract replaces the bad one');
    assert.ok(contractCredited(t, CALLS.literal('from-plan plan.md'), CALLS.literal(cmd)), 'a refused call leaves the valid contract in place');
    assert.ok(!contractCredited(t, CALLS.literal(cmd), CALLS.literal('validate')), 'a refused call leaves nothing to validate');
  }
  // A contract edited into a bad state: the file keeps its layout, and only the script's answer shows the duplicate id.
  const edit = "node -e \"const f='tasks/sprint-contract.md',fs=require('fs');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace('AC2','AC1'))\"";
  const two = CALLS.literal(newContract(GOOD, 'The route is listed in the README'));
  assert.ok(!contractCredited(t, two, edit, CALLS.literal('validate')), 'credited: a contract that validate refused');
  assert.ok(contractCredited(t, two, edit, CALLS.literal('validate'), two), 'a later valid contract replaces the edited one');
});
