'use strict';

const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const { before, describe, test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { splitArgs, parseDispatch } = require('../lib/dispatch-args');

// This file doubles as the vscode module. Use a known executable for CLI
// resolution, but only record terminal options, never start a process.
const commands = new Map();
exports.commands = { registerCommand(id, handler) { commands.set(id, handler); } };
exports.workspace = {
  isTrusted: true,
  getConfiguration: () => ({ inspect: () => ({ globalValue: process.execPath }) }),
};
exports.window = { registerWebviewViewProvider() {} };

describe('CC Commander: Dispatch Task', {
  skip: (!registerHooks || !process.features.typescript) && 'requires Node with native TypeScript and module hooks',
}, () => {
  before(() => {
    const hooks = registerHooks({
      resolve(name, context, next) {
        if (name === 'vscode') return { url: pathToFileURL(__filename).href, shortCircuit: true };
        return next(name, context);
      },
    });
    try {
      require('../../extension/src/extension.ts').activate({ subscriptions: [] });
    } finally {
      hooks.deregister();
    }
  });

  async function dispatch(input) {
    const terminals = [];
    let prompt;
    exports.window.showInputBox = async options => { prompt = options; return input; };
    exports.window.createTerminal = options => {
      terminals.push(options);
      return { show() {} };
    };
    await commands.get('ccCommander.dispatch')();
    return { prompt, terminals };
  }

  test('AC-1: passes a literal task to the dispatch parser after the option terminator', async () => {
    for (const task of ['  Review  "two files" & $HOME  ', '--help', '--update --json']) {
      const { terminals } = await dispatch(task);
      assert.equal(terminals.length, 1);
      const { shellPath, shellArgs } = terminals[0];
      assert.equal(shellPath, process.execPath);
      const split = splitArgs(shellArgs);
      assert.equal(parseDispatch(split).task, task);
      assert.deepEqual(split.flags, ['--dispatch']);
      assert.deepEqual(shellArgs, ['--dispatch', '--', task]);
    }
  });

  test('AC-2: cancel, empty and whitespace-only input never open a terminal', async () => {
    for (const input of [undefined, '', '  \t ']) {
      const { prompt, terminals } = await dispatch(input);
      assert.equal(terminals.length, 0);
      assert.ok(prompt.validateInput('   '));
      assert.equal(prompt.validateInput('review this'), undefined);
    }
  });

  test('AC-3: an untrusted workspace gets the trust warning before any prompt or terminal', async t => {
    exports.workspace.isTrusted = false;
    t.after(() => { exports.workspace.isTrusted = true; });
    exports.window.showWarningMessage = t.mock.fn();
    const { prompt, terminals } = await dispatch('review this');
    assert.equal(exports.window.showWarningMessage.mock.callCount(), 1);
    assert.equal(prompt, undefined);
    assert.equal(terminals.length, 0);
  });
});
