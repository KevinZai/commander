'use strict';

// The directory a dispatch runs in. An imported project is bound by its
// absolute, symlink-resolved root: a relative path would resolve against
// whatever directory Commander is restarted from, and a project that has gone
// missing must stop the dispatch instead of silently running in the launch
// directory with another project's context.

var fs = require('fs');
var path = require('path');

// On win32 `C:repo` is relative to drive C's own current directory, not to `base`; joining
// the two gave C:\work\C:repo. A drive-relative path or base is refused with a clear
// error instead (Codex #302 delta4).
var DRIVE_RELATIVE = /^[A-Za-z]:(?![\\/])/;

// Absolute real path of an existing directory, or throws with the reason.
// The path is resolved as supplied by the OS (realpath(3)): `..` after a symlink
// is the link target's parent. path.resolve and the JS fs.realpathSync both
// collapse `..` lexically first, which on macOS turns /var/.. into / instead of
// /private (Codex #302 delta3 NH2).
function normalizeRoot(dir, base) {
  if (dir == null || String(dir).trim() === '') throw new Error('No project directory given.');
  var win = process.platform === 'win32';
  var P = win ? path.win32 : path;
  var supplied = String(dir);
  if (win && DRIVE_RELATIVE.test(supplied)) {
    // On the base's own drive, `C:repo` is relative to that drive's current directory, which is the base: resolve
    // it there (the pre-#302 behaviour, CC-2226, ex CC-2207 L302-20). On another drive that directory is unknown.
    var sameDriveBase = base ? String(base) : process.cwd();
    if (P.isAbsolute(sameDriveBase) && !DRIVE_RELATIVE.test(sameDriveBase)
      && sameDriveBase.slice(0, 2).toLowerCase() === supplied.slice(0, 2).toLowerCase()) {
      supplied = sameDriveBase.replace(/[\\/]+$/, '') + P.sep + supplied.slice(2);
    } else {
      throw new Error('Project directory is drive-relative (' + supplied + '); give a full path that starts with '
        + supplied.slice(0, 2) + '\\.');
    }
  }
  var abs = supplied;
  if (!P.isAbsolute(supplied)) {
    var from = base ? String(base) : process.cwd();
    if (win && DRIVE_RELATIVE.test(from)) {
      throw new Error('Base directory is drive-relative (' + from + '); give a full path.');
    }
    if (!P.isAbsolute(from)) from = process.cwd() + P.sep + from;
    abs = from + P.sep + supplied;
  }
  var real;
  try { real = fs.realpathSync.native(abs); } catch (_e) {
    throw new Error('Project directory does not exist: ' + abs);
  }
  if (!fs.statSync(real).isDirectory()) throw new Error('Project path is not a directory: ' + real);
  return real;
}

// Validate a stored root: it must be absolute (never re-resolved against the
// current directory) and still exist. Returns { dir } or { error }.
function checkStoredRoot(dir, label) {
  var what = label || 'Imported project';
  var P = process.platform === 'win32' ? path.win32 : path;
  if (!P.isAbsolute(String(dir))) {
    return { dir: null, error: what + ' path is not absolute (' + dir + '); re-import it with Open project.' };
  }
  // A stored root is canonical when it is saved, so one that is now a symlink was swapped after the fact: refuse
  // it instead of silently rebinding to the link's target (CC-2226, ex CC-2207 L302-02).
  var linked = false;
  try { linked = fs.lstatSync(String(dir)).isSymbolicLink(); } catch (_e) { /* missing: normalizeRoot reports it */ }
  if (linked) {
    return { dir: null, error: what + ' path is now a symlink (' + dir + '); re-import the project with Open project.' };
  }
  var real;
  try { real = normalizeRoot(dir); } catch (e) {
    return { dir: null, error: what + ' is unavailable: ' + e.message + '. Re-import it or clear it before dispatching.' };
  }
  // Every root is saved in its canonical (realpath) form, so a stored root must resolve to itself. A mismatch means
  // a parent directory was swapped for a symlink after it was saved, or the value predates canonical storage (an
  // older release could save /var/tmp, which macOS resolves to /private/var/tmp); either way it is refused rather
  // than rebound to whatever it resolves to now (review of PR #308, High 2).
  // Compared as is: no separator trimming (it would change a root such as C:\ or a UNC share root) and no
  // backslash handling on POSIX, where a backslash is an ordinary file name character. Windows paths compare
  // case-insensitively.
  var stored = String(dir);
  var same = process.platform === 'win32' ? stored.toLowerCase() === real.toLowerCase() : stored === real;
  if (!same) {
    return { dir: null, error: what + ' path ' + dir + ' now resolves to ' + real
      + '; a parent directory may have been replaced. Re-import the project with Open project.' };
  }
  return { dir: real, error: null };
}

// The active project's root from Commander state. No active project means
// { dir: null, error: null }: dispatches run in the launch directory by design.
function activeRoot(currentState) {
  var ap = currentState && currentState.activeProject;
  if (!ap || !ap.dir) return { dir: null, error: null };
  return checkStoredRoot(ap.dir, 'Imported project');
}

// The directory a session was bound to when it was dispatched. A session saved before binding that has a Claude
// session id resumes that conversation in the active project (still validated); one with neither would start a
// fresh, editable run of its task in whatever project is active now, so it is refused (CC-2226, ex CC-2207 L302-02).
function sessionRoot(session, currentState) {
  if (session && session.projectDir) return checkStoredRoot(session.projectDir, 'Session project');
  if (!session || !session.claudeSessionId) {
    return { dir: null, error: 'this session predates project binding and has no Claude session to resume; start a new task instead.' };
  }
  return activeRoot(currentState);
}

module.exports = {
  normalizeRoot: normalizeRoot,
  checkStoredRoot: checkStoredRoot,
  activeRoot: activeRoot,
  sessionRoot: sessionRoot
};
