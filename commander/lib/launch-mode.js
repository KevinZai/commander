'use strict';

// How `ccc` starts: 'split' (tmux split, the default in a terminal) or 'simple' (the menu in this pane).
// Precedence: --simple, CCC_SIMPLE or already being inside the split session (CCC_TMUX_SESSION) give simple;
// with no terminal there is no tmux pane to draw, so simple; an explicit --split gives split; otherwise the
// launchMode saved by /ccc-settings ("simple" or "split") decides, and anything else keeps split (CC-2211).
function launchMode(opts) {
  var o = opts || {};
  var flags = o.flags || [];
  var env = o.env || {};
  var config = o.config || {};
  if (flags.indexOf('--simple') !== -1 || env.CCC_SIMPLE || env.CCC_TMUX_SESSION) return 'simple';
  if (!o.isTTY) return 'simple';
  if (flags.indexOf('--split') !== -1) return 'split';
  return config.launchMode === 'simple' ? 'simple' : 'split';
}

module.exports = { launchMode: launchMode };
