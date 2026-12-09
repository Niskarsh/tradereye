import { toSlots } from '../setups/engine';
import { onTick, TICK } from '../study/mine';
import { roundTripCharges } from '../setups/costs';
import { FAST_STOP_FRAC, gridDay, LATE_END, liqBand, NEAR_TARGET_ADR, OPEN_SLIP_TICKS, stopSlip, WIDE_REF_PRICE, WIDE_STOP_ADR, wideVol, type GridInput } from './grid';
import { F_FIRST, F_LAST, simShort, type FillOpts } from './iter17';

/**
 * Algo Lab iteration 21 (research only): Nik's idea, on iteration 10 exactly as Algo Live trades it.
 *
 * Iteration 10's short sells at market (1+ ticks under the 10-min close, by liquidity). Charges eat the first few ticks of
 * every trade. Here the short is instead a limit order to sell that many ticks HIGHER, so iteration 10's own entry becomes
 * the true break-even after charges. The stop, the target and the quantity are iteration 10's, unchanged: only the entry
 * moves. The order waits a fixed time; it is cancelled if it has not filled by then, or if price reaches the target zone
 * first (the move happened without us).
 *
 * Offsets (ticks above iteration 10's entry):
 *   C   the charges of this trade, per share, in ticks (rounded up): the original entry becomes break-even after costs
 *   H   half of C (rounded up, at least 1)
 *   T2  2 ticks          T4  4 ticks   (fixed: what C is at bigger sizes, where brokerage stops growing at ₹20 an order)
 * Each with a wait of 10, 20 or 30 minutes.
 *
 * Fills are on the cautious side, as everywhere in Algo Lab: the limit fills only when price trades through it by the
 * stock's liquidity ticks (as the target); in the minute it fills the stop counts and the target does not; stop and target
 * in the same minute = stop. Results are R of iteration 10's own risk (qty × its stop distance), after charges, so every
 * number compares straight with iteration 10's. Nothing here changes lib/ml/grid.ts: the rows are gridDay()'s.
 */
export const I21_OFFSETS = ['C', 'H', 'T2', 'T4'] as const;
export const I21_WAITS = [10, 20, 30] as const;
export const I21_VARIANTS = I21_OFFSETS.flatMap((o) => I21_WAITS.map((w) => `${o}${w}`));
/** one record per F moment: where it is, the charges in ticks, iteration 10's result (as simulated here), then each variant
 *  (R after charges; NaN = the order never filled) */
export const I21_COLS = ['sym', 'date', 'slot', 'cTicks', 'ctrl', ...I21_VARIANTS];

type Slots = NonNullable<ReturnType<typeof toSlots>>;

/** ticks above the original entry for an offset kind */
export function offsetTicks(kind: (typeof I21_OFFSETS)[number], cTicks: number): number {
  if (kind === 'C') return cTicks;
  if (kind === 'H') return Math.max(1, Math.ceil(cTicks / 2));
  return kind === 'T2' ? 2 : 4;
}

/**
 * A limit short resting at `limit` from minute k (the minute after the 10-min close) for `wait` minutes, then iteration 10's
 * stop and target to the end (15:15). `qty` and `dist0` are iteration 10's (quantity, stop distance from its own entry).
 * Returns R of iteration 10's risk after charges, and the minute it filled; NaN / -1 when it never filled.
 */
export function simLimitShort(day: Slots, k: number, limit: number, stopPx: number, tgt: number, qty: number, dist0: number, f: FillOpts, wait: number) {
  const through = TICK * f.through, outSlip = TICK * f.outSlip;
  const none = { net: NaN, fillS: -1 };
  if (!(limit < stopPx) || !(dist0 > 0) || !(qty > 0)) return none;
  let fillS = -1;
  for (let s = k; s < Math.min(k + wait, LATE_END); s++) {
    if (day.h[s] >= limit + through) { fillS = s; break; }
    if (day.l[s] <= tgt - through) return none; // the target zone came first: cancelled
  }
  if (fillS < 0) return none;
  let exitPx = NaN;
  for (let s = fillS; s < LATE_END; s++) {
    if (day.h[s] >= stopPx) { exitPx = stopPx + stopSlip(day, s, stopPx, f.stopPct, f.fast); break; }
    if (s > fillS && day.l[s] <= tgt - through) { exitPx = tgt; break; }
  }
  if (!Number.isFinite(exitPx)) exitPx = day.c[LATE_END - 1] + outSlip;
  const net = ((limit - exitPx) - roundTripCharges(qty, limit, exitPx, -1) / qty) / dist0;
  return { net: Math.round(net * 1000) / 1000, fillS };
}

/** iteration 10's charges for one trade, per share, in ticks (rounded up): what the limit must gain to make its entry break-even */
export function costTicks(qty: number, entry: number): number {
  return Math.ceil(roundTripCharges(qty, entry, entry, -1) / qty / TICK - 1e-9);
}

/**
 * One stock-day for iteration 21: gridDay()'s rows unchanged, and for each of F's moments (09:35-10:55) one record
 * (I21_COLS without sym and date: [slot, cTicks, ctrl, ...variants]).
 */
export function iter21Day(inp: GridInput): { rows: number[][]; recs: number[][] } {
  const rows = gridDay(inp);
  if (!rows.length) return { rows, recs: [] };
  const risk = inp.riskInr ?? 300;
  const day = toSlots(inp.day);
  if (!day || day.n < LATE_END) return { rows, recs: [] };
  const daily = inp.daily, nd = daily.c.length;
  if (nd < 10) return { rows, recs: [] };
  const adr = daily.h.slice(-10).reduce((a, h, i) => a + h - daily.l[nd - 10 + i], 0) / 10;
  if (!(adr > 0)) return { rows, recs: [] };
  // fills exactly as gridDay's realShort (nbSx), which Algo Live is judged on
  const prevClose = daily.c[nd - 1], sharesVol = daily.v.slice(-10).reduce((a, v) => a + v, 0) / 10;
  const band = liqBand(inp.wide ? wideVol(sharesVol, prevClose) : sharesVol);
  const ticks = inp.wide ? Math.ceil(band.ticks * Math.max(1, prevClose / WIDE_REF_PRICE) - 1e-9) : band.ticks;
  const recs: number[][] = [];
  const ks = new Set(rows.map((r) => r[0]));
  for (let k = F_FIRST; k <= F_LAST; k++) {
    if (!ks.has(k)) continue;
    const price = day.c[k - 1];
    const slip = Math.max(k < 20 ? OPEN_SLIP_TICKS : 1, ticks);
    const f: FillOpts = { slip, through: ticks, stopPct: band.stopPct, fast: FAST_STOP_FRAC, outSlip: ticks };
    const stopPx = onTick(price + WIDE_STOP_ADR * adr, 1), tgt = onTick(price - NEAR_TARGET_ADR * adr, -1);
    const v0 = simShort(day, k, price, stopPx, tgt, risk, f);
    if (!v0) continue;
    const c = costTicks(v0.qty, v0.entry);
    const out = I21_OFFSETS.flatMap((o) => {
      const limit = Math.round((v0.entry + offsetTicks(o, c) * TICK) * 100) / 100;
      return I21_WAITS.map((w) => simLimitShort(day, k, limit, stopPx, tgt, v0.qty, v0.dist, f, w).net);
    });
    recs.push([k, c, v0.net, ...out]);
  }
  return { rows, recs };
}
