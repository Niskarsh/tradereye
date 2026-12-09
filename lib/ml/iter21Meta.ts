/** Algo Lab iteration 21 (iteration 10 with the entry moved up by the charges): what the Run button starts (safe to import in the browser) */
export const I21_STATUS_KEY = 'setups/ml/iter21-status.json';
/** the iteration the Run button starts (scripts/ml_iter21.py ITERATION must match: tests/iter21.test.ts checks) */
export const I21_ITERATION = 21;
export const I21_QUESTION = 'Built on iteration 10 (Algo Live as now), same signals, same stop, same target, same quantity: if the short is a limit order placed higher by the charges (so iteration 10\'s entry becomes the true break-even after costs), does it make more money in total, or do the orders that never fill turn out to be the winners? Offsets: this trade\'s charges in ticks, half of that, 2 and 4 ticks; each waiting 10, 20 or 30 minutes. Judged on R per month (all signals), not R per filled trade.';
