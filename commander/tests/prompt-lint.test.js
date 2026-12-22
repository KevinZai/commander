'use strict';

// docs/PROMPT-STANDARD.md §5 is enforced by scripts/prompt-lint.js; this suite is part of test:ci.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const LINT = path.join(__dirname, '..', '..', 'scripts', 'prompt-lint.js');
const run = (...args) => spawnSync(process.execPath, [LINT, ...args], { encoding: 'utf8' });

test('every shipped prompt file passes prompt-lint', () => {
  const r = run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('section 0 wording is rejected in prose and ignored in code and labels', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-lint-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lint = (text) => {
    const file = path.join(dir, 'p.md');
    fs.writeFileSync(file, text);
    return run(file);
  };
  const bad = {
    booster: 'You MUST run this.',
    'verification ritual': 'Then double-check your work.',
    'reasoning scaffold': 'First, think step by step.',
    'mandatory delegation': 'Always spawn a reviewer.',
  };
  const more = [['booster', 'This is _NEVER_ fine.'], ['verification ritual', 'Double check it.'], ['reasoning scaffold', 'Think step-by-step.']];
  for (const [name, text] of [...Object.entries(bad), ...more]) {
    const r = lint(text);
    assert.equal(r.status, 1, name);
    assert.match(r.stdout, new RegExp(`${name}: "`));
  }
  for (const text of ['Run `NEVER` here.', '```\nALWAYS spawn\n```', 'Tag each MUST, SHOULD or COULD.', 'Severity: CRITICAL', 'Codex GPT-6.2 Sol runs it.', 'GPT-6.10 Sol', '- Step:\n\n  ```bash\n  # NEVER run as root\n  ```', '> ```\n> ALWAYS\n> ```', 'Tag MUST/SHOULD/COULD.', 'Do not always spawn one.']) {
    const r = lint(text);
    assert.equal(r.status, 0, `${text}\n${r.stdout}`);
  }
  // Prose after a closed indented fence is still checked.
  assert.equal(lint('- Step:\n\n  ```bash\n  ls\n  ```\n\nYou MUST stop.').status, 1);
});
