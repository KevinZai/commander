'use strict';

// Simple mode's answer to the cost gate (CC-2257). A menu build has no flag to pass, and its budget is
// picked for it (level default, complexity score), so that budget never raises the operator's cost
// ceiling. When the estimate is over the ceiling the person is asked, with the numbers in front of them;
// where nobody can answer, the build is refused with the gate's own message.

/**
 * @param {{ evaluateCostGate: function }} dispatcher - commander/dispatcher.js
 * @param {string} task
 * @param {object} options - the dispatch options the build will use
 * @param {{ interactive: boolean, select: function(Array, string): Promise<number>, write: function(string): void }} io
 * @returns {Promise<{ proceed: boolean, asked: boolean, options: object }>} `options` is what to dispatch
 *   with: unchanged when the gate allows the run, and carrying the approved `costCeiling` (the estimate
 *   the person saw) when they said yes.
 */
async function confirmCost(dispatcher, task, options, io) {
  var check = dispatcher.evaluateCostGate(task, options, options.costCeiling);
  if (check.allowed) return { proceed: true, asked: false, options: options };

  // Only the operator's own threshold is theirs to waive here. A ceiling the caller set stays a refusal.
  if (check.ceilingSource !== 'config' || !io.interactive) {
    io.write('\n  ' + check.message + '\n');
    return { proceed: false, asked: false, options: options };
  }

  var estimate = check.estimate;
  var cap = options.maxBudgetUsd != null ? 'It stops at its $' + options.maxBudgetUsd + ' budget.' : 'It has no budget cap.';
  io.write('\n  Estimated cost $' + estimate.estimateLow + '-$' + estimate.estimateHigh + ' (' + estimate.breakdown + ') is over your $' + check.ceiling + ' cost ceiling.\n');
  io.write('  ' + cap + ' To stop being asked, raise costBlockThresholdUsd in your commander/config.json.\n');
  var choice = await io.select([
    { label: 'Run it', description: 'Start this build once, up to the estimate above' },
    { label: 'Cancel', description: 'Nothing is dispatched' },
  ], 'Over your cost ceiling. Run this build?');
  if (choice !== 0) {
    io.write('\n  Not started.\n');
    return { proceed: false, asked: true, options: options };
  }
  return { proceed: true, asked: true, options: Object.assign({}, options, { costCeiling: estimate.estimateHigh }) };
}

module.exports = { confirmCost: confirmCost };
