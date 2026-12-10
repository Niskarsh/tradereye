/** Algo Lab iteration 26 (refining W on the daily list): what the Run button starts (safe to import in the browser) */
export const I26_STATUS_KEY = 'setups/ml/iter26-status.json';
/** the iteration the Run button starts (scripts/ml_iter26.py ITERATION must match: tests/iter26.test.ts checks) */
export const I26_ITERATION = 26;
export const I26_QUESTION = 'Refining W on the day\'s best 50 (iteration 24\'s list, the control C): the list learning R with a wider clip; the second trade only a top-20 stock; the target at 2R or 3R (stop still 1R); sizing by morning rank, signal strength or both (A never above ₹300, B up to ₹450); half size in losing streaks (last 20 / 10 / 5 trades). Each against C; rule fixed before the run.';
/** iteration 26's extra dataset columns: F's realistic-fill short with the target at 1 and 1.5 usual daily ranges (2R and 3R;
 *  the stop stays ½ the range = 1R). scripts/ml_iter26.py reads them by these names. */
export const I26_TARGETS = [1, 1.5];
export const I26_TARGET_COLS = ['nbSx2', 'nbSx3'];
