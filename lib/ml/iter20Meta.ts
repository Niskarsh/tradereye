/** Algo Lab iteration 20 (selectivity on iteration 10, swing re-run on fixed data): what the Run button starts (safe to import in the browser) */
export const I20_STATUS_KEY = 'setups/ml/iter20-status.json';
/** the iteration the Run button starts (scripts/ml_iter20.py ITERATION must match: tests/iter20.test.ts checks) */
export const I20_ITERATION = 20;
export const I20_QUESTION = 'Two parts. Intraday, built on iteration 10 (Algo Live as now): is selectivity the answer? Does a higher model score mean a better trade, and do stricter bars set on past months (about 5 and about 3 trades a week, never more than 2 a day, nothing filled first-come) or skipping the rest of a bad month / the week after a bad week make more per trade and more per unit of drawdown? Swing: iteration 19 re-run on corrected daily data (its 2015–2018 candles had come back dated 2025–2028) with splits and bonuses evened out.';
