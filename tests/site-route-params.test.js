'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..', 'site', 'app');

function dynamicFiles(dir, inDynamic = false) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return dynamicFiles(full, inDynamic || entry.name.startsWith('['));
    return inDynamic && /^(page|route)\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

// Next 16 passes `params` as a Promise. Casting it to a plain object leaves every
// field undefined, which broke the blog and creator preview images.
test('site routes with a dynamic segment await params', () => {
  const files = dynamicFiles(APP).filter((file) => /\bparams\b/.test(fs.readFileSync(file, 'utf8')));
  assert.ok(files.length >= 3, 'expected the dynamic site routes to be found');
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    const name = path.relative(APP, file);
    assert.match(source, /await params\b/, `${name} must await params`);
    assert.doesNotMatch(source, /params as unknown as/, `${name} must not cast params`);
  }
});
