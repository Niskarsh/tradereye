import { toSlots } from '../setups/engine';
import { TICK } from '../study/mine';
import { roundTripCharges } from '../setups/costs';
import { FAST_STOP_FRAC, gridDay, liqBand, OPEN_SLIP_TICKS, stopSlip, WIDE_REF_PRICE, wideVol, type GridInput } from './grid';

/**
 * Algo Lab iteration 23, intraday part: the move-first search. No setup is named. For every moment the wide dataset has
 * (every 10 minutes from 09:25 to 10:55, every ₹250-1000 stock) and both sides, the move that followed is measured and traded the way Nik would
 * trade it at ₹20,000 (₹1 lakh at Dhan's 5× intraday margin):
 *
 *   unit U        ¼ of the stock's usual daily range (10-day average high-low)
 *   entry         at market, the minute after the 10-min close (realistic fills by liquidity, as Algo Live)
 *   stop          A: 1U against   B: 2U against ("never 1U against first" dropped)
 *   adds          at +1U and +2U, the same size each (at most 2 adds); before the first add every stop moves to the entry
 *                 (break-even), after the second to the average entry
 *   trail         once +1U is reached, the stop follows 1U behind the best price; out by 15:09 (Dhan squares off at 15:10)
 *   size          each piece about ₹16,700 (₹50,000 for the full three; two trades at once fit ₹1 lakh)
 *
 * Every result is in hundreds of rupees after Dhan's intraday charges, so the walk-forward ranks money at Nik's size.
 * Beside the pyramid, on the same moment: one piece and no adds (nA), all three pieces at the entry (fA), and the pyramid
 * with the stop trailing under the last completed 10-min candle instead of 1U (cA): is adding better than not adding or
 * than going full size at once, and what ends a move. mvA / mvB: did a move of 2U or more happen before the 1U give-back
 * (A / B); mz: how far it ran, in U.
 * Nothing here changes lib/ml/grid.ts: the rows are gridDay()'s, these columns appended.
 */
export const I23_UNIT_ADR = 0.25;
export const I23_PIECE_INR = 16_700;
export const I23_EXIT = 354; // the minute index of 15:09 (09:15 = 0): out at its open, before Dhan's 15:10 square-off
export const I23_SIDE_COLS = ['pA', 'pB', 'nA', 'fA', 'cA', 'mvA', 'mvB', 'mz'] as const;
export const I23_COLS = [...I23_SIDE_COLS.map((c) => `${c}_L`), ...I23_SIDE_COLS.map((c) => `${c}_S`)];

type Slots = NonNullable<ReturnType<typeof toSlots>>;
export interface Fill { slip: number; through: number; stopPct: number; fast: number; outSlip: number }
export interface MoveOpts {
  stopU: number;          // initial stop, in U
  adds: number;           // 0, 1 or 2
  pieces0: number;        // pieces bought at the entry (1, or 3 for "full size at once")
  trail: 'unit' | 'candle';
  /** (iteration 25) each add's size as a share of the first piece (default 1 each); the trail's distance in U (default 1) */
  addSizes?: number[];
  trailU?: number;
}

/**
 * One trade from minute k (entry at the price the 10-min close gave, `price`), side +1 long / -1 short. Returns rupees after
 * charges and how far the best price ran from the entry, in U. Cautious: in a minute the stop counts before an add, an add
 * fills a tick past its level (plus the entry slippage), a stop slips by the stock's liquidity and fast candles.
 */
export function simMove(day: Slots, k: number, side: 1 | -1, price: number, u: number, qty: number, f: Fill, o: MoveOpts): { inr: number; mfeU: number } {
  const entry = price + side * TICK * f.slip;
  let stop = entry - side * o.stopU * u;
  const fills: number[] = Array(o.pieces0).fill(entry);
  const qtys: number[] = Array(o.pieces0).fill(qty);
  const trailU = o.trailU ?? 1;
  let best = entry, added = 0, exitPx = NaN, s = k;
  for (; s < I23_EXIT; s++) {
    const hi = day.h[s], lo = day.l[s];
    // the stop first (cautious)
    if (side === 1 ? lo <= stop : hi >= stop) { exitPx = stop - side * stopSlip(day, s, stop, f.stopPct, f.fast); break; }
    // adds: a stop order at +1U / +2U from the entry
    while (added < o.adds) {
      const lvl = entry + side * (added + 1) * u;
      if (side === 1 ? hi >= lvl : lo <= lvl) {
        const qa = Math.floor(qty * (o.addSizes?.[added] ?? 1));
        if (qa >= 1) { fills.push(lvl + side * TICK * f.slip); qtys.push(qa); }
        added++;
        const avg = fills.reduce((a, x, i) => a + x * qtys[i], 0) / qtys.reduce((a, x) => a + x, 0);
        stop = side === 1 ? Math.max(stop, added === 1 ? entry : avg) : Math.min(stop, added === 1 ? entry : avg);
      } else break;
    }
    best = side === 1 ? Math.max(best, hi) : Math.min(best, lo);
    if ((best - entry) * side >= u) {
      let trail: number;
      if (o.trail === 'unit') trail = best - side * trailU * u;
      else {
        // under the last completed 10-min candle (the one that ended at or before this minute's end)
        const b = s + 1 - ((s + 1) % 10) - 10;
        if (b < 0) continue;
        let x = side === 1 ? Infinity : -Infinity;
        for (let j = b; j < b + 10; j++) x = side === 1 ? Math.min(x, day.l[j]) : Math.max(x, day.h[j]);
        trail = x;
      }
      stop = side === 1 ? Math.max(stop, trail) : Math.min(stop, trail);
    }
  }
  if (!Number.isFinite(exitPx)) exitPx = day.o[Math.min(s, I23_EXIT)] - side * TICK * f.outSlip;
  let inr = 0;
  fills.forEach((px, i) => { inr += side * (exitPx - px) * qtys[i] - roundTripCharges(qtys[i], px, exitPx, side); });
  return { inr: Math.round(inr * 100) / 100, mfeU: Math.round(((best - entry) * side / u) * 100) / 100 };
}

/** the unit, the quantity and the fills for one stock-day, as the normal dataset sets them (null: not tradeable) */
export function dayParams(inp: GridInput, day: Slots): { u: number; qty: (px: number) => number; fill: (k: number) => Fill } | null {
  const daily = inp.daily, nd = daily.c.length;
  if (nd < 10) return null;
  const adr = daily.h.slice(-10).reduce((a, h, i) => a + h - daily.l[nd - 10 + i], 0) / 10;
  if (!(adr > 0)) return null;
  const prevClose = daily.c[nd - 1], sharesVol = daily.v.slice(-10).reduce((a, v) => a + v, 0) / 10;
  const band = liqBand(inp.wide ? wideVol(sharesVol, prevClose) : sharesVol);
  const ticks = inp.wide ? Math.ceil(band.ticks * Math.max(1, prevClose / WIDE_REF_PRICE) - 1e-9) : band.ticks;
  void day;
  return {
    u: I23_UNIT_ADR * adr,
    qty: (px) => Math.max(1, Math.floor(I23_PIECE_INR / px)),
    fill: (k) => ({ slip: Math.max(k < 20 ? OPEN_SLIP_TICKS : 1, ticks), through: ticks, stopPct: band.stopPct, fast: FAST_STOP_FRAC, outSlip: ticks }),
  };
}

/** one stock-day: gridDay()'s rows with the I23_COLS appended (NaN where a moment cannot be traded) */
export function iter23Day(inp: GridInput): number[][] {
  const rows = gridDay(inp);
  if (!rows.length) return rows;
  const day = toSlots(inp.day);
  const p = day && day.n >= I23_EXIT + 1 ? dayParams(inp, day) : null;
  return rows.map((r) => {
    const k = r[0];
    if (!p || !day || k < 1 || k >= I23_EXIT - 10) return [...r, ...I23_COLS.map(() => NaN)];
    const price = day.c[k - 1], qty = p.qty(price), f = p.fill(k), u = p.u;
    const side = (sd: 1 | -1) => {
      const pA = simMove(day, k, sd, price, u, qty, f, { stopU: 1, adds: 2, pieces0: 1, trail: 'unit' });
      const pB = simMove(day, k, sd, price, u, qty, f, { stopU: 2, adds: 2, pieces0: 1, trail: 'unit' });
      const nA = simMove(day, k, sd, price, u, qty, f, { stopU: 1, adds: 0, pieces0: 1, trail: 'unit' });
      const nB = simMove(day, k, sd, price, u, qty, f, { stopU: 2, adds: 0, pieces0: 1, trail: 'unit' });
      const fA = simMove(day, k, sd, price, u, qty, f, { stopU: 1, adds: 0, pieces0: 3, trail: 'unit' });
      const cA = simMove(day, k, sd, price, u, qty, f, { stopU: 1, adds: 2, pieces0: 1, trail: 'candle' });
      const h = (x: number) => Math.round(x) / 100; // hundreds of rupees
      return [h(pA.inr), h(pB.inr), h(nA.inr), h(fA.inr), h(cA.inr), nA.mfeU >= 2 ? 1 : 0, nB.mfeU >= 2 ? 1 : 0, nA.mfeU];
    };
    return [...r, ...side(1), ...side(-1)];
  });
}
