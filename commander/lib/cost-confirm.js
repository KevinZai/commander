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
 *   with: unchanged when the gate allows the run. When they said yes it carries the approved amount as both
 *   `costCeiling` and `maxBudgetUsd`, so the run is stopped at the very cap the menu showed: the top of the
 *   estimate, or the build's own budget when that is lower (Codex #341 F6).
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
  // The amount approved is the amount enforced: the child is started with exactly this --max-budget-usd.
  var budget = options.maxBudgetUsd != null ? Number(options.maxBudgetUsd) : null;
  var cap = budget != null && budget < estimate.estimateHigh ? budget : estimate.estimateHigh;
  io.write('\n  Estimated cost $' + estimate.estimateLow + '-$' + estimate.estimateHigh + ' (' + estimate.breakdown + ') is over your $' + check.ceiling + ' cost ceiling.\n');
  io.write('  If you run it, it stops at $' + cap + '. To stop being asked, raise costBlockThresholdUsd in your commander/config.json.\n');
  var choice = await io.select([
    { label: 'Run it', description: 'Start this build once, stopped at $' + cap },
    { label: 'Cancel', description: 'Nothing is dispatched' },
  ], 'Over your cost ceiling. Run this build?');
  if (choice !== 0) {
    io.write('\n  Not started.\n');
    return { proceed: false, asked: true, options: options };
  }
  return { proceed: true, asked: true, options: Object.assign({}, options, { costCeiling: estimate.estimateHigh, maxBudgetUsd: cap }) };
}

module.exports = { confirmCost: confirmCost };
