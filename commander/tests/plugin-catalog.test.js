'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const contract = require('../contract.json');

function scratch(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

function cockpit(root, home) {
  const run = spawnSync(process.execPath, [path.join(root, 'scripts/build-cockpit.mjs')], {
    cwd: home, env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home },
    encoding: 'utf8', maxBuffer: 5 * 1024 * 1024,
  });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(/window\.__COCKPIT__ = (.*);\n/.exec(run.stdout)[1]);
}

function runBlock(root, home, env, file, heading) {
  const text = fs.readFileSync(path.join(root, 'skills', file), 'utf8');
  assert.ok(text.includes(heading), heading);
  const block = /```bash\n([\s\S]*?)```/.exec(text.slice(text.indexOf(heading)));
  assert.ok(block, file);
  const run = spawnSync('bash', ['-c', block[1]], {
    cwd: home, env: { PATH: process.env.PATH, HOME: home, ...env }, encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim();
}

for (const [dir, ext, manifest, variable] of [
  ['cowork-plugin', '.md', '.claude-plugin', 'CLAUDE_PLUGIN_ROOT'],
  ['cowork-plugin-codex', '.toml', '.codex-plugin', 'PLUGIN_ROOT'],
]) {
  const root = path.join(__dirname, '..', dir);
  const files = fs.readdirSync(path.join(root, 'agents')).filter(f => f.endsWith(ext)).sort();
  const ids = files.map(f => path.basename(f, ext));

  test(dir + ' checkout builds the complete Cockpit from its own agents', t => {
    const { meta, agents } = cockpit(root, scratch(t));
    assert.equal(meta.pluginOnly, false);
    assert.equal(meta.version, contract.version);
    assert.equal(meta.agents, contract.specialist_agents);
    assert.deepEqual(agents.map(a => a.id), ids);
    const architect = agents.find(a => a.id === 'architect');
    assert.equal(architect.role, 'Architect');
    assert.ok(architect.desc.length > 0);
    const definition = fs.readFileSync(path.join(root, 'agents', 'architect' + ext), 'utf8');
    const model = ext === '.toml' ? /^model = "(.+)"$/m : /^model: (.+)$/m;
    assert.equal(architect.model, model.exec(definition)[1]);
  });

  test(dir + ' standalone Cockpit reads its local manifest and ignores other formats', t => {
    const home = scratch(t);
    const copy = path.join(home, 'cache', "Commander's plugin");
    fs.cpSync(root, copy, { recursive: true });
    const file = path.join(copy, manifest, 'plugin.json');
    const version = contract.version + '-fixture';
    fs.writeFileSync(file, JSON.stringify({ version }));
    fs.writeFileSync(path.join(copy, 'agents', ext === '.md' ? 'extra.toml' : 'extra.md'), 'unrelated');
    const { meta, agents } = cockpit(copy, home);
    assert.equal(meta.pluginOnly, true);
    assert.equal(meta.version, version);
    assert.equal(meta.agents, files.length);
    assert.deepEqual(agents.map(a => a.id), ids);
    assert.equal(require(path.join(copy, 'lib/menu-render.js')).readPluginVersion(), version);
    fs.renameSync(file, file + '.bak');
    const missing = cockpit(copy, home);
    assert.equal(missing.meta.version, 'unknown');
    assert.deepEqual(missing.agents, agents);
  });

  test(dir + ' Browse and guided setup read the same live catalog', { skip: process.platform === 'win32' }, t => {
    const home = scratch(t);
    const env = { [variable]: root };
    const header = runBlock(root, home, env, 'ccc-browse/SKILL.md', '### 1. Header');
    const setup = runBlock(root, home, env, 'ccc-start/SKILL.md', '### 5. Context');
    for (const output of [header, setup]) {
      assert.ok(output.split('\n').includes('agents=' + files.length), output);
      assert.ok(output.split('\n').includes('skills=' + contract.plugin_skills), output);
    }
    assert.ok(header.split('\n').includes('version=' + contract.version), header);
    const rows = JSON.parse(runBlock(root, home, env, 'ccc-browse/references/cascades.md', '## Agents'));
    const { agents } = cockpit(root, home);
    assert.deepEqual(rows.map(a => a.file), files);
    assert.deepEqual(rows.map(a => [a.name, a.model, a.desc]), agents.map(a => [a.name, a.model, a.desc]));
  });
}

test('Codex catalog decodes generated TOML metadata without reading fields from instructions', t => {
  const home = scratch(t);
  const root = path.join(home, 'cache', 'standalone');
  const source = path.join(__dirname, '..', 'cowork-plugin-codex');
  fs.cpSync(source, root, { recursive: true });
  const desc = 'Review "quoted" paths like C:\\tmp and literal $& strings.';
  fs.writeFileSync(path.join(root, 'agents', 'sample.toml'), [
    'name = "sample display"', 'description = ' + JSON.stringify(desc),
    'developer_instructions = """', 'name = "fake"', 'model = "fake"', '"""',
  ].join('\r\n'));
  const { agents, meta } = cockpit(root, home);
  const sample = agents.find(a => a.id === 'sample');
  assert.equal(meta.agents, agents.length);
  assert.equal(sample.name, 'sample display');
  assert.equal(sample.desc, desc);
  assert.equal(sample.model, '');
});
