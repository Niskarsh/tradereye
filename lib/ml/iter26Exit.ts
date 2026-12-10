import { parseScripMaster, SCRIP_MASTER_URL, type Candles } from '../dhan';
import { toSessions } from '../live/enrich';
import { joinCandles } from '../candles/store';
import { dailyCacheKey, type DailyFile } from '../candles/dailyCache';
import { DEFAULT_PARAMS } from '../setups/engine';
import { monthsNeeded } from '../setups/universe';
import { getJson, monthKey, putJson, type RunStatus, type Store } from '../setups/store';
import { NIFTY500 } from '../setups/job';
import { gridDay, LATE_END, ML_COLS } from './grid';
import { I18_FROM } from './iter18Job';
import { I26_STATUS_KEY } from './iter26Meta';

/**
 * Iteration 26's 15:09 re-check (scripts/ml-iter26-exit.ts): the very trades C and TP2 took in iteration 26's run, ridden
 * again with the last exit at 15:09 (Dhan squares off at 15:10) instead of the backtest's 15:15. Reads only S3 (the 1-minute
 * months and the daily copies the run itself used): no Dhan token, no models. Its progress lines say "dataset done", so other Algo Lab runs may start alongside it.
 *
 * For each traded stock-day it rebuilds the dataset rows exactly as the run did and reads, at the trade's close:
 *   r1_1515, r2_1515  the 1R / 2R target short with the usual 15:15 exit (must equal what the run traded: the check)
 *   r1_1509, r2_1509  the same with the last exit at 15:09
 */
export const EXIT_BY = 354; // the 15:08 candle's close: out by 15:09
export const EXIT_SHORTS = [
  { key: 'r1_1515', target: 0.5, end: LATE_END }, { key: 'r2_1515', target: 1, end: LATE_END },
  { key: 'r1_1509', target: 0.5, end: EXIT_BY }, { key: 'r2_1509', target: 1, end: EXIT_BY },
] as const;

export interface ExitTrade { sym: string; day: string; time: string }
export type ExitNets = Record<string, Record<(typeof EXIT_SHORTS)[number]['key'], number | null>>;
export const exitKey = (t: ExitTrade) => `${t.sym}|${t.day}|${t.time}`;

const IST = 19800_000, DAY = 86400_000;
const dateOf = (sec: number) => new Date(sec * 1000 + IST).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** the close's session minute (09:35 -> 20), as the dataset's slot column */
export const slotOf = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m - (9 * 60 + 15); };

function slice(c: Candles, keep: (i: number) => boolean): Candles {
  const o: Candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < c.t.length; i++) if (keep(i)) { o.t.push(c.t[i]); o.o.push(c.o[i]); o.h.push(c.h[i]); o.l.push(c.l[i]); o.c.push(c.c[i]); o.v.push(c.v[i]); }
  return o;
}

export interface ReplayDeps { store: Store; fetchText: (url: string) => Promise<string>; log?: (m: string) => void; now?: () => number; from?: string }
type Short = { target: number; end: number; risk?: number; out?: 'net' | 'position' };

/**
 * Rebuilds, from S3 only, the ₹250-1000 dataset rows of each traded stock-day exactly as the Algo Lab run did, and returns
 * for each trade (by exitKey) the extra short columns asked for (lib/ml/grid.ts extraShorts) plus the row's avgVol and
 * priceRs. `phase` is the progress line (keep "dataset done" in it: no Dhan is used, so other runs may start alongside).
 */
export async function replayTrades(runId: string, startedAt: number, trades: ExitTrade[], shorts: Short[], statusKey: string, phase: string, deps: ReplayDeps):
  Promise<{ rows: Record<string, { v: (number | null)[]; avgVol: number | null; priceRs: number | null }>; missing: number; stockDays: number }> {
  const now = deps.now ?? Date.now, log = deps.log ?? (() => {});
  let last = 0;
  const status = async (ph: string, done?: number, total?: number, force = false) => {
    if (!force && now() - last < 5000) return;
    last = now();
    await putJson(deps.store, statusKey, { runId, state: 'running', phase: ph, done, total, startedAt, updatedAt: now() } satisfies RunStatus);
  };
  const ids = parseScripMaster(await deps.fetchText(SCRIP_MASTER_URL));
  const dailyFrom = addDays(deps.from ?? I18_FROM, -1150); // the window the run's dataset job read
  const months = new Map<string, Candles | null>();
  const month = async (symbol: string, m: string) => {
    const k = `${symbol}|${m}`;
    if (!months.has(k)) months.set(k, (await getJson<{ c: Candles }>(deps.store, monthKey(symbol, m)).catch(() => undefined))?.c ?? null);
    return months.get(k)!;
  };
  const byDay = new Map<string, ExitTrade[]>();
  for (const t of trades) byDay.set(`${t.sym}|${t.day}`, [...(byDay.get(`${t.sym}|${t.day}`) ?? []), t]);
  const out: Record<string, { v: (number | null)[]; avgVol: number | null; priceRs: number | null }> = {};
  const dailyOf = new Map<string, Candles | null>();
  const iVol = ML_COLS.indexOf('avgVol') - 2, iPx = ML_COLS.indexOf('priceRs') - 2; // rows have no sym / date columns
  const fin = (x: number) => (Number.isFinite(x) ? x : null);
  let missing = 0, done = 0;
  for (const [k, ts] of [...byDay].sort()) {
    const [sym, day] = k.split('|');
    const miss = () => { missing += ts.length; };
    try {
      const id = ids.get(sym);
      if (!dailyOf.has(sym)) dailyOf.set(sym, id ? (await getJson<DailyFile>(deps.store, dailyCacheKey(id)).catch(() => undefined))?.c ?? null : null);
      const d0 = dailyOf.get(sym);
      const ms = monthsNeeded([day]);
      const parts = await Promise.all(ms.map((m) => month(sym, m)));
      const nparts = await Promise.all(ms.map((m) => month(NIFTY500.symbol, m)));
      if (!d0 || parts.some((p) => !p) || nparts.some((p) => !p)) { miss(); continue; }
      const sess = toSessions(joinCandles(parts as Candles[]));
      const i = sess.findIndex((x) => x.date === day), n = toSessions(joinCandles(nparts as Candles[])).find((x) => x.date === day);
      if (i < 0 || !n) { miss(); continue; }
      const daily = slice(d0, (j) => { const x = dateOf(d0.t[j]); return x >= dailyFrom && x < day; });
      const rows = gridDay({ date: day, history: sess.slice(Math.max(0, i - 20), i), day: sess[i].bars, nifty: n.bars, daily, riskInr: DEFAULT_PARAMS.riskInr,
        pocRows: DEFAULT_PARAMS.pocRows, wide: true, extraShorts: shorts });
      for (const t of ts) {
        const r = rows.find((x) => x[0] === slotOf(t.time));
        if (!r) { missing++; continue; }
        out[exitKey(t)] = { v: r.slice(r.length - shorts.length).map(fin), avgVol: fin(r[iVol]), priceRs: fin(r[iPx]) };
      }
    } catch (e) { log(`${k}: ${(e as Error).message}`); miss(); }
    done++;
    await status(`${phase} (${missing} not found)`, done, byDay.size);
  }
  log(`re-ridden ${Object.keys(out).length} trades on ${byDay.size} stock-days (${missing} not found)`);
  return { rows: out, missing, stockDays: byDay.size };
}

export async function runIter26Exit(runId: string, startedAt: number, trades: ExitTrade[], deps: ReplayDeps): Promise<{ nets: ExitNets; missing: number; stockDays: number }> {
  const r = await replayTrades(runId, startedAt, trades, EXIT_SHORTS.map(({ target, end }) => ({ target, end })), I26_STATUS_KEY,
    '15:09 re-check (S3 only, dataset done): riding iteration 26\'s trades again', deps);
  const nets: ExitNets = {};
  for (const [k, x] of Object.entries(r.rows)) nets[k] = Object.fromEntries(EXIT_SHORTS.map((e, j) => [e.key, x.v[j]])) as ExitNets[string];
  await putJson(deps.store, I26_STATUS_KEY, { runId, state: 'running', phase: '15:09 re-check (S3 only, dataset done): comparing TP2 with C', startedAt, updatedAt: (deps.now ?? Date.now)() } satisfies RunStatus);
  return { nets, missing: r.missing, stockDays: r.stockDays };
}
