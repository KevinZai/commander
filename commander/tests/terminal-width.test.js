'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { runInNewContext } = require('node:vm');

// Keep terminal dimensions and permission checks local to the fixture.
function loadRenderer(file, columns, doubles) {
  const filename = require.resolve(file);
  const localRequire = createRequire(filename);
  const mod = { exports: {} };
  runInNewContext(readFileSync(filename, 'utf8'), {
    module: mod,
    process: { stdout: { columns }, env: {} },
    require: name => doubles[name] ?? localRequire(name),
  }, { filename });
  return mod.exports;
}

// Expected horizontal strokes in the status panel, headers and separator.
for (const [columns, statusWidth, headerWidth, separatorWidth] of [
  // AC-1: narrow terminals keep the content and omit strokes that cannot fit.
  [1, 0, 0, 0],
  [2, 0, 0, 0],
  [3, 0, 0, 0],
  [4, 0, 0, 0],
  [5, 0, 0, 1],
  // AC-2: preserve the boundary, normal widths, caps and non-TTY fallback.
  [6, 1, 0, 2],
  [40, 35, 34, 36],
  [80, 67, 66, 56],
  [0, 67, 66, 56],
  [undefined, 67, 66, 56],
]) {
  test(`terminal borders (columns=${columns ?? 'unspecified'})`, () => {
    const tui = loadRenderer('../tui', columns, { figlet: {} });
    const cockpit = loadRenderer('../cockpit', columns, {
      './tui': tui,
      os: { homedir: () => '/home/test' },
      fs: { existsSync: () => false },
    });
    const status = tui.stripAnsi(cockpit.renderCockpitStatus({ model: 'Demo', cwd: '/project' })).split('\n');
    assert.equal(status[0], '  ╭' + '─'.repeat(statusWidth) + '╮');
    assert.match(status[1], /Demo/);
    assert.equal(status[4], '  ╰' + '─'.repeat(statusWidth) + '╯');

    const banner = tui.renderBanner('Example');
    assert.equal(tui.renderCompactHeader('Example'), banner);
    const lines = tui.stripAnsi(banner).split('\n');
    assert.equal(lines[0], '  ╔' + '═'.repeat(headerWidth) + '╗');
    assert.match(lines[1], /CC COMMANDER/);
    assert.equal(lines[2], '  ║ ' + 'Example'.padEnd(headerWidth) + ' ║');
    assert.equal(lines[3], '  ╠' + '═'.repeat(headerWidth) + '╣');
    assert.equal(tui.stripAnsi(tui.renderSeparator()), '  ' + '─'.repeat(separatorWidth) + '\n');
  });
}
