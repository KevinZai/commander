'use strict';

// { startTime, command } for a live pid, or null when it cannot be read. Linux reads /proc (start time in clock
// ticks since boot); elsewhere `ps`. Shared by the daemon's pid file and the MCP server's store locks, so a pid
// that has been reused by another process is never mistaken for the original one.

var fs = require('fs');
var childProcess = require('child_process');

function processIdentity(pid) {
  pid = Number(pid);
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    var stat = fs.readFileSync('/proc/' + pid + '/stat', 'utf8');
    // Field 2 (comm) is parenthesised and may contain spaces: split after it.
    var rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    var startTime = rest[19]; // field 22 overall
    var command = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0').filter(Boolean).join(' ');
    if (startTime && command) return { startTime: 'proc:' + startTime, command: command };
  } catch (_) {}
  try {
    var lstart = childProcess.execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    var cmd = childProcess.execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (lstart && cmd) return { startTime: 'ps:' + lstart, command: cmd };
  } catch (_) {}
  return null;
}

module.exports = { processIdentity: processIdentity };
