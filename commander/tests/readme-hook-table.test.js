'use strict';

// The plugin README lists every hook handler by event. It must match hooks.json, row by row and in total.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PLUGIN = path.resolve(__dirname, '..', 'cowork-plugin');

test('README hook table matches hooks.json', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'));
  const registered = Object.fromEntries(Object.entries(hooks).map(([event, groups]) => [
    event, groups.flatMap(g => g.hooks.map(h => /([\w-]+)\.js"/.exec(h.command)[1])).sort(),
  ]));

  const readme = fs.readFileSync(path.join(PLUGIN, 'README.md'), 'utf8');
  const section = readme.split(/^## /m).find(s => s.startsWith('Lifecycle hooks'));
  const documented = {};
  let sum = 0;
  for (const [, event, handlers, count] of section.matchAll(/^\| `(\w+)` \| (.+) \| (\d+) \|$/gm)) {
    // Names in parentheses run inside the handler before them, not as handlers of their own.
    documented[event] = [...handlers.replace(/\([^)]*\)/g, '').matchAll(/`([\w-]+)`/g)].map(m => m[1]).sort();
    assert.equal(documented[event].length, Number(count), `${event}: count matches the names listed`);
    sum += Number(count);
  }
  assert.deepEqual(documented, registered);
  const [, events, total] = /\*\*(\d+) events\*\* \| \*\*(\d+) handlers\*\*/.exec(section);
  assert.deepEqual([Number(events), Number(total)], [Object.keys(registered).length, sum]);
});
