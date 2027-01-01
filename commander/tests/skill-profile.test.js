'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const commander = path.resolve(__dirname, '..');
const usage = path.join('commander', 'skill-usage.json');

function put(dir, file, contents = '') {
  const target = path.join(dir, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

function profiles(t, { fromHome = false } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-skills-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cwd = fromHome ? home : path.join(home, 'project');
  if (!fromHome) fs.mkdirSync(cwd);
  const primary = path.join(home, '.claude');
  const sibling = path.join(home, '.claude-other');
  const active = path.join(home, 'selected profile');
  const env = {
    HOME: home, USERPROFILE: home, CCC_OFFLINE: '1', CCC_TELEMETRY: '0',
    CLAUDE_CONFIG_DIR: sibling, CCC_CONFIG_DIR: active,
  };
  function run(...args) {
    return JSON.parse(execFileSync(process.execPath, args, { cwd, env, encoding: 'utf8' }));
  }
  function browser(expression, setup = '') {
    return run('-e', `const b = require(${JSON.stringify(path.join(commander, 'skill-browser'))});
      ${setup}
      console.log(JSON.stringify(${expression}));`);
  }
  function installed() {
    return run('-e', `const p = require(${JSON.stringify(path.join(commander, 'plugins'))});
      console.log(JSON.stringify(p.detectPlugins().installed.sort()));`);
  }
  return { primary, sibling, active, project: path.join(cwd, '.claude'), env, run, browser, installed };
}

test('AC-1: skill discovery selects one global profile alongside project skills and honors explicit dirs', t => {
  const { primary, sibling, active, project, env, browser } = profiles(t);
  for (const [dir, name] of [[primary, 'default'], [sibling, 'other'], [active, 'selected'], [project, 'local']]) {
    put(dir, `skills/probe-${name}/SKILL.md`);
  }
  const list = () => browser('b.listSkills().map(s => s.name).filter(n => n.startsWith("probe-")).sort()');
  assert.deepEqual(list(), ['probe-local', 'probe-selected']);
  assert.deepEqual(browser('b.listSkills([process.env.CLAUDE_CONFIG_DIR + "/skills"]).map(s => s.name)'), ['probe-other']);
  delete env.CCC_CONFIG_DIR;
  assert.deepEqual(list(), ['probe-local', 'probe-other']);
  delete env.CLAUDE_CONFIG_DIR;
  assert.deepEqual(list(), ['probe-default', 'probe-local']);
});

test('AC-1: plugin detection scans selected and project skills and commands only', t => {
  const { primary, sibling, active, project, installed } = profiles(t);
  put(primary, 'skills/gstack-ship/SKILL.md');
  put(sibling, 'commands/office-hours.md');
  put(active, 'skills/simone/SKILL.md');
  put(active, 'commands/ce-plan.md');
  put(project, 'skills/test-driven-development/SKILL.md');
  put(project, 'commands/configure-ecc.md');
  assert.deepEqual(installed(), ['compound-engineering', 'ecc', 'simone', 'superpowers']);
});

// Which gstack skill each build phase offers, and which phases the dispatch plan gives to gstack.
function gstackOffer(t, names, setup = () => {}) {
  const { active, run } = profiles(t);
  setup(active);
  for (const name of names) put(active, `skills/${name}/SKILL.md`);
  return run('-e', `const p = require(${JSON.stringify(path.join(commander, 'plugins'))});
    const d = p.detectPlugins();
    const offered = Object.values(d.phaseTools).flatMap(x => x.tools).filter(x => x.package === 'gstack').map(x => x.skill);
    const plan = p.buildDispatchPlan(d);
    console.log(JSON.stringify({ installed: d.installed, offered,
      planned: plan.filter(s => s.package === 'gstack').map(s => s.skill),
      unserved: plan.filter(s => !s.tool).length }));`);
}

test('gstack: a plain install offers the plain names', t => {
  const names = ['office-hours', 'plan-ceo-review', 'plan-eng-review', 'review', 'gstack-ship'];
  const got = gstackOffer(t, names);
  assert.deepEqual(got.installed, ['gstack']);
  assert.deepEqual(got.offered, names);
  assert.deepEqual(got.planned, ['office-hours', 'plan-ceo-review', 'review', 'gstack-ship']);
});

test('gstack: a prefixed install offers the prefixed names, even beside the user\'s own review skill', t => {
  const names = ['gstack-office-hours', 'gstack-plan-ceo-review', 'gstack-plan-eng-review', 'gstack-review', 'gstack-ship'];
  const got = gstackOffer(t, [...names, 'review']);
  assert.deepEqual(got.installed, ['gstack']);
  assert.deepEqual(got.offered, names);
  assert.deepEqual(got.planned, ['gstack-office-hours', 'gstack-plan-ceo-review', 'gstack-review', 'gstack-ship']);
});

test('gstack: with only gstack-ship installed, every other phase goes to the next tool or the fallback', t => {
  for (const names of [['gstack-ship'], ['gstack-ship', 'review']]) {
    const got = gstackOffer(t, names);
    assert.deepEqual(got.installed, ['gstack']);
    assert.deepEqual(got.offered, ['gstack-ship']);
    assert.deepEqual(got.planned, ['gstack-ship']);
    assert.equal(got.unserved, 0);
  }
});

test('gstack: a lone review skill does not count as gstack', t => {
  assert.deepEqual(gstackOffer(t, ['review']), { installed: [], offered: [], planned: [], unserved: 0 });
});

const noGstack = { installed: [], offered: [], planned: [], unserved: 0 };

test('gstack: an empty prefixed folder is not an installed skill', t => {
  assert.deepEqual(gstackOffer(t, [], dir => {
    fs.mkdirSync(path.join(dir, 'skills', 'gstack-review'), { recursive: true });
  }), noGstack);
});

test('gstack: a broken SKILL.md link is not an installed skill', t => {
  assert.deepEqual(gstackOffer(t, [], dir => {
    fs.mkdirSync(path.join(dir, 'skills', 'gstack-review'), { recursive: true });
    fs.symlinkSync(path.join(dir, 'skills', 'gstack', 'review', 'SKILL.md'), path.join(dir, 'skills', 'gstack-review', 'SKILL.md'));
  }), noGstack);
});

test('gstack: a lone review counts when it links into gstack, and not when it links elsewhere', t => {
  const linkReview = source => dir => {
    put(dir, `${source}/review/SKILL.md`);
    fs.mkdirSync(path.join(dir, 'skills', 'review'), { recursive: true });
    fs.symlinkSync(path.join(dir, source, 'review', 'SKILL.md'), path.join(dir, 'skills', 'review', 'SKILL.md'));
  };
  assert.deepEqual(gstackOffer(t, [], linkReview('skills/gstack')),
    { installed: ['gstack'], offered: ['review'], planned: ['review'], unserved: 0 });
  assert.deepEqual(gstackOffer(t, [], linkReview('dotfiles')).installed, []);
});

test('gstack: prefixed command files still count', t => {
  assert.deepEqual(gstackOffer(t, [], dir => put(dir, 'commands/gstack-review.md')).offered, ['gstack-review']);
});

test('gstack: a stray note in skills/ or an unreadable command file is not an installed skill', t => {
  const stray = gstackOffer(t, [], dir => put(dir, 'skills/gstack-review.md')).offered;
  // Root can read every file, so the unreadable half proves nothing there.
  const unreadable = process.getuid?.() === 0 ? [] : gstackOffer(t, [], dir => {
    put(dir, 'commands/gstack-review.md');
    fs.chmodSync(path.join(dir, 'commands', 'gstack-review.md'), 0o000);
  }).offered;
  assert.deepEqual({ stray, unreadable }, { stray: [], unreadable: [] });
});


test('superpowers: the listed skills are the ones the pinned copy ships, and a lookalike name is not it', t => {
  const { KNOWN_PACKAGES } = require('../plugins');
  const listed = Object.keys(KNOWN_PACKAGES.superpowers.skills);
  assert.ok(listed.length > 0);

  // The user's own skills under the names Commander used to list do not make Superpowers installed.
  const { active, project, installed } = profiles(t);
  for (const name of ['plan', 'tdd', 'code-review', 'verify']) put(active, `skills/${name}/SKILL.md`);
  assert.deepEqual(installed(), []);
  put(project, `skills/${listed[0]}/SKILL.md`);
  assert.deepEqual(installed(), ['superpowers']);

  const shipped = path.join(commander, '..', 'vendor', 'superpowers', 'skills');
  if (!fs.existsSync(shipped)) return t.skip('vendor/superpowers is not checked out');
  for (const name of listed) {
    const file = path.join(shipped, name, 'SKILL.md');
    assert.ok(fs.existsSync(file), `${name} is listed in commander/plugins.js but missing from vendor/superpowers`);
    assert.match(fs.readFileSync(file, 'utf8'), new RegExp(`^name: ${name}$`, 'm'));
  }
});

test('AC-1: starting in HOME does not treat the default profile as a project', t => {
  const { primary, active, browser, installed } = profiles(t, { fromHome: true });
  put(primary, 'skills/probe-default/SKILL.md');
  put(primary, 'commands/gstack-ship.md');
  put(active, 'skills/probe-selected/SKILL.md');
  put(active, 'commands/simone.md');
  assert.deepEqual(browser('b.listSkills().map(s => s.name).filter(n => n.startsWith("probe-"))'), ['probe-selected']);
  assert.deepEqual(installed(), ['simone']);
});

test('AC-2: the status line counts the selected profile and retains its bundled fallback', t => {
  const { primary, sibling, active, env, run } = profiles(t);
  const count = () => run(path.join(commander, 'status-line.js'), '--json').skillCount;
  const bundled = count();
  put(primary, 'skills/default/SKILL.md');
  put(sibling, 'skills/other/SKILL.md');
  put(sibling, 'skills/second/SKILL.md');
  assert.equal(count(), bundled);
  for (const name of ['one', 'two', 'three']) put(active, `skills/${name}/SKILL.md`);
  assert.equal(count(), 3);
  delete env.CCC_CONFIG_DIR;
  assert.equal(count(), 2);
  delete env.CLAUDE_CONFIG_DIR;
  assert.equal(count(), 1);
});

test('AC-3: a legacy usage read seeds only the selected profile on first write', t => {
  const { primary, sibling, active, browser } = profiles(t);
  const legacy = '{"probe":{"count":4,"outcomes":["error"]}}';
  const other = '{"probe":{"count":9}}';
  put(primary, usage, legacy);
  put(sibling, usage, other);
  assert.deepEqual(browser('b.getSkillUsageStats()'), JSON.parse(legacy));
  assert.equal(fs.existsSync(path.join(active, usage)), false);
  const updated = browser('b.getSkillUsageStats()', 'b.trackSkillUsage("probe", "success");');
  assert.equal(fs.readFileSync(path.join(primary, usage), 'utf8'), legacy);
  assert.equal(fs.readFileSync(path.join(sibling, usage), 'utf8'), other);
  const saved = JSON.parse(fs.readFileSync(path.join(active, usage), 'utf8'));
  assert.equal(saved.probe.count, 5);
  assert.deepEqual(saved.probe.outcomes, ['error', 'success']);
  assert.deepEqual(updated, saved);
});

test('AC-3: absent usage starts empty and writes only to CLAUDE_CONFIG_DIR', t => {
  const { primary, sibling, active, env, browser } = profiles(t);
  delete env.CCC_CONFIG_DIR;
  assert.deepEqual(browser('b.getSkillUsageStats()'), {});
  assert.equal(fs.existsSync(sibling), false);
  assert.equal(browser('b.getSkillUsageStats()', 'b.trackSkillUsage("first");').first.count, 1);
  assert.equal(fs.existsSync(primary), false);
  assert.equal(fs.existsSync(active), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(sibling, usage), 'utf8')).first.count, 1);
});

test('AC-3: recording usage never overwrites a linked sibling file', t => {
  const { active, sibling, browser } = profiles(t);
  const other = '{"probe":{"count":9}}';
  put(sibling, usage, other);
  fs.mkdirSync(path.join(active, 'commander'), { recursive: true });
  fs.linkSync(path.join(sibling, usage), path.join(active, usage));
  const saved = browser('b.getSkillUsageStats()', 'b.trackSkillUsage("probe");');
  assert.equal(saved.probe.count, 10);
  assert.equal(fs.readFileSync(path.join(sibling, usage), 'utf8'), other);
});

test('AC-3: a linked state directory cannot redirect writes into another profile', t => {
  const { active, sibling, browser } = profiles(t);
  const other = '{"probe":{"count":9}}';
  put(sibling, usage, other);
  fs.mkdirSync(active);
  fs.symlinkSync(path.join(sibling, 'commander'), path.join(active, 'commander'), 'junction');
  browser('b.getSkillUsageStats()', 'b.trackSkillUsage("probe");');
  assert.equal(fs.readFileSync(path.join(sibling, usage), 'utf8'), other);
});
