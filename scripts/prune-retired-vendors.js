#!/usr/bin/env node
'use strict';
// prune-retired-vendors.js <repo-dir>
// A release that drops a vendor submodule removes its gitlink, but on an existing checkout git can leave the old
// folder behind ("unable to rmdir"), with the dropped files still on disk. This removes the checkouts of the vendors
// named below, and their copies under .git/modules, only when .gitmodules no longer lists them. It touches nothing
// else: no other path is removed, and a symlink in place of a vendor folder is left alone.
var fs = require('fs');
var path = require('path');

// Vendors removed from CC Commander, by folder name under vendor/ (2026-12-02: licence policy).
var RETIRED = ['claude-code-ultimate-guide', 'mengto-skills', 'ui-ux-pro-max-skill'];

function registered(repo) {
  var names = new Set();
  var text = '';
  try { text = fs.readFileSync(path.join(repo, '.gitmodules'), 'utf8'); } catch (_e) { return names; }
  var re = /^\s*path\s*=\s*vendor\/([^\s/]+)\s*$/gm;
  var m;
  while ((m = re.exec(text)) !== null) names.add(m[1]);
  return names;
}

function removeDir(p) {
  var st;
  try { st = fs.lstatSync(p); } catch (_e) { return false; }
  if (!st.isDirectory()) return false; // never follow or delete a symlink or a file
  fs.rmSync(p, { recursive: true, force: true });
  return true;
}

function prune(repo) {
  var keep = registered(repo);
  var removed = [];
  RETIRED.forEach(function(name) {
    if (keep.has(name)) return;
    if (removeDir(path.join(repo, 'vendor', name))) removed.push('vendor/' + name);
    if (removeDir(path.join(repo, '.git', 'modules', 'vendor', name))) removed.push('.git/modules/vendor/' + name);
  });
  return removed;
}

if (require.main === module) {
  var repo = process.argv[2];
  if (!repo) { console.error('usage: prune-retired-vendors.js <repo-dir>'); process.exit(2); }
  try {
    prune(path.resolve(repo)).forEach(function(p) { console.log('  Removed retired vendor checkout: ' + p); });
  } catch (e) {
    console.error('  ! Could not remove a retired vendor checkout: ' + e.message);
    process.exit(1);
  }
}

module.exports = { prune: prune, RETIRED: RETIRED };
