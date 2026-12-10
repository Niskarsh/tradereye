import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DhanError, parseScripMaster, SCRIP_MASTER_URL, type Candles, type DhanClient } from '../dhan';
import { toSessions, type Session } from '../live/enrich';
import { joinCandles } from '../candles/store';
import { cachedDaily } from '../candles/dailyCache';
import { DEFAULT_PARAMS } from '../setups/engine';
import { monthsNeeded, screenerDays, SCREENER } from '../setups/universe';
import { getJson, monthKey, putJson, type RunStatus, type Store } from '../setups/store';
import { NIFTY500 } from '../setups/job';
import { GridWriter } from './writer';
import { gridDay } from './grid';
import { etfSymbols, inLiveWindow, istDate, istMinute, wideDays } from './wide';
import { I18_STEP_COLS, iter18Day } from './iter18';
import { I18_STATUS_KEY } from './iter18Meta';
import { I21_COLS, iter21Day } from './iter21Sim';
import { I23_COLS, iter23Day } from './iter23';
import { I25_COLS, iter25Day } from './iter25';
import { I26_TARGETS, I26_TARGET_COLS } from './iter26Meta';

/**
 * Algo Lab iteration 18, step 1: the dataset, for one price band. 'narrow': the universe, the period and every row are those of
 * the normal backtest's Algo Lab dataset (₹250-340, 10-day average volume 5 lakh+ shares, every 10-min close from 09:25, Jan
 * 2022 on), so the entries are iteration 10's. 'wide': iteration 12's ₹250-1000 universe (lib/ml/wide.ts, ETFs left out, the
 * morning closes F can trade, liquidity and slippage scaled to the price), so the entries are F as live on that band. For
 * every moment F can trade, one record per 10-min look while its trade is open goes to steps.bin (lib/ml/iter18.ts). Its own run: no setups, no run index entry, so My Setups and the monthly Algo Live model never see it.
 * Candles come from the same S3 cache as the backtest (and iteration 17), so a cache already filled costs no Dhan requests.
 */
export const I18_FROM = '2022-01-01';
export { I18_STATUS_KEY, I18_ITERATION, I18_QUESTION } from './iter18Meta';

const DAY = 86400_000, IST = 19800_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const dateOf = (sec: number) => new Date(sec * 1000 + IST).toISOString().slice(0, 10);
const lastDayOfMonth = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };

export class LiveWindowError extends Error {
  constructor() { super('Stopped to keep Dhan\'s request limit free for Algo Live (08:40–11:15). Candles fetched so far are saved: press Run again after 11:15.'); }
}

export interface I18Deps {
  store: Store;
  dhan: Pick<DhanClient, 'intraday' | 'daily'> & Partial<Pick<DhanClient, 'profile'>>;
  fetchText: (url: string) => Promise<string>;
  gridDir: string;
  now?: () => number;
  log?: (msg: string) => void;
  minGapMs?: number;
  concurrency?: number;
  onlySymbols?: string[];
  from?: string;
  override?: boolean;
  /** the ₹250-1000 band (iteration 12's universe) instead of ₹250-340 */
  wide?: boolean;
  /** where progress goes (iteration 19 builds the same datasets for its intraday part): default iteration 18's */
  statusKey?: string;
  /** (iteration 21) write entry.bin (lib/ml/iter21Sim.ts: F's moments with the entry moved up) instead of steps.bin */
  entries?: boolean;
  /** (iteration 22) the dataset only: no steps.bin, no entry.bin */
  plain?: boolean;
  /** (iteration 23) the dataset with the move-first columns appended (lib/ml/iter23.ts), no steps.bin */
  moves?: boolean;
  /** (iteration 25) the same with iteration 25's columns (lib/ml/iter25.ts: a ½-range unit) */
  moves25?: boolean;
  /** (iteration 26) like plain, plus F's realistic short with a 2R and a 3R target (lib/ml/grid.ts extraTargets) */
  targets26?: boolean;
}

async function pool<T>(items: T[], n: number, fn: (x: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  }));
}

/** the look records by grid row (Float32: row numbers stay exact below 16.7 million rows) */
export class StepWriter {
  private buf: number[] = [];
  rows = 0;
  constructor(private dir: string) { writeFileSync(join(dir, 'steps.bin'), new Uint8Array(0)); }
  add(row: number, rec: number[]) {
    this.buf.push(row, ...rec); this.rows++;
    if (this.buf.length > 400_000) this.flush();
  }
  private flush() {
    if (!this.buf.length) return;
    appendFileSync(join(this.dir, 'steps.bin'), new Uint8Array(new Float32Array(this.buf).buffer));
    this.buf = [];
  }
  close() {
    this.flush();
    writeFileSync(join(this.dir, 'steps.json'), JSON.stringify({ v: 1, cols: I18_STEP_COLS, width: I18_STEP_COLS.length, rows: this.rows }));
  }
}

/** (iteration 21) one record per F moment (Float32 [sym, date, ...]; its own symbol and date lists in entry.json) */
export class EntryWriter {
  private buf: number[] = [];
  rows = 0;
  private symbols = new Map<string, number>();
  private dates = new Map<string, number>();
  constructor(private dir: string) { writeFileSync(join(dir, 'entry.bin'), new Uint8Array(0)); }
  add(symbol: string, date: string, recs: number[][]) {
    if (!recs.length) return;
    if (!this.symbols.has(symbol)) this.symbols.set(symbol, this.symbols.size);
    if (!this.dates.has(date)) this.dates.set(date, this.dates.size);
    const s = this.symbols.get(symbol)!, d = this.dates.get(date)!;
    for (const r of recs) { this.buf.push(s, d, ...r); this.rows++; }
    if (this.buf.length > 400_000) this.flush();
  }
  private flush() {
    if (!this.buf.length) return;
    appendFileSync(join(this.dir, 'entry.bin'), new Uint8Array(new Float32Array(this.buf).buffer));
    this.buf = [];
  }
  close() {
    this.flush();
    writeFileSync(join(this.dir, 'entry.json'), JSON.stringify({ v: 1, cols: I21_COLS, width: I21_COLS.length, rows: this.rows, symbols: [...this.symbols.keys()], dates: [...this.dates.keys()] }));
  }
}

export async function runIter18Grid(runId: string, startedAt: number, deps: I18Deps): Promise<{ rows: number; stocks: number; stockDays: number; looks: number }> {
  const now = deps.now ?? Date.now, log = deps.log ?? (() => {});
  const gap = deps.minGapMs ?? 250;
  const LIVE_GAP = 1000;
  let next = 0, lastStatus = 0;
  const closed = new Set<string>(), open = new Set<string>();
  let checkAfter = 0;
  const marketOn = async (ms: number): Promise<boolean> => {
    if (!inLiveWindow(ms)) return false;
    const date = istDate(ms);
    if (closed.has(date)) return false;
    if (open.has(date) || !deps.override || istMinute(ms) < 9 * 60 + 20 || ms < checkAfter) return true;
    checkAfter = ms + 5 * 60_000;
    try {
      const c = await deps.dhan.intraday({ securityId: NIFTY500.securityId, segment: NIFTY500.segment, instrument: NIFTY500.instrument, from: date, to: addDays(date, 1), interval: 1 });
      if (c.t.some((t) => dateOf(t) === date)) { open.add(date); return true; }
      closed.add(date);
      return false;
    } catch (e) { if (e instanceof DhanError && e.isAuth) throw e; }
    return true;
  };
  const dhanCall = async <T>(fn: () => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      const live = await marketOn(now());
      if (live && !deps.override) throw new LiveWindowError();
      const t = now(), at = Math.max(t, next);
      next = at + (live ? LIVE_GAP : gap);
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
    // the other band's job failed: keep its message on the page (this band carries on, its results are still filed)
    const cur = await getJson<RunStatus>(deps.store, deps.statusKey ?? I18_STATUS_KEY).catch(() => undefined);
    if (cur?.runId === runId && cur.state === 'failed') return;
    await putJson(deps.store, deps.statusKey ?? I18_STATUS_KEY, { runId, state: 'running', phase, done, total, startedAt, updatedAt: now() } satisfies RunStatus);
  };
  const perStock = (e: unknown) => {
    if (e instanceof LiveWindowError || !(e instanceof DhanError)) throw e;
    if (e.isAuth || e.isNoDataPlan) throw e;
  };

  await status('Reading the NSE equity list', undefined, undefined, true);
  const csv = await deps.fetchText(SCRIP_MASTER_URL);
  const master = parseScripMaster(csv), etfs = deps.wide ? etfSymbols(csv) : new Set<string>();
  const universe = [...master.entries()].filter(([s, id]) => id && !etfs.has(s) && (!deps.onlySymbols || deps.onlySymbols.includes(s))).map(([symbol, securityId]) => ({ symbol, securityId }));
  const band = deps.wide ? '₹250–1000' : '₹250–340';

  const today = new Date(now() + IST).toISOString().slice(0, 10);
  const fromAll = deps.from ?? I18_FROM;
  // daily candles through the S3 copy (lib/candles/dailyCache.ts): the same window as before (up to yesterday), and only the
  // days since the last run are asked of Dhan
  const yesterday = addDays(today, -1);
  const dailyOf = async (ins: { securityId: string; segment: string; instrument: string }, from: string) =>
    (await cachedDaily(deps.store, ins.securityId, ins.segment, from, yesterday,
      async (a, b) => ({ c: await dhanCall(() => deps.dhan.daily({ securityId: ins.securityId, segment: ins.segment, instrument: ins.instrument, from: a, to: addDays(b, 1) })), partial: false }))).c;
  const niftyDaily = await dailyOf(NIFTY500, addDays(fromAll, -70));
  const sessions = [...new Set(niftyDaily.t.map(dateOf))].sort();
  const to = sessions.at(-1);
  if (!to) throw new Error('Dhan returned no Nifty 500 daily candles.');

  const plan: { symbol: string; securityId: string; days: { date: string; narrow: boolean }[]; daily: Candles }[] = [];
  await pool(universe, deps.concurrency ?? 4, async (u, i) => {
    try {
      const daily = await dailyOf({ securityId: u.securityId, segment: 'NSE_EQ', instrument: 'EQUITY' }, addDays(fromAll, -1150));
      const days = deps.wide ? wideDays(daily, fromAll, to) : screenerDays(daily, SCREENER, fromAll, to).map((date) => ({ date, narrow: true }));
      if (days.length) plan.push({ ...u, days, daily });
    } catch (e) { perStock(e); }
    await status(`${band}: daily candles, which stocks are in the universe`, i + 1, universe.length);
  });
  plan.sort((a, b) => a.symbol.localeCompare(b.symbol));
  log(`${band}: ${plan.length} stocks, ${plan.reduce((a, p) => a + p.days.length, 0)} stock-days`);

  // where the 1-minute months came from, for the progress line (a finished month is kept in S3; the current one is asked again)
  let monthsS3 = 0, monthsDhan = 0;
  const loadMonth = async (ins: { symbol: string; securityId: string; segment: string; instrument: string }, month: string): Promise<Candles> => {
    const key = monthKey(ins.symbol, month);
    const saved = await getJson<{ v: 1; complete: boolean; c: Candles }>(deps.store, key).catch(() => undefined);
    if (saved?.complete) { monthsS3++; return saved.c; }
    monthsDhan++;
    const last = lastDayOfMonth(month);
    const c = await dhanCall(() => deps.dhan.intraday({ securityId: ins.securityId, segment: ins.segment, instrument: ins.instrument, from: `${month}-01`, to: last < today ? last : today, interval: 1 }));
    await putJson(deps.store, key, { v: 1, symbol: ins.symbol, securityId: ins.securityId, month, complete: last < today, savedAt: now(), c }).catch(() => {});
    return c;
  };
  const months = monthsNeeded(sessions.filter((d) => d >= fromAll && d <= to));
  const niftyByDate = new Map<string, Session>();
  for (const m of months) {
    for (const s of toSessions(await loadMonth(NIFTY500, m))) niftyByDate.set(s.date, s);
    await status(`${band}: Nifty 500 1-minute history`);
  }

  const moveCols = deps.moves25 ? I25_COLS : deps.moves ? I23_COLS : null;
  const rowCols = moveCols ?? (deps.targets26 ? I26_TARGET_COLS : null);
  const grid = new GridWriter(deps.gridDir, rowCols ? [...rowCols, ...(deps.wide ? ['inNarrow'] : [])] : deps.wide ? ['inNarrow'] : []);
  const steps = deps.entries || deps.plain || deps.moves || deps.moves25 || deps.targets26 ? undefined : new StepWriter(deps.gridDir);
  const entries = deps.entries ? new EntryWriter(deps.gridDir) : undefined;
  let done = 0, stockDays = 0, skipped = 0;
  await pool(plan, deps.concurrency ?? 4, async (p) => {
    const parts: Candles[] = [];
    for (const m of monthsNeeded(p.days.map((d) => d.date))) {
      try { parts.push(await loadMonth({ symbol: p.symbol, securityId: p.securityId, segment: 'NSE_EQ', instrument: 'EQUITY' }, m)); }
      catch (e) { perStock(e); skipped++; }
    }
    const sess = toSessions(joinCandles(parts));
    const byDate = new Map(sess.map((s, i) => [s.date, i]));
    const dailyDates = p.daily.t.map(dateOf);
    for (const { date, narrow } of p.days) {
      const i = byDate.get(date), n = niftyByDate.get(date);
      if (i === undefined || !n) { skipped++; continue; }
      const cut = dailyDates.findIndex((x) => x >= date), end = cut < 0 ? dailyDates.length : cut;
      const daily: Candles = { t: p.daily.t.slice(0, end), o: p.daily.o.slice(0, end), h: p.daily.h.slice(0, end), l: p.daily.l.slice(0, end), c: p.daily.c.slice(0, end), v: p.daily.v.slice(0, end) };
      const inp = { date, history: sess.slice(Math.max(0, i - 20), i), day: sess[i].bars, nifty: n.bars, daily, riskInr: DEFAULT_PARAMS.riskInr, pocRows: DEFAULT_PARAMS.pocRows, wide: deps.wide };
      if (deps.moves || deps.moves25) {
        // the move-first columns ride in each row (the writer's per-day extras would land on top of them)
        const rows = deps.moves25 ? iter25Day(inp) : iter23Day(inp);
        if (!rows.length) continue;
        grid.add(p.symbol, date, deps.wide ? rows.map((r) => [...r, narrow ? 1 : 0]) : rows);
        stockDays++;
        continue;
      }
      if (deps.targets26) {
        // the 2R / 3R columns ride in each row (the writer's per-day extras would land on top of them)
        const rows = gridDay({ ...inp, extraTargets: I26_TARGETS });
        if (!rows.length) continue;
        grid.add(p.symbol, date, deps.wide ? rows.map((r) => [...r, narrow ? 1 : 0]) : rows);
        stockDays++;
        continue;
      }
      if (deps.plain) {
        const rows = gridDay(inp);
        if (!rows.length) continue;
        grid.add(p.symbol, date, rows, deps.wide ? [narrow ? 1 : 0] : []);
        stockDays++;
        continue;
      }
      if (entries) {
        const e = iter21Day(inp);
        if (!e.rows.length) continue;
        grid.add(p.symbol, date, e.rows, deps.wide ? [narrow ? 1 : 0] : []);
        entries.add(p.symbol, date, e.recs);
        stockDays++;
        continue;
      }
      const r = iter18Day(inp);
      if (!r.rows.length) continue;
      // grid.add is synchronous: the row numbers below are this stock-day's rows
      const first = grid.rows;
      grid.add(p.symbol, date, r.rows, deps.wide ? [narrow ? 1 : 0] : []);
      if (grid.rows > 16_000_000) throw new Error('more than 16 million rows: steps.bin row numbers would lose precision');
      r.steps.forEach((rec, j) => steps!.add(first + r.stepRow[j], rec));
      stockDays++;
    }
    done++;
    await status(`${band}: building the dataset (1-minute months: ${monthsS3.toLocaleString('en-IN')} from S3, ${monthsDhan.toLocaleString('en-IN')} from Dhan)`, done, plan.length);
  });
  grid.close({ runId, from: fromAll, to, mid: to, riskInr: DEFAULT_PARAMS.riskInr });
  steps?.close();
  entries?.close();
  const looks = steps?.rows ?? entries?.rows ?? 0;
  log(`${band} dataset: ${grid.rows} rows, ${looks} ${entries ? 'entry records' : 'looks'}, ${stockDays} stock-days (skipped ${skipped})`);
  const phase = deps.plain || deps.moves || deps.moves25 || deps.targets26
    ? `${band} dataset done; training the models on ${grid.rows.toLocaleString('en-IN')} moments (5 draws, a few hours)`
    : entries
    ? `${band} dataset done; training the models on ${grid.rows.toLocaleString('en-IN')} moments (5 draws, a few hours), then the entries are compared`
    : `${band} dataset done; training the entry models on ${grid.rows.toLocaleString('en-IN')} moments, then the exit models on ${looks.toLocaleString('en-IN')} looks (several hours)`;
  await putJson(deps.store, deps.statusKey ?? I18_STATUS_KEY, { runId, state: 'running', phase, startedAt, updatedAt: now() } satisfies RunStatus);
  return { rows: grid.rows, stocks: plan.length, stockDays, looks };
}
