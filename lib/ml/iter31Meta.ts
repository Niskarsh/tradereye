/** Algo Lab iteration 31 (size by confidence): what the Run button starts (safe to import in the browser). 30 is the multi-day run without a loan, on its own branch. */
export const I31_STATUS_KEY = 'setups/ml/iter31-status.json';
/** the iteration the Run button starts (scripts/ml_iter31.py ITERATION must match: tests/iter31.test.ts checks) */
export const I31_ITERATION = 31;
export const I31_QUESTION = 'Position size by confidence: the max risk of a trade stays fixed and a less sure trade gets only part of it. TP2 at 4 a day, the same trades at five ways of sizing (by the odds so far, by score thirds, bottom third skipped, by the morning rank, thirds and rank averaged) against full size every time. First it checks whether a higher score wins more at all, on months the model never saw. It needs the TP2 dataset of a My Setups Re-run from the last 7 days (no Dhan of its own), about an hour. Rule fixed before the run.';
