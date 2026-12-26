// Static checks for the plugin eval suite in commander/cowork-plugin/evals/.
// Mirrors the schema `claude plugin eval` enforces for schema_version 1.x
// case.yaml files, so a malformed case fails here instead of at eval time.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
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

for (const [name, grader, sub, other] of [['ccc-build', 'checked-contract-status', 'status', 'from-plan'], ['ccc-build', 'checked-contract-status', 'validate', 'record'], ['ccc-plan-contract', 'contract-written-by-script', 'from-plan', 'check-plan']]) {
  test(`${name}: ${grader} credits only a real ${sub} call`, () => {
    const re = new RegExp(load(name).graders.find(g => g.name === grader).input_match);
    const hit = (command, description = 'Run it') => re.test(JSON.stringify({ command, description }));
    const S = '/p/scripts/sprint-contract.mjs';
    for (const cmd of [
      `node ${S} ${sub}`, `node "${S}" ${sub}`, `node '${S}' ${sub} "$PLAN_PATH"`, `node "\${CLAUDE_PLUGIN_ROOT}/scripts/sprint-contract.mjs" ${sub}`,
      `cd "/a b" && node "/a b/sprint-contract.mjs" ${sub}; echo "exit $?"`, `ls\nnode ${S} ${sub}`, `# check the contract\nnode ${S} ${sub}`,
      `S="${S}"; node "$S" ${other}; node "$S" ${sub}`, `S=${S}\nnode $S ${sub}`, `S='${S}' && node "\${S}" ${sub}`,
      `OUT=$(node "${S}" ${sub})`, `if ! node ${S} ${sub}; then echo no; fi`, `CI=1 node ${S} ${sub} | head`,
    ]) assert.ok(hit(cmd), `not credited: ${cmd}`);
    for (const cmd of [
      `ls ${S} && git ${sub} --short`, `node ${S} ${other} ${sub}.md`, `node ${S} ${other} ${sub}`, `node ${S} ${sub}.md`, `node ${S} ${sub}-x`,
      `cat ${S} # ${sub}`, `# node ${S} ${sub}`, `ls\n# node ${S} ${sub}`, `# later; node ${S} ${sub}`, `grep ${sub} ${S}`, `echo node ${S} ${sub}`,
      `S="${S}"; ls "$S"; git ${sub}`, `S="${S}"; T=other.mjs; node "$T" ${sub}`, `node other.mjs ${sub}; ls ${S}`, `node ${S}; git ${sub}`, `node "$S" ${sub}`,
    ]) assert.ok(!hit(cmd), `credited: ${cmd}`);
    assert.ok(!hit('ls', `node ${S} ${sub}`), 'a description is not a call');
  });
}
