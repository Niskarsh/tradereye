/**
 * Algo Live's TP2 model learns from its own dataset, built by the backtest run (My Setups → Re-run), not by Algo Lab:
 * .github/workflows/setups-backtest.yml's TP2 jobs (the daily candles, then the ₹250-1000 dataset with the 2R column, as Algo
 * Lab iteration 26 built them). They share the backtest's Dhan token through a copy left under `${runId}${TP2_RUN_SUFFIX}`
 * (the route that starts the backtest leaves it) and keep their own progress here. Safe to import in the browser.
 */
export const TP2_DATA_STATUS_KEY = 'setups/live/tp2-data-status.json';
export const TP2_RUN_SUFFIX = '-tp2';
