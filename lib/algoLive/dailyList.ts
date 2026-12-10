import type { Candles } from '../dhan';
import { predictVector, type LiveModel } from './model';

/**
 * Algo Live, the TP2 model's day list (iteration 26's pick, scripts/ml_live_w.py): before the first trade every stock on the
 * day list is scored from its daily facts by the list model, and only the best `list.top` (50) may be traded.
 *
 * The facts are scripts/ml_iter24.py daily_facts, worked out here exactly as Python did:
 *  - the stock's daily candles laid on the Nifty 500's sessions (a session the stock did not trade is missing, as in
 *    daily.bin), with today's session added (only its open is known);
 *  - splits and bonuses evened out (scripts/ml_swing.py adjust_actions): an overnight jump outside 0.6-1.6 scales every
 *    earlier price by it (volumes the other way);
 *  - the indicators (scripts/ml_swing.py indicators, scripts/ml_iter23.py daily_indicators) with pandas' rolling rules
 *    (a window needs `min` values that are there, missing ones are skipped);
 *  - the facts at yesterday's close (ml_iter23 daily_features), today's gap over yesterday's usual range, and whether
 *    today reacts to a results meeting (ml_swing results_flags).
 */

export interface DailyContext {
  /** the Nifty 500's sessions before today (oldest first) and its close on each */
  dates: string[]; nifty: (number | null)[];
  /** board-meeting (results) days by symbol, when NSE's calendar could be read (else null: no stock has results) */
  results: Record<string, string[]> | null;
}

const IST = 19800_000;
const dateOf = (sec: number) => new Date(sec * 1000 + IST).toISOString().slice(0, 10);
const ACTION_LO = 0.6, ACTION_HI = 1.6;

type Arr = Float64Array;
const nan = (n: number) => new Float64Array(n).fill(NaN);

/** pandas rolling(n, min_periods=min).<agg>() over a series with missing values; shift moves it later by `shift` rows */
function rolling(x: Arr, n: number, min: number, agg: 'mean' | 'sum' | 'max' | 'min', shift = 0): Arr {
  const out = nan(x.length);
  for (let i = 0; i < x.length; i++) {
    const j = i - shift;
    if (j < 0) continue;
    let cnt = 0, s = 0, m = agg === 'max' ? -Infinity : Infinity;
    for (let k = Math.max(0, j - n + 1); k <= j; k++) {
      const v = x[k];
      if (!Number.isFinite(v)) continue;
      cnt++;
      if (agg === 'mean' || agg === 'sum') s += v;
      else if (agg === 'max') m = Math.max(m, v);
      else m = Math.min(m, v);
    }
    if (cnt < min) continue;
    out[i] = agg === 'mean' ? s / cnt : agg === 'sum' ? s : m;
  }
  return out;
}
const shiftBy = (x: Arr, n: number): Arr => { const o = nan(x.length); for (let i = n; i < x.length; i++) o[i] = x[i - n]; return o; };

/** scripts/ml_swing.py results_flags for one stock: a meeting from the previous session up to this one (inclusive) */
function resultsFlags(dates: string[], days: string[]): Uint8Array {
  const out = new Uint8Array(dates.length);
  for (const d of days) {
    let t = 0;
    while (t < dates.length && dates[t] < d) t++; // numpy searchsorted (left): the first session on or after the meeting
    for (const tt of [t, t + 1]) if (tt > 0 && tt < dates.length && dates[tt - 1] <= d && d <= dates[tt]) out[tt] = 1;
  }
  return out;
}

/**
 * The daily facts of one stock for `date` (the list model's features, by name): `daily` its candles before today, `open`
 * today's opening price, `ctx` the Nifty 500's sessions before today. Missing facts are NaN.
 */
export function dailyFacts(daily: Candles, open: number, date: string, ctx: DailyContext, symbol: string): Record<string, number> {
  const dates = [...ctx.dates.filter((d) => d < date), date];
  const D = dates.length, T = D - 1, y = T - 1; // today, yesterday
  const ix = new Map(dates.map((d, i) => [d, i]));
  const o = nan(D), h = nan(D), l = nan(D), c = nan(D), v = nan(D);
  for (let i = 0; i < daily.t.length; i++) {
    const k = ix.get(dateOf(daily.t[i]));
    if (k === undefined || k === T) continue;
    o[k] = daily.o[i]; h[k] = daily.h[i]; l[k] = daily.l[i]; c[k] = daily.c[i]; v[k] = daily.v[i];
  }
  o[T] = open;
  // splits and bonuses: each overnight jump outside the bands scales everything before it (ratios from the raw prices)
  const idx: number[] = [];
  for (let i = 0; i < D; i++) if (Number.isFinite(c[i]) && Number.isFinite(o[i])) idx.push(i);
  if (Number.isFinite(o[T]) && !idx.includes(T)) idx.push(T); // today has only its open: its jump over yesterday's close counts
  const jumps: [number, number][] = [];
  for (let k = 1; k < idx.length; k++) {
    const r = o[idx[k]] / c[idx[k - 1]];
    if ((r < ACTION_LO || r > ACTION_HI) && Number.isFinite(r) && r > 0) jumps.push([idx[k], r]);
  }
  for (const [t, r] of jumps) for (let i = 0; i < t; i++) { o[i] *= r; h[i] *= r; l[i] *= r; c[i] *= r; v[i] /= r; }

  // the Nifty 500's closes, carried forward over a missing one (pandas ffill); today's is not known (nor used)
  const nix = new Map(ctx.dates.map((d, i) => [d, i]));
  const nif = new Float64Array(D);
  let last = NaN;
  for (let i = 0; i < D; i++) { const j = nix.get(dates[i]); const x = j === undefined ? null : ctx.nifty[j]; if (typeof x === 'number' && Number.isFinite(x)) last = x; nif[i] = last; }

  const range = new Float64Array(D).map((_, i) => h[i] - l[i]);
  const adr = rolling(range, 20, 20, 'mean');
  const sma20 = rolling(c, 20, 20, 'mean'), sma50 = rolling(c, 50, 50, 'mean'), sma200 = rolling(c, 200, 200, 'mean');
  const vol50 = rolling(v, 50, 50, 'mean', 1), vol5 = rolling(v, 5, 5, 'mean');
  const turn20 = rolling(new Float64Array(D).map((_, i) => c[i] * v[i]), 20, 20, 'mean');
  const hh20 = rolling(h, 20, 20, 'max', 1), hh55 = rolling(h, 55, 55, 'max', 1), hh250 = rolling(h, 250, 120, 'max');
  const ll20 = rolling(l, 20, 20, 'min', 1);
  const ret = (n: number, x: Arr) => (i: number) => (i - n >= 0 ? x[i] / x[i - n] - 1 : NaN);
  const nifSma50 = rolling(nif, 50, 50, 'mean');
  // up = c.diff() > 0 (a missing diff is False); volume on up days over volume on down days, 10 sessions each
  const up = new Uint8Array(D);
  for (let i = 1; i < D; i++) up[i] = c[i] - c[i - 1] > 0 ? 1 : 0;
  const vu = rolling(new Float64Array(D).map((_, i) => v[i] * up[i]), 10, 10, 'sum');
  const vd = rolling(new Float64Array(D).map((_, i) => v[i] * (1 - up[i])), 10, 10, 'sum');
  let run = 0;
  const updays = new Float64Array(D);
  for (let i = 1; i < D; i++) { run = up[i] ? run + 1 : 0; updays[i] = run; }
  const res = resultsFlags(dates, ctx.results?.[symbol] ?? []);
  let lastRes = -10_000, since = 60;
  for (let i = 0; i <= y; i++) { if (res[i]) lastRes = i; since = Math.min(i - lastRes, 60); }

  if (y < 1) return {};
  const t = y, u = adr[t], px = c[t], prev = c[t - 1];
  const div = (a: number, b: number) => a / b; // IEEE as numpy (x/0 = ±inf, 0/0 = NaN)
  const f: Record<string, number> = {
    adrPct: div(u, px), adrTrend: div(u, shiftBy(adr, 20)[t]),
    ret1U: div(px - prev, u), gapU: div(o[T] - c[t], u),
    ret5: ret(5, c)(t), ret20: ret(20, c)(t), ret60: ret(60, c)(t), ret126: ret(126, c)(t),
    rs20: ret(20, c)(t) - ret(20, nif)(t), rs126: ret(126, c)(t) - ret(126, nif)(t),
    vsSma20U: div(px - sma20[t], u), vsSma50U: div(px - sma50[t], u), vsSma200U: div(px - sma200[t], u),
    toHigh20U: div(hh20[t] - px, u), toHigh55U: div(hh55[t] - px, u), toHigh250U: div(hh250[t] - px, u),
    fromLow20U: div(px - ll20[t], u),
    volToday: div(v[t], vol50[t]), vol5vs50: div(vol5[t], vol50[t]),
    upDownVol10: vd[t] === 0 ? NaN : div(vu[t], vd[t]),
    dayRangeU: div(h[t] - l[t], u), closeInRange: div(px - l[t], Math.max(h[t] - l[t], 1e-9)),
    upDays: updays[t], results: res[t], daysSinceResults: since,
    nifAbove50: nif[t] > nifSma50[t] ? 1 : 0, nifRet20: ret(20, nif)(t),
    logTurnover: Math.log10(turn20[t]), logPrice: Math.log10(px),
    resultsToday: res[T],
  };
  return f;
}

/** the list model's score for one stock's facts (float32, as the training data) */
export function listScore(model: LiveModel, facts: Record<string, number>): number {
  const L = model.list!;
  const x = new Float32Array(L.features.length);
  // ±infinity stays (numpy keeps it in the float32 training data: x / 0); only a missing fact is NaN
  L.features.forEach((k, i) => { const v = facts[k]; x[i] = typeof v === 'number' && !Number.isNaN(v) ? v : NaN; });
  return predictVector({ models: L.models } as LiveModel, x);
}

export interface ListRank { symbol: string; score: number | null; rank: number | null; inList: boolean }

/**
 * Today's list: every stock's score (those without daily candles or today's open are left out of the ranking) ranked best
 * first (pandas rank(ascending=False, method='first'): ties in list order), the best `top` in.
 */
export function rankList(model: LiveModel, stocks: { symbol: string; daily: Candles; open: number }[], date: string, ctx: DailyContext): ListRank[] {
  const scored = stocks.map((s) => {
    const sc = Number.isFinite(s.open) && s.daily.t.length ? listScore(model, dailyFacts(s.daily, s.open, date, ctx, s.symbol)) : NaN;
    return { symbol: s.symbol, score: Number.isFinite(sc) ? sc : null };
  });
  const order = scored.map((x, i) => [x, i] as const).filter(([x]) => x.score !== null).sort((a, b) => b[0].score! - a[0].score! || a[1] - b[1]);
  const rank = new Map(order.map(([x], r) => [x.symbol, r + 1]));
  const top = model.list!.top;
  return scored.map((x) => ({ ...x, rank: rank.get(x.symbol) ?? null, inList: (rank.get(x.symbol) ?? Infinity) <= top }));
}
