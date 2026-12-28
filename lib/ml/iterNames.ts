/**
 * A short name for every Algo Lab iteration, so the pickers say what each one tested instead of only its number
 * (safe to import in the browser). Written from each run's "What changed" in the all-iterations export.
 *
 * A new iteration gets its line here in the same change that adds it (tests/iterNames.test.ts checks every runnable
 * iteration has one). A run that tested something different from the rest of its iteration (e.g. a re-check) gets its
 * own line in RUN_NAMES, keyed by run id.
 *
 * Tags: Intraday = the 10-min short engine (Algo Live's line), Swing = multi-day delivery, Both = one run testing both.
 */
export const ITER_NAMES: Record<number, string> = {
  1: 'Intraday · first ML model on 10-min moves (baseline)',
  2: 'Intraday · wide bracket, long-short basket, 4 years of data',
  3: 'Intraday · stock memory facts, with vs without Nifty',
  4: 'Intraday · no Nifty facts, first-come picks, limit orders',
  5: 'Intraday · shorts only vs both sides vs morning only vs basket',
  6: 'Intraday · shorts only, also entering at 09:25',
  7: 'Intraday · target distance: ½ vs 1× daily range (F found)',
  8: 'Intraday · F locked, untouched 2022 test, break-even and adds',
  9: 'Intraday · confirming F and adding to winners on 2022',
  10: 'Intraday · F at 2 / 3 / 4 trades a day (Algo Live\'s strategy)',
  11: 'Intraday · realistic fills by liquidity floor',
  12: 'Intraday · wider price band ₹250–1000',
  13: 'Intraday · ₹10 lakh positions, market impact cost',
  14: 'Intraday · liquidity floors × 2 / 3 / 4 a day at ₹10 lakh',
  15: 'Intraday · floor block, size ladder, market gate',
  16: 'Intraday · sizing by the stock\'s turnover, never stand aside',
  17: 'Intraday · learning from losses, chart structures, results days',
  18: 'Intraday · dynamic exits with volume-price',
  19: 'Swing · swing longs in cash delivery (hit by a date bug)',
  20: 'Both · selectivity (~5 trades a week) + swing re-run on fixed data',
  21: 'Intraday · limit entry higher by the charges',
  22: 'Both · W: F on ₹250–1000, + swing at 1% risk',
  23: 'Both · adding to winners from zero (move-first search)',
  24: 'Intraday · pre-open best 30 / 50 / 100 list for W',
  25: 'Both · adding to winners refined (multi-day and intraday)',
  26: 'Intraday · TP2 found: 2R / 3R targets, list tweaks, rank sizing',
  27: 'Intraday · TP2 at bigger risk sizes',
  28: 'Intraday · TP2 at 3 and 4 trades a day',
  29: 'Intraday · TP2: which stocks get the free slots',
  30: 'Multi-day · the adding pass without a loan (its own branch, not merged)',
  31: 'Intraday · TP2: position size by confidence',
};

/** runs whose test differs from the rest of their iteration */
export const RUN_NAMES: Record<string, string> = {
  '2026-12-11-04-44-h65k': 'Intraday · TP2 re-check with the 15:09 exit',
};

/** the run's own name if it has one, else its iteration's; '' when neither is known */
export function iterName(iteration: number | null | undefined, runId?: string | null): string {
  if (runId && RUN_NAMES[runId]) return RUN_NAMES[runId];
  return iteration != null ? ITER_NAMES[iteration] ?? '' : '';
}

/** "Iteration 29 · Intraday · TP2: which stocks get the free slots" (just "Iteration 29" when it has no name yet) */
export function iterLabel(iteration: number | null | undefined, runId?: string | null): string {
  const n = iterName(iteration, runId);
  return `Iteration ${iteration ?? '?'}${n ? ` · ${n}` : ''}`;
}
