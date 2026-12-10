import { toSlots } from '../setups/engine';
import { gridDay, type GridInput } from './grid';
import { dayParams, I23_EXIT, simMove } from './iter23';

/**
 * Algo Lab iteration 25, intraday part: the last try at pyramiding at ₹20,000 (iteration 23's lost to charges). The trade is
 * iteration 23's (lib/ml/iter23.ts simMove: first stop 1 unit, adds at +1 / +2 units, stops to break-even before the first,
 * 1-unit trail, out by 15:09, pieces of about ₹16,700) with a unit of ½ the usual daily range instead of ¼, so a unit is
 * worth twice as much against the same charges. Columns, each side, in hundreds of rupees after charges:
 *   hP  2 equal adds           hD  adds of ½ and ¼ the first piece (Trader Tom's decreasing increments)
 *   hN  one piece, no adds     hF  all three pieces at the entry     hT  hP with a 1.5-unit trail
 * Nothing here changes lib/ml/grid.ts: the rows are gridDay()'s, these columns appended.
 */
export const I25_UNIT_ADR = 0.5;
export const I25_SIDE_COLS = ['hP', 'hD', 'hN', 'hF', 'hT'] as const;
export const I25_COLS = [...I25_SIDE_COLS.map((c) => `${c}_L`), ...I25_SIDE_COLS.map((c) => `${c}_S`)];

export function iter25Day(inp: GridInput): number[][] {
  const rows = gridDay(inp);
  if (!rows.length) return rows;
  const day = toSlots(inp.day);
  const p = day && day.n >= I23_EXIT + 1 ? dayParams(inp, day) : null;
  return rows.map((r) => {
    const k = r[0];
    if (!p || !day || k < 1 || k >= I23_EXIT - 10) return [...r, ...I25_COLS.map(() => NaN)];
    const price = day.c[k - 1], qty = p.qty(price), f = p.fill(k), u = (p.u / 0.25) * I25_UNIT_ADR;
    const h = (x: number) => Math.round(x) / 100;
    const side = (sd: 1 | -1) => [
      simMove(day, k, sd, price, u, qty, f, { stopU: 1, adds: 2, pieces0: 1, trail: 'unit' }).inr,
      simMove(day, k, sd, price, u, qty, f, { stopU: 1, adds: 2, pieces0: 1, trail: 'unit', addSizes: [0.5, 0.25] }).inr,
      simMove(day, k, sd, price, u, qty, f, { stopU: 1, adds: 0, pieces0: 1, trail: 'unit' }).inr,
      simMove(day, k, sd, price, u, qty, f, { stopU: 1, adds: 0, pieces0: 3, trail: 'unit' }).inr,
      simMove(day, k, sd, price, u, qty, f, { stopU: 1, adds: 2, pieces0: 1, trail: 'unit', trailU: 1.5 }).inr,
    ].map(h);
    return [...r, ...side(1), ...side(-1)];
  });
}
