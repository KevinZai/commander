'use strict';

// Extension smoke test. Runs under plain `node --test` against the compiled
// output (npm test compiles first): the `vscode` module is stubbed, so no editor
// download is needed. Covers the catalogs, agent prompts and openExternal fallback.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const EXT_ROOT = path.resolve(__dirname, '..');
const OUT = path.join(EXT_ROOT, 'out');

function loadExtension(vscodeStub) {
  const originalLoad = Module._load;
  Module._load = function patched(request, ...rest) {
    if (request === 'vscode') return vscodeStub;
    return originalLoad.call(this, request, ...rest);
  };
  try {
    for (const key of Object.keys(require.cache)) {
      if (key.startsWith(OUT)) delete require.cache[key];
    }
    return require(path.join(OUT, 'extension.js'));
  } finally {
    Module._load = originalLoad;
  }
}

function makeVscode({ openExternalResult, openInDesktop = true }) {
  const calls = { commands: {}, trees: {}, warnings: [], infos: [], clipboard: [], external: [], inserted: [] };
  const stub = {
    Uri: { parse: (value) => ({ toString: () => value }) },
    EventEmitter: class { constructor() { this.event = () => ({ dispose() {} }); } fire() {} },
    TreeItem: class { constructor(label) { this.label = label; } },
    TreeItemCollapsibleState: { None: 0 },
    ThemeIcon: class { constructor(id) { this.id = id; } },
    window: {
      registerTreeDataProvider: (id, provider) => { calls.trees[id] = provider; return { dispose() {} }; },
      showQuickPick: async (items) => items[0],
      showWarningMessage: (message) => { calls.warnings.push(message); },
      showInformationMessage: (message) => { calls.infos.push(message); },
      activeTextEditor: undefined,
    },
    commands: {
      registerCommand: (id, fn) => { calls.commands[id] = fn; return { dispose() {} }; },
    },
    workspace: {
      getConfiguration: () => ({ get: (_key, fallback) => (_key === 'openInDesktop' ? openInDesktop : fallback) }),
    },
    env: {
      openExternal: async (uri) => {
        calls.external.push(String(uri));
        if (openExternalResult instanceof Error) throw openExternalResult;
        return openExternalResult;
      },
      clipboard: { writeText: async (text) => { calls.clipboard.push(text); } },
    },
  };
  return { stub, calls };
}

test('compiled output exists (run npm run compile first)', () => {
  assert.ok(fs.existsSync(path.join(OUT, 'extension.js')), 'out/extension.js missing');
});

test('skill catalog is unique and matches the plugin catalog', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(EXT_ROOT, 'src', 'data', 'skills.generated.json'), 'utf8'));
  assert.ok(catalog.length > 0);
  const names = catalog.map((s) => s.name);
  assert.equal(new Set(names).size, names.length, 'duplicate skill names in the picker');
  const commands = catalog.map((s) => s.command);
  assert.equal(new Set(commands).size, commands.length, 'duplicate picker commands');
  assert.equal(commands.filter((c) => c === '/ccc-build').length, 1);
  for (const skill of catalog) {
    assert.equal(skill.command, '/' + skill.name);
    assert.ok(skill.description.length > 0, skill.name);
  }

  const skillsDir = path.resolve(EXT_ROOT, '..', 'commander', 'cowork-plugin', 'skills');
  if (!fs.existsSync(skillsDir)) return; // packaged copy without the repository: structural checks only
  const onDisk = fs.readdirSync(skillsDir).filter((d) => fs.existsSync(path.join(skillsDir, d, 'SKILL.md'))).sort();
  assert.deepEqual([...names].sort(), onDisk, 'run `npm run gen:skills` in vscode-extension/');
});

test('AC-1: picker and tree each list every shipped agent ID exactly once', async () => {
  const dir = path.resolve(EXT_ROOT, '..', 'commander', 'cowork-plugin', 'agents');
  const ids = fs.readdirSync(dir).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3)).sort();
  assert.ok(ids.includes('verifier'));
  const { stub, calls } = makeVscode({ openExternalResult: true });
  loadExtension(stub).activate({ subscriptions: [] });
  let picks;
  stub.window.showQuickPick = async items => { picks = items; };
  await calls.commands['ccc.openAgentPicker']();
  const tree = await calls.trees['ccc.agents'].getChildren();
  assert.deepEqual(picks.map(item => item.agentId).sort(), ids);
  assert.deepEqual(tree.map(item => item.agentId).sort(), ids);
  assert.deepEqual(calls.external, [], 'cancelling the picker should not open a prompt');
});

for (const [label, id] of [['C# Reviewer', 'csharp-reviewer'], ['Verifier', 'verifier']]) {
  test(`AC-2: picker launches ${label} by its canonical ID`, async () => {
    const { stub, calls } = makeVscode({ openExternalResult: true });
    stub.window.showQuickPick = async items => items.find(item => item.label === label);
    loadExtension(stub).activate({ subscriptions: [] });
    await calls.commands['ccc.openAgentPicker']();
    assert.equal(calls.external.length, 1);
    const prompt = new URL(calls.external[0]).searchParams.get('prompt');
    assert.match(prompt, new RegExp(`^Use the @${id} agent\\b`));
  });

  test(`AC-3: tree launches ${label} by its canonical ID`, async () => {
    const { stub, calls } = makeVscode({ openExternalResult: true });
    loadExtension(stub).activate({ subscriptions: [] });
    const tree = await calls.trees['ccc.agents'].getChildren();
    const item = tree.find(item => item.label === label);
    assert.ok(item, `missing tree item for ${label}`);
    await calls.commands[item.command.command](...item.command.arguments);
    assert.equal(calls.external.length, 1);
    const prompt = new URL(calls.external[0]).searchParams.get('prompt');
    assert.match(prompt, new RegExp(`^Use the @${id} agent\\b`));
  });
}

test('every contributed command is registered by activate()', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(EXT_ROOT, 'package.json'), 'utf8'));
  const { stub, calls } = makeVscode({ openExternalResult: true });
  loadExtension(stub).activate({ subscriptions: [] });
  for (const c of pkg.contributes.commands) {
    assert.equal(typeof calls.commands[c.command], 'function', `${c.command} is contributed but not registered`);
  }
});

test('openExternal resolving true launches Desktop without a fallback message', async () => {
  const { stub, calls } = makeVscode({ openExternalResult: true });
  loadExtension(stub).activate({ subscriptions: [] });
  await calls.commands['ccc.openCommandHub']();
  assert.equal(calls.external.length, 1);
  assert.match(calls.external[0], /^vscode:\/\/anthropic\.claude-code\/\?prompt=%2Fccc$/);
  assert.deepEqual(calls.warnings, []);
  assert.deepEqual(calls.clipboard, []);
});

for (const [outcome, openExternalResult] of [['resolves false', false], ['rejects', new Error('no handler')]]) {
  test(`AC-1: openExternal ${outcome} and copy fails without an editor, leaving the prompt visible`, async () => {
    const { stub, calls } = makeVscode({ openExternalResult });
    const attempts = [];
    stub.env.clipboard.writeText = async (text) => {
      attempts.push(text);
      throw new Error('clipboard denied');
    };
    loadExtension(stub).activate({ subscriptions: [] });
    await calls.commands['ccc.openCommandHub']();
    assert.deepEqual(attempts, ['/ccc']);
    assert.equal(calls.warnings.length, 1);
    assert.doesNotMatch([...calls.warnings, ...calls.infos].join('\n'), /copied/i);
    assert.match(calls.warnings[0], /did not open.*could not copy to clipboard.*\/ccc/i);
  });

  test(`AC-2: openExternal ${outcome} and a successful copy is reported`, async () => {
    const { stub, calls } = makeVscode({ openExternalResult });
    loadExtension(stub).activate({ subscriptions: [] });
    await calls.commands['ccc.openCommandHub']();
    assert.deepEqual(calls.clipboard, ['/ccc']);
    assert.equal(calls.warnings.length, 1);
    assert.match(calls.warnings[0], /did not open.*Copied to clipboard: \/ccc/);
  });
}

test('AC-3: a failed copy still inserts the prompt into the active editor', async () => {
  const { stub, calls } = makeVscode({ openExternalResult: false });
  stub.env.clipboard.writeText = async () => { throw new Error('clipboard denied'); };
  stub.window.activeTextEditor = {
    selection: { active: 'cursor' },
    edit: (build) => build({ insert: (pos, text) => calls.inserted.push([pos, text]) }),
  };
  loadExtension(stub).activate({ subscriptions: [] });
  await calls.commands['ccc.openCommandHub']();
  assert.deepEqual(calls.inserted, [['cursor', '/ccc\n']]);
  assert.match(calls.warnings[0], /could not copy to clipboard/i);
});

test('documentation links report a false openExternal result', async () => {
  const { stub, calls } = makeVscode({ openExternalResult: false });
  loadExtension(stub).activate({ subscriptions: [] });
  await calls.commands['ccc.openBible']();
  assert.equal(calls.warnings.length, 1);
  assert.match(calls.warnings[0], /BIBLE\.md/);
});
