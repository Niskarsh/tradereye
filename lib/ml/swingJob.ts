import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DhanError, parseMtfLeverage, parseScripMaster, SCRIP_MASTER_DETAILED_URL, SCRIP_MASTER_URL, type Candles, type DhanClient } from '../dhan';
import { joinCandles } from '../candles/store';
import { cachedDaily } from '../candles/dailyCache';
import { getJson, mlIterKey, ML_LEDGER_KEY, putJson, type RunStatus, type Store } from '../setups/store';
import { NIFTY500 } from '../setups/job';
import { etfSymbols, inLiveWindow } from './wide';
import { fetchResultsDays } from './iter17Data';
import type { LedgerEntry } from './ledger';
import { I19_STATUS_KEY } from './iter19Meta';

/**
 * Algo Lab iteration 19, step 1: daily candles of every NSE equity (ETFs left out) and the Nifty 500 from 2015, NSE's
 * results calendar (when NSE answers), and Algo Live's month-by-month result (iteration 18's A340_S, from the ledger) for the
 * correlation check. Writes <dir>/daily.bin (Float32 rows: sym, day, o, h, l, c, v; days on the Nifty 500's calendar) and
 * <dir>/daily.json. Research only: nothing here is read by Algo Live, My Setups or the backtest.
 */
export const I19_FROM = '2015-01-01';
export const DAILY_COLS = ['sym', 'day', 'o', 'h', 'l', 'c', 'v'];

const DAY = 86400_000, IST = 19800_000;
const dateOf = (sec: number) => new Date(sec * 1000 + IST).toISOString().slice(0, 10);

export class LiveWindowError extends Error {
  constructor() { super('Stopped to keep Dhan\'s request limit free for Algo Live (08:40–11:15). Press Run again after 11:15.'); }
}

export interface I19Deps {
  store: Store;
  dhan: Pick<DhanClient, 'daily'>;
  fetchText: (url: string) => Promise<string>;
  fetchImpl?: typeof fetch;
  dir: string;
  now?: () => number;
  log?: (msg: string) => void;
  minGapMs?: number;
  concurrency?: number;
  onlySymbols?: string[];
  /** iteration 30: also read Dhan's MTF list into daily.json ("mtf": symbol -> leverage; null when it could not be read) */
  mtf?: boolean;
  /** the status line once the candles are written (default: iteration 19's) */
  donePhase?: string;
  override?: boolean;
  /** NSE's results calendar (skipped in tests) */
  results?: boolean;
  /** where progress goes (iteration 20 re-runs this step on its own card) */
  statusKey?: string;
}

async function pool<T>(items: T[], n: number, fn: (x: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  }));
}

/** the date ranges asked of Dhan for one stock: about 4 years at a time */
export function chunks(from: string, to: string): [string, string][] {
  const out: [string, string][] = [];
  for (let y = Number(from.slice(0, 4)); ; y += 4) {
    const a = y === Number(from.slice(0, 4)) ? from : `${y}-01-01`;
    const endY = `${y + 3}-12-31`;
    out.push([a, endY < to ? endY : to]);
    if (endY >= to) break;
  }
  return out;
}

/** the candles of one piece that fall inside it (IST dates, a day of slack each side); `drop` counts the rest */
export function inPiece(c: Candles, from: string, to: string, drop: () => void = () => {}): Candles {
  const lo = Date.parse(`${from}T00:00:00Z`) - DAY, hi = Date.parse(`${to}T00:00:00Z`) + 2 * DAY;
  const out: Candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < c.t.length; i++) {
    const ms = Date.parse(`${dateOf(c.t[i])}T00:00:00Z`);
    if (ms < lo || ms > hi) { drop(); continue; }
    out.t.push(c.t[i]); out.o.push(c.o[i]); out.h.push(c.h[i]); out.l.push(c.l[i]); out.c.push(c.c[i]); out.v.push(c.v[i]);
  }
  return out;
}

/** Algo Live's month-by-month R (iteration 18's iteration-10 control, the latest run of it), for the correlation check */
export async function liveMonths(store: Store): Promise<{ month: string; sumR: number }[]> {
  const ledger = (await getJson<LedgerEntry[]>(store, ML_LEDGER_KEY).catch(() => undefined)) ?? [];
  const last = ledger.filter((e) => e.iteration === 18).sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!last) return [];
  const ml = await getJson<{ strategies?: { id: string; months?: { month: string; n: number; sumR: number }[] }[] }>(store, mlIterKey(18, last.runId)).catch(() => undefined);
  const s = ml?.strategies?.find((x) => x.id === 'A340_S');
  return (s?.months ?? []).filter((m) => m.n > 0).map((m) => ({ month: m.month, sumR: m.sumR }));
}

/** the daily step's progress line: where the candles came from (S3 alone, or topped up / fetched from Dhan; Nifty 500 included) */
export const dailyPhase = (fromS3: number, fromDhan: number) =>
  `Daily candles of every NSE stock since 2015: ${fromS3.toLocaleString('en-IN')} from S3, ${fromDhan.toLocaleString('en-IN')} topped up from Dhan`;

export async function runIter19Data(runId: string, startedAt: number, deps: I19Deps): Promise<{ stocks: number; days: number; rows: number }> {
  const now = deps.now ?? Date.now, log = deps.log ?? (() => {});
  const gap = deps.minGapMs ?? 250;
  let next = 0, lastStatus = 0;
  const dhanCall = async <T>(fn: () => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      const live = inLiveWindow(now());
      if (live && !deps.override) throw new LiveWindowError();
      const t = now(), at = Math.max(t, next);
      next = at + (live ? 1000 : gap);
      if (at > t) await new Promise((r) => setTimeout(r, at - t));
      try { return await fn(); }
      catch (e) {
        if (!(e instanceof DhanError && e.isRateLimited) || attempt >= 4) throw e;
        next = now() + 2000 * (attempt + 1);
      }
    }
  };
  const status = async (phase: string, done?: number, total?: number, force = false) => {
    if (!force && now() - lastStatus < 5000) return;
    lastStatus = now();
    await putJson(deps.store, deps.statusKey ?? I19_STATUS_KEY, { runId, state: 'running', phase, done, total, startedAt, updatedAt: now() } satisfies RunStatus);
  };

  await status('Reading the NSE equity list', undefined, undefined, true);
  const csv = await deps.fetchText(SCRIP_MASTER_URL);
  const etfs = etfSymbols(csv);
  const universe = [...parseScripMaster(csv).entries()].filter(([s, id]) => id && !etfs.has(s) && (!deps.onlySymbols || deps.onlySymbols.includes(s))).map(([symbol, securityId]) => ({ symbol, securityId }));
  const today = new Date(now() + IST).toISOString().slice(0, 10);
    // one stock's candles, piece by piece. A piece Dhan refuses (a stock listed later has no 2015-2018 candles) is skipped,
  // not the whole stock (iteration 19 lost 1,064 stocks that way); a candle outside the piece asked for is dropped (a wrong
  // date must never land in another year: iteration 19's 2015-2018 candles came back dated 2025-2028)
  let piecesSkipped = 0, outside = 0;
  // the S3 copy first (lib/candles/dailyCache.ts): only the days since the last run are asked of Dhan
  let fromCache = 0, fromDhan = 0;
  const daily = async (securityId: string, segment: string, instrument: string, strict = false) => {
    const r = await cachedDaily(deps.store, securityId, segment, I19_FROM, today, (a, b) => dailyFetch(securityId, segment, instrument, strict, chunks(a, b)));
    if (!r.fetched) fromCache++; else fromDhan++;
    return r.c;
  };
  const dailyFetch = async (securityId: string, segment: string, instrument: string, strict: boolean, pieces: [string, string][]) => {
    const parts: Candles[] = [];
    // a refused piece before the stock's first candle is the stock not being listed yet (nothing to miss): the copy is
    // still complete and is saved. A refused piece after candles started is a real hole: used, never saved.
    let partial = false, seen = false, refusedEarly = 0;
    for (const [a, b] of pieces) {
      let c: Candles;
      try { c = await dhanCall(() => deps.dhan.daily({ securityId, segment, instrument, from: a, to: new Date(Date.parse(`${b}T00:00:00Z`) + DAY).toISOString().slice(0, 10) })); }
      catch (e) {
        if (strict || e instanceof LiveWindowError || !(e instanceof DhanError) || e.isAuth || e.isNoDataPlan || e.isRateLimited) throw e;
        piecesSkipped++;
        if (seen) partial = true; else refusedEarly++;
        continue;
      }
      const inside = inPiece(c, a, b, () => outside++);
      if (inside.t.length) seen = true;
      parts.push(inside);
    }
    // every piece refused (or empty): nothing is known, so nothing is saved
    if (!seen && refusedEarly) partial = true;
    return { c: joinCandles(parts), partial };
  };
  const nifty = await daily(NIFTY500.securityId, NIFTY500.segment, NIFTY500.instrument, true);
  const dates = [...new Set(nifty.t.map(dateOf))].sort();
  if (dates.length < 500) throw new Error(`Dhan returned only ${dates.length} Nifty 500 daily candles.`);
  if (dates.at(-1)! > today) throw new Error(`Nifty 500 candles dated after today (${dates.at(-1)}): the dates are wrong, nothing was tested.`);
  if (dates[0] > `${I19_FROM.slice(0, 4)}-03-31`) log(`note: Nifty 500 candles start only on ${dates[0]} (asked from ${I19_FROM}): the untouched years will be short`);
  const dayIx = new Map(dates.map((d, i) => [d, i]));
  const niftyClose: (number | null)[] = dates.map(() => null);
  nifty.t.forEach((t, i) => { const k = dayIx.get(dateOf(t)); if (k !== undefined) niftyClose[k] = nifty.c[i]; });
  log(`Nifty 500: ${dates.length} sessions, ${dates[0]} to ${dates.at(-1)}`);

  mkdirSync(deps.dir, { recursive: true }); // the job's data folder does not exist on a fresh GitHub runner
  writeFileSync(join(deps.dir, 'daily.bin'), new Uint8Array(0));
  const symbols: string[] = [];
  let rows = 0, failed = 0;
  await pool(universe, deps.concurrency ?? 4, async (u, i) => {
    try {
      const c = await daily(u.securityId, 'NSE_EQ', 'EQUITY');
      const buf: number[] = [];
      let symIx = -1;
      for (let k = 0; k < c.t.length; k++) {
        const d = dayIx.get(dateOf(c.t[k]));
        if (d === undefined || !(c.c[k] > 0)) continue;
        if (symIx < 0) { symIx = symbols.length; symbols.push(u.symbol); }
        buf.push(symIx, d, c.o[k], c.h[k], c.l[k], c.c[k], c.v[k]);
      }
      if (buf.length) { appendFileSync(join(deps.dir, 'daily.bin'), new Uint8Array(new Float32Array(buf).buffer)); rows += buf.length / DAILY_COLS.length; }
    } catch (e) {
      if (e instanceof LiveWindowError || !(e instanceof DhanError) || e.isAuth || e.isNoDataPlan) throw e;
      failed++;
    }
    await status(dailyPhase(fromCache, fromDhan), i + 1, universe.length);
  });
  log(`daily candles: ${symbols.length} stocks, ${rows} stock-days (${failed} stocks failed)`);

  // results days: NSE's board-meeting calendar (often refuses cloud machines: then the results setup is left out)
  const notes: Record<string, unknown> = { stocksFailed: failed, piecesSkipped, candlesOutsidePiece: outside, fromCache };
  let results: Record<string, string[]> = {};
  if (deps.results !== false) {
    await status('Results days: NSE\'s board-meeting calendar', undefined, undefined, true);
    try {
      const r = await fetchResultsDays(I19_FROM, today, deps.fetchImpl ?? fetch, log);
      const keep = new Set(symbols);
      results = Object.fromEntries([...r.entries()].filter(([s]) => keep.has(s)).map(([s, d]) => [s, [...d].sort()]));
      notes.results = { ok: true, stocks: Object.keys(results).length, meetings: Object.values(results).reduce((a, d) => a + d.length, 0) };
    } catch (e) { notes.results = { ok: false, error: (e as Error).message }; }
  }
  // iteration 30: which of these stocks Dhan funds on MTF today, and at what leverage (symbol -> leverage)
  let mtf: Record<string, number> | null | undefined;
  if (deps.mtf) {
    try {
      const lev = parseMtfLeverage(await deps.fetchText(SCRIP_MASTER_DETAILED_URL));
      const idOf = new Map(universe.map((u) => [u.symbol, u.securityId]));
      const funded: Record<string, number> = Object.fromEntries(symbols.map((s) => [s, lev.get(idOf.get(s) ?? '') ?? 0] as const).filter(([, x]) => x > 1));
      if (!Object.keys(funded).length) throw new Error('Dhan\'s MTF list matched none of the stocks.');
      mtf = funded;
      notes.mtf = { ok: true, stocks: Object.keys(funded).length };
    } catch (e) { mtf = null; notes.mtf = { ok: false, error: (e as Error).message }; }
  }
  const live = await liveMonths(deps.store);
  notes.liveMonths = live.length;
  writeFileSync(join(deps.dir, 'daily.json'), JSON.stringify({ v: 1, cols: DAILY_COLS, symbols, dates, nifty: niftyClose, results, liveMonths: live, notes, ...(mtf !== undefined ? { mtf } : {}) }));
  await putJson(deps.store, deps.statusKey ?? I19_STATUS_KEY, { runId, state: 'running', phase: deps.donePhase ?? `Testing 48 swing versions on ${symbols.length} stocks (about 2–3 hours)`, startedAt, updatedAt: now() } satisfies RunStatus);
  return { stocks: symbols.length, days: dates.length, rows };
}
