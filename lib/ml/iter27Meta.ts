/** Algo Lab iteration 27 (how far TP2 scales): what the Run button starts (safe to import in the browser) */
export const I27_STATUS_KEY = 'setups/ml/iter27-status.json';
/** the iteration the Run button starts (scripts/ml_iter27.py ITERATION must match: tests/iter27.test.ts checks) */
export const I27_ITERATION = 27;
export const I27_QUESTION = 'How far TP2 (W on the day\'s best 50, 2R target, out by 15:09) scales: iteration 26\'s very trades ridden again from S3 at ₹300, ₹1k, ₹3k, ₹10k, ₹30k and ₹50k risk, with the charges of each size, the market impact of each order (square root of its share of the stock\'s turnover) and the capital each day\'s positions need (5× margin); C at the same sizes. S3 only: no Dhan, no models, minutes. Rule fixed before the run.';
/** the risk sizes (₹ a trade) */
export const I27_RISKS = [300, 1000, 3000, 10000, 30000, 50000];
/** per size, in this order: C's result, TP2's result, C's position (₹), TP2's position (₹); all out by 15:09 */
export const I27_PER_RISK = ['c', 'tp2', 'cPos', 'tp2Pos'] as const;
/** iteration 26's C and TP2 trades, kept in S3 by this iteration's first run (GitHub keeps the run's own files 2 days) */
export const I26_TRADES_KEY = 'setups/ml/iter26-trades.json.gz';
