'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const tui = require('../tui');
const browser = require('../skill-browser');
process.env.CCC_TELEMETRY = '0';
const Engine = require('../engine');

function catalog(size) {
  return Array.from({ length: size }, (_, i) => ({
    name: 'Skill ' + (i + 1),
    dirName: 'command-' + (i + 1),
    path: 'skills/command-' + (i + 1) + '/SKILL.md',
    description: 'Description ' + (i + 1),
  }));
}

async function browse(t, skills, choices, megaOnly = false) {
  const engine = new Engine();
  const menus = [], previews = [], builds = [];
  let output = '';
  const write = process.stdout.write.bind(process.stdout);
  t.mock.method(process.stdout, 'write', (chunk, ...args) => {
    if (typeof chunk !== 'string') return write(chunk, ...args); // Keep node:test's binary events intact.
    output += chunk;
    return true;
  });
  t.mock.method(engine, 'pause', async () => {});
  t.mock.method(engine, 'executeBuild', async task => { builds.push(task); });
  t.mock.method(browser, 'listSkills', () => skills);
  t.mock.method(browser, 'getSkillPreview', path => { previews.push(path); return 'Preview of ' + path; });
  t.mock.method(tui, 'select', async (items, prompt) => {
    const labels = items.map(item => item.label);
    menus.push(labels);
    const choice = choices.shift();
    if (typeof choice === 'number') return choice;
    const index = labels.indexOf(choice);
    assert.notEqual(index, -1, 'Expected ' + choice + ' in ' + labels.join(', '));
    const fallback = tui.renderFallbackMenu(items, prompt);
    return fallback.indexOf(fallback.keys[index]);
  });

  const result = await engine.browseSkills(megaOnly);
  assert.deepEqual(choices, [], 'all menu choices should be consumed');
  return { result, menus, previews, builds, output: tui.stripAnsi(output) };
}

test('AC-3: an empty catalog reports no skills and exits without prompting', async t => {
  const { result, menus, output } = await browse(t, [], []);
  assert.deepEqual(menus, []);
  assert.match(output, /No skills found/);
  assert.deepEqual(result, { next: 'learn-skill' });
});

for (const [size, pageSizes] of [[1, [1]], [9, [9]], [10, [10]], [11, [10, 1]], [20, [10, 10]], [21, [10, 10, 1]]]) {
  test('AC-1: catalog size ' + size + ' shows all skills in order with only valid page controls', async t => {
    const skills = catalog(size);
    const choices = pageSizes.slice(1).map(() => 'Next page');
    const { menus, previews, builds, result } = await browse(t, skills, [...choices, 'Back']);
    const names = skills.map(s => s.name);
    for (const [i, count] of pageSizes.entries()) {
      const expected = names.splice(0, count);
      if (i < pageSizes.length - 1) expected.push('Next page');
      if (i > 0) expected.push('Previous page');
      assert.deepEqual(menus[i], [...expected, 'Back']);
    }
    assert.deepEqual(previews, []);
    assert.deepEqual(builds, []);
    assert.deepEqual(result, { next: 'learn-skill' });
  });
}

test('AC-2, AC-3: preview Back keeps the page, Previous returns one page and Try uses that skill', async t => {
  const skills = catalog(21);
  const { menus, previews, builds, output, result } = await browse(t, skills, [
    'Next page', 'Next page', 'Skill 21', 'Back', 'Previous page', 'Skill 17', 'Try it now',
  ]);
  assert.match(output, /page 3 of 3/i);
  assert.deepEqual(menus[4], menus[2]);
  assert.deepEqual(menus[5], menus[1]);
  assert.deepEqual(previews, [skills[20].path, skills[16].path]);
  assert.ok(output.includes('Preview of ' + skills[16].path));
  assert.deepEqual(builds, ['Use the /command-17 skill']);
  assert.deepEqual(result, { next: 'main-menu' });
});

test('AC-4: mega-only filtering happens before paging and cancel never dispatches', async t => {
  const skills = catalog(22);
  skills.forEach((skill, i) => { skill.isMega = i % 2 === 1; });
  const { menus, builds, previews, result } = await browse(t, skills, ['Next page', -1], true);
  assert.deepEqual(menus[1], ['Skill 22', 'Previous page', 'Back']);
  assert.deepEqual(previews, []);
  assert.deepEqual(builds, []);
  assert.deepEqual(result, { next: 'learn-skill' });
});

test('AC-2, AC-3: a duplicate display name on page two previews its own path and can be cancelled', async t => {
  const skills = catalog(11);
  skills[10].name = skills[0].name;
  const { previews, builds, result } = await browse(t, skills, ['Next page', 'Skill 1', -1]);
  assert.deepEqual(previews, [skills[10].path]);
  assert.deepEqual(builds, []);
  assert.deepEqual(result, { next: 'learn-skill' });
});
