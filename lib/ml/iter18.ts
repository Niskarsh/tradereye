import { tenMinuteBars } from '../live/enrich';
import { Atr, barOf, median, toSlots } from '../setups/engine';
import { onTick, TICK } from '../study/mine';
import { roundTripCharges } from '../setups/costs';
import { FAST_STOP_FRAC, gridDay, LATE_END, liqBand, NEAR_TARGET_ADR, OPEN_SLIP_TICKS, stopSlip, WIDE_REF_PRICE, WIDE_STOP_ADR, wideVol, type GridInput } from './grid';
import { F_FIRST, F_LAST, simShort, type FillOpts } from './iter17';

/**
 * Algo Lab iteration 18 (research only): dynamic exits on iteration 10's trades.
 *
 * Iteration 10 (F as Algo Live trades it) sets a stop and a target at entry and never looks again. Iteration 18 looks again
 * at the close of every 10-min candle of the trade (counted from its entry, on 1-minute data) and may act once:
 *   exit   close at market now
 *   be     move the stop to break-even after costs (only when price is already past that level)
 *   trail  move the stop above the last 10-min candle's high, and keep moving it down above each new candle's high
 * After the one action the trade runs on its new rules to its stop, its target or 15:15. Every action's result is computed
 * here from the 1-minute candles, with Algo Live's realistic fills and Dhan's charges, so the Python step can learn
 * "what would have happened if I had acted here" and judge any exit rule exactly.
 *
 * The facts at each look are the trade's state (how far for / against, time) and, the question of this iteration, the
 * relation between volume and price (effort vs result, climax bars, volume with vs against the trade, dry-up, buying vs
 * selling pressure, VWAP, today's heaviest-volume price). Nothing here changes lib/ml/grid.ts: the rows are gridDay()'s.
 */

/** the facts at each look; `vp` = needs volume (the volume-price facts), the rest is price and time only */
export const I18_FACTS = [
  ['mins', 'Minutes in the trade', false],
  ['tod', 'Minutes since 09:15', false],
  ['mae', 'Worst it went against the trade so far (R)', false],
  ['mfe', 'Best it went for the trade so far (R)', false],
  ['cl', 'Close vs entry now (R; + = good for the short)', false],
  ['prog', 'Share of the way to the target now (close)', false],
  ['rng', 'Last 10-min candle\'s range (ATR)', false],
  ['upWick', 'Last candle\'s upper wick (share of its range)', false],
  ['dnWick', 'Last candle\'s lower wick (share of its range)', false],
  ['hiAtr', 'Day\'s high vs price (ATR)', false],
  ['newHi', 'Last candle made a new day high (1 / 0)', false],
  ['rejHi', 'Last candle made a new day high and closed in its lower half (1 / 0)', false],
  ['rangeUsed', 'Day\'s range so far (× usual daily range)', false],
  ['nifEntry', 'Nifty 500 since entry (%)', false],
  ['nif10', 'Nifty 500 over the last candle (%)', false],
  ['beOk', 'Break-even after costs is possible now (1 / 0)', false],
  ['rvol', 'Last candle\'s volume ÷ this stock\'s normal at this time of day', true],
  ['resPerVol', 'Effort vs result: last candle\'s range (ATR) ÷ its relative volume', true],
  ['climax', 'Biggest 1-min volume in the last candle ÷ today\'s usual 1-min volume', true],
  ['volBias', 'Volume on down minutes vs up minutes since entry (+1 all down = with the short)', true],
  ['volBias10', 'The same over the last candle', true],
  ['dryUp', 'Last candle\'s volume ÷ the first candle of the trade\'s', true],
  ['press', 'Buying vs selling pressure since entry (close in each minute\'s range × volume; + = buyers)', true],
  ['press10', 'The same over the last candle', true],
  ['vwapAtr', 'Price vs VWAP (ATR; + = above)', true],
  ['vwapSlope', 'VWAP over the last candle (ATR)', true],
  ['pocAtr', 'Price vs today\'s heaviest-volume price (ATR; + = above)', true],
] as const;
export const I18_FACT_KEYS = I18_FACTS.map((f) => f[0]);
export const I18_VP_KEYS = I18_FACTS.filter((f) => f[2]).map((f) => f[0]);
/** one record per look: grid row, look number j (1 = the first candle after entry), the no-action result, the facts, and
 *  the result of each action taken at this look (R after charges; be = NaN when break-even is not possible) */
export const I18_STEP_COLS = ['row', 'j', 'net0', ...I18_FACT_KEYS, 'x', 'be', 'tr'];

type Slots = NonNullable<ReturnType<typeof toSlots>>;

/**
 * The rest of a short from minute s0 (the minute after a look) with the stop at `stop`, the target `tgt` (as simShort: stop
 * first in a shared minute, the target only when traded through, out at 15:15). With `trailFrom` (the trade's entry minute
 * k), at the end of each of the trade's 10-min candles the stop comes down to 1 tick above that candle's high, never up.
 */
export function simFrom(day: Slots, s0: number, entry: number, dist: number, qty: number, stop: number, tgt: number, f: FillOpts, trailFrom?: number) {
  const through = TICK * f.through, outSlip = TICK * f.outSlip;
  let exitS = -1, kind = 0, exitPx = NaN, st = stop;
  for (let s = s0; s < LATE_END; s++) {
    if (day.h[s] >= st) { exitS = s; kind = -1; exitPx = st + stopSlip(day, s, st, f.stopPct, f.fast); break; }
    if (day.l[s] <= tgt - through) { exitS = s; kind = 1; exitPx = tgt; break; }
    if (trailFrom !== undefined && s > trailFrom - 1 && (s - (trailFrom - 1)) % 10 === 0) {
      let hi = -Infinity;
      for (let m = s - 9; m <= s; m++) hi = Math.max(hi, day.h[m]);
      const ns = onTick(hi, 1) + TICK;
      if (ns < st) st = Math.round(ns * 100) / 100;
    }
  }
  if (exitS < 0) { exitS = LATE_END; exitPx = day.c[LATE_END - 1] + outSlip; }
  const r = (entry - exitPx) / dist;
  const net = r - roundTripCharges(qty, entry, exitPx, -1) / (qty * dist);
  return { exitS, kind, net: Math.round(net * 1000) / 1000 };
}

/** the price with the most volume so far (1-min typical prices in buckets of a quarter ATR) */
function heaviestPrice(day: Slots, to: number, w: number): number {
  const vol = new Map<number, number>();
  let best = NaN, bestV = -1;
  for (let m = 0; m <= to; m++) {
    const b = Math.floor((day.h[m] + day.l[m] + day.c[m]) / 3 / w);
    const v = (vol.get(b) ?? 0) + day.v[m];
    vol.set(b, v);
    if (v > bestV) { bestV = v; best = b; }
  }
  return (best + 0.5) * w;
}

/** close location in a minute's range (+1 at the high, -1 at the low, 0 for a flat minute) */
const clv = (day: Slots, m: number) => (day.h[m] > day.l[m] ? ((day.c[m] - day.l[m]) - (day.h[m] - day.c[m])) / (day.h[m] - day.l[m]) : 0);

/**
 * One stock-day for iteration 18: gridDay()'s rows unchanged, and for each of F's moments (09:35-10:55) one record per look
 * while F's trade from there is still open (I18_STEP_COLS without 'row': `stepRow[i]` is the row of `rows`).
 */
export function iter18Day(inp: GridInput): { rows: number[][]; steps: number[][]; stepRow: number[] } {
  const rows = gridDay(inp);
  if (!rows.length) return { rows, steps: [], stepRow: [] };
  const risk = inp.riskInr ?? 300;
  const day = toSlots(inp.day)!, nifty = toSlots(inp.nifty)!;
  if (day.n < LATE_END || nifty.n < LATE_END) return { rows, steps: [], stepRow: [] };
  const daily = inp.daily, nd = daily.c.length;
  const hist = inp.history.filter((s) => s.date < inp.date && s.bars.length).slice(-20);
  const atrC = new Atr();
  for (const b of tenMinuteBars(hist)) atrC.push(b);
  const adr = daily.h.slice(-10).reduce((a, h, i) => a + h - daily.l[nd - 10 + i], 0) / 10;
  // fills as gridDay's realShort (nbSx): on the wide universe (₹250-1000) liquidity is scaled to a ₹340 stock and tick slippage grows with price
  const prevClose = daily.c[nd - 1], sharesVol = daily.v.slice(-10).reduce((a, v) => a + v, 0) / 10;
  const band = liqBand(inp.wide ? wideVol(sharesVol, prevClose) : sharesVol);
  const ticks = inp.wide ? Math.ceil(band.ticks * Math.max(1, prevClose / WIDE_REF_PRICE) - 1e-9) : band.ticks;
  // this stock's volume by minute of the day over its last sessions: the "normal" for any 10 minutes
  const histCum = hist.map((s) => toSlots(s.bars)).filter((s): s is Slots => !!s && s.n >= LATE_END).map((s) => {
    const c = [0];
    for (let m = 0; m < s.n; m++) c.push(c[m] + s.v[m]);
    return c;
  });
  const normal10 = (a: number) => median(histCum.map((c) => c[a + 10] - c[a]));
  // VWAP by minute
  const vwap: number[] = [];
  let pv = 0, vv = 0;
  for (let m = 0; m < day.n; m++) { pv += ((day.h[m] + day.l[m] + day.c[m]) / 3) * day.v[m]; vv += day.v[m]; vwap.push(vv > 0 ? pv / vv : day.c[m]); }
  const byK = new Map<number, number>(rows.map((r, i) => [r[0], i]));
  const steps: number[][] = [], stepRow: number[] = [];
  for (let k = 1; k <= F_LAST; k++) {
    const s = k - 1;
    if ((s + 1) % 10 === 0) atrC.push(barOf(day, s - 9, s + 1));
    const i = byK.get(k);
    if (i === undefined || k < F_FIRST) continue;
    const atr = atrC.peek();
    if (!atr || !(atr > 0) || !(adr > 0)) continue;
    const price = day.c[k - 1];
    const slip = Math.max(k < 20 ? OPEN_SLIP_TICKS : 1, ticks);
    const f: FillOpts = { slip, through: ticks, stopPct: band.stopPct, fast: FAST_STOP_FRAC, outSlip: ticks };
    const stopPx = onTick(price + WIDE_STOP_ADR * adr, 1), tgt = onTick(price - NEAR_TARGET_ADR * adr, -1);
    const v0 = simShort(day, k, price, stopPx, tgt, risk, f);
    if (!v0) continue;
    const { entry, dist, qty } = v0;
    const beStop = onTick(entry - roundTripCharges(qty, entry, entry, -1) / qty, -1);
    const w = Math.max(TICK, atr / 4);
    let dayHi = -Infinity, dayLo = Infinity;
    for (let m = 0; m < k; m++) { dayHi = Math.max(dayHi, day.h[m]); dayLo = Math.min(dayLo, day.l[m]); }
    let hi = -Infinity, lo = Infinity, vUp = 0, vDn = 0, pr = 0, vAll = 0, firstVol = NaN;
    let m = k; // next minute to fold in
    for (let j = 1; ; j++) {
      const cj = k - 1 + 10 * j; // the minute whose close ends the trade's candle j
      if (cj >= LATE_END - 1 || v0.exitS <= cj) break; // closed by then (or nothing left to decide)
      const hiBefore = dayHi;
      let cUp = 0, cDn = 0, cPr = 0, cV = 0, maxV = 0;
      for (; m <= cj; m++) {
        hi = Math.max(hi, day.h[m]); lo = Math.min(lo, day.l[m]);
        dayHi = Math.max(dayHi, day.h[m]); dayLo = Math.min(dayLo, day.l[m]);
        const v = day.v[m];
        if (day.c[m] > day.o[m]) cUp += v; else if (day.c[m] < day.o[m]) cDn += v;
        cPr += clv(day, m) * v; cV += v; maxV = Math.max(maxV, v);
      }
      vUp += cUp; vDn += cDn; pr += cPr; vAll += cV;
      if (j === 1) firstVol = cV;
      const cb = barOf(day, cj - 9, cj + 1), c = day.c[cj];
      const norm = normal10(cj - 9);
      const rvol = norm > 0 ? cV / norm : NaN;
      const r1 = cb.h - cb.l;
      const dayMed = median(day.v.slice(0, cj + 1));
      const facts: Record<string, number> = {
        mins: 10 * j, tod: cj + 1,
        mae: (hi - entry) / dist, mfe: (entry - lo) / dist, cl: (entry - c) / dist,
        prog: entry > tgt ? (entry - c) / (entry - tgt) : NaN,
        rng: r1 / atr,
        upWick: r1 > 0 ? (cb.h - Math.max(cb.o, cb.c)) / r1 : 0, dnWick: r1 > 0 ? (Math.min(cb.o, cb.c) - cb.l) / r1 : 0,
        hiAtr: (dayHi - c) / atr, newHi: cb.h > hiBefore ? 1 : 0,
        rejHi: cb.h > hiBefore && c < (cb.h + cb.l) / 2 ? 1 : 0,
        rangeUsed: (dayHi - dayLo) / adr,
        nifEntry: (nifty.c[cj] / nifty.c[k - 1] - 1) * 100, nif10: (nifty.c[cj] / nifty.c[cj - 10] - 1) * 100,
        beOk: beStop > c ? 1 : 0,
        rvol, resPerVol: Number.isFinite(rvol) ? (r1 / atr) / Math.max(rvol, 0.2) : NaN,
        climax: dayMed > 0 ? maxV / dayMed : NaN,
        volBias: vUp + vDn > 0 ? (vDn - vUp) / (vDn + vUp) : 0, volBias10: cUp + cDn > 0 ? (cDn - cUp) / (cDn + cUp) : 0,
        dryUp: firstVol > 0 ? cV / firstVol : NaN,
        press: vAll > 0 ? pr / vAll : 0, press10: cV > 0 ? cPr / cV : 0,
        vwapAtr: (c - vwap[cj]) / atr, vwapSlope: (vwap[cj] - vwap[cj - 10]) / atr,
        pocAtr: (c - heaviestPrice(day, cj, w)) / atr,
      };
      // the three actions at this look
      const exitPx = c + TICK * f.outSlip;
      const x = (entry - exitPx) / dist - roundTripCharges(qty, entry, exitPx, -1) / (qty * dist);
      const be = beStop > c ? simFrom(day, cj + 1, entry, dist, qty, Math.min(stopPx, beStop), tgt, f).net : NaN;
      const trailStop = Math.min(stopPx, Math.round((onTick(cb.h, 1) + TICK) * 100) / 100);
      const tr = simFrom(day, cj + 1, entry, dist, qty, trailStop, tgt, f, k).net;
      const r3 = (x: number) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : NaN);
      steps.push([j, v0.net, ...I18_FACT_KEYS.map((key) => r3(facts[key])), r3(x), be, tr]);
      stepRow.push(i);
    }
  }
  return { rows, steps, stepRow };
}
