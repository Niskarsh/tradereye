import { filledOf, outcomeOf } from './outcome';
import { parseIst } from '../live/time';
import { DhanClient, DhanError, parseScripMaster, SCRIP_MASTER_URL, type Candles } from '../dhan';
import { etfSymbols, WIDE_PRICE_MAX, WIDE_PRICE_MIN, WIDE_VOL_MIN } from '../ml/wide';
import { wideVol } from '../ml/grid';
import { toSessions, type Bar, type Session } from '../live/enrich';
import { getJson, putJson, type Store } from '../setups/store';
import { SCREENER } from '../setups/universe';
import { sizeFor } from '../setups/costs';
import { onTick, TICK } from '../study/mine';
import { dailyBefore, factsAt, hasMinute } from './features';
import { addRanks, applyCap, modelKey, predictVector, TP2_CAPS, vectorOf, versionOf, type LiveModel, type Tp2Cap, type Version } from './model';
import { avgVolOf, gateToday, ret20dOf, turnoverOf, type GateToday } from './wide';
import { rankList, type DailyContext, type ListRank } from './dailyList';
import { fetchResultsDays } from '../ml/iter17Data';
import type { ScalerOrder, ScalerStatus } from './scaler';
import { parseTicks, tickFor } from './ticks';

/**
 * Algo Live: the day, step by step (driven by the Algo Live page; everything is saved in S3 under setups/live/<date>/).
 *
 *  1. the day list (any time before the open): every NSE equity that passes the backtest's screener today, exactly as
 *     lib/setups/universe.ts screenerDays: previous close ₹250-340 and 10-day average volume above 5 lakh shares.
 *     A quote for every equity narrows it to those near the range; their daily candles decide.
 *  2. preparation: for each stock on the list, its daily candles (from the same start as the backtest) and its last 20
 *     sessions of 1-minute candles, saved once (the facts need them at every close).
 *  3. at each 10-minute close (09:25 for the shortlist, 09:35-10:55 to trade): today's 1-minute candles of every stock,
 *     the facts by the backtest's own code, the ranks across the list, the model's prediction; at 09:35-10:55 the
 *     first two that clear the bar (stronger first within a close) are shorted, unless vetoed.
 *
 * Which model it trades is the page's choice (Settings.version): 'narrow', iteration 10 (₹250-340, 2 a day, ₹300 risk), or
 * 'wide', iteration 15's pick (₹250-1000 without ETFs, only stocks trading ₹100 crore+ a day, 3 a day, the market gate,
 * a fixed position size), or 'w', iteration 26's TP2 (the wide day list, but only the day's best 50 of a list ranked from
 * daily facts at the first close, 2 a day, target 2R, sized by risk). The day list is made for one of them and remembers
 * which (DayState.version).
 */

export const NIFTY = { securityId: '19', segment: 'IDX_I', instrument: 'INDEX' };
/** the backtest's daily candles start 1150 days before 1 Jan 2022 (lib/setups/job.ts): the same start keeps the daily 200 EMA identical */
export const DAILY_FROM = '2018-11-08';
const IST = 19800_000;
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
export const istNow = (ms = Date.now()) => { const t = new Date(ms + IST); return { date: t.toISOString().slice(0, 10), min: t.getUTCHours() * 60 + t.getUTCMinutes(), sec: t.getUTCSeconds() }; };
export const slotTime = (k: number) => { const m = 555 + k; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/** the shortlist close (09:25) and the trading closes (09:35 ... 10:55) */
export const SHORTLIST_SLOT = 10;
/** an order is sent only if its close was at most this many minutes ago (the backtest enters at the close) */
export const MAX_LATE_MIN = 4;
/** the order-book recorder watches at most this many stocks */
export const RECORD_MAX = 50;

export interface ListItem {
  symbol: string; securityId: string; prevClose: number; avgVol: number; ret20d?: number;
  /** (16 Dec 2026) its tick this month, only when coarser than 0.05 (lib/algoLive/ticks.ts) */
  tick?: number;
}
export interface StockPrep { symbol: string; securityId: string; daily: Candles; history: Candles }
export interface Scored {
  symbol: string; pred: number | null; price?: number; adr?: number; above: boolean; note?: string;
  /** (wide model) average daily turnover (₹) and whether it is under the model's floor (scored, ranked, never traded) */
  turnover?: number; thin?: boolean;
  /** (TP2) the stock's rank on the day's list (1 = best; only the best 50 may trade), null if it could not be ranked */
  listRank?: number | null;
}
export interface OrderRec {
  /** the risk this order was sized for (₹) */
  risk?: number;
  symbol: string; securityId: string; slot: number; pred: number; price: number; adr: number; qty: number; stop: number; target: number;
  correlationId: string; sentAt: number; orderId?: string; status: string; error?: string; avgPrice?: number;
  /** (28 Dec 2026) the shares Dhan says it filled (`qty` stays what was asked for), and the log was told what became of it */
  filledQty?: number; told?: boolean;
  /** the count and price are from Dhan's trade list (the executions themselves), which its order list never overrides */
  fromTrades?: boolean;
  /** (8 Dec 2026) the entry's worst price: a LIMIT, immediate-or-cancel, NO_CHASE_ADR of the daily range below the close */
  limit?: number;
  /** (16 Dec 2026) the tick its prices are on, only when coarser than 0.05 */
  tick?: number;
  /** (8 Dec 2026) milliseconds from the 10-minute close to the order going out, and who sent it */
  closeToSendMs?: number; by?: 'engine' | 'page';
}
export interface TickLog { slot: number; at: number; scored: Scored[]; picked: string[]; note: string; missing: string[] }
export interface DayState {
  v: 1; date: string; list: ListItem[]; listAt?: number; candidates?: number; prepared: string[];
  vetoes: string[]; armed: boolean; ticks: Record<string, TickLog>; orders: OrderRec[]; log: { at: number; msg: string }[];
  model?: { month: string; threshold: number | null; standAside: boolean; createdAt: number; version?: Version; iteration?: number };
  /** which model the day list was made for (missing = narrow: lists before Dec 2026) */
  version?: Version;
  /** (wide model) today's market gate, worked out when the day list is done */
  gate?: GateToday;
  /** (TP2) the day's list, ranked once at the first close (today's open is in by then) and kept for the day */
  dayList?: ListRank[]; dayListAt?: number;
}

const stateKey = (date: string) => `setups/live/${date}/state.json`;
export const stockKey = (date: string, sym: string) => `setups/live/${date}/stock/${sym.replace(/[^A-Za-z0-9&_-]/g, '_')}.json.gz`;

export async function loadState(store: Store, date: string): Promise<DayState> {
  return (await getJson<DayState>(store, stateKey(date))) ?? { v: 1, date, list: [], prepared: [], vetoes: [], armed: false, ticks: {}, orders: [], log: [] };
}
export async function saveState(store: Store, s: DayState): Promise<void> {
  s.log = s.log.slice(-300);
  await putJson(store, stateKey(s.date), s);
}
export const note = (s: DayState, msg: string) => { s.log.push({ at: Date.now(), msg }); };

/**
 * settings that last from day to day (the page sets them): the risk a trade of the narrow model, which model to trade,
 * and the wide model's position size (rupees of stock a trade; it was judged at ₹10 lakh, it starts small)
 */
export interface Settings {
  riskInr: number; version: Version; positionInr: number;
  /** (TP2) its trades a day: 2 (iteration 26) or 4 (iteration 28); the model carries a bar for each */
  tp2Cap: Tp2Cap;
}
export const RISK_MIN = 50, RISK_MAX = 5000, RISK_DEFAULT = 300;
export const POSITION_MIN = 25_000, POSITION_MAX = 1_000_000, POSITION_DEFAULT = 150_000;
const SETTINGS_KEY = 'setups/live/settings.json';
export async function loadSettings(store: Store): Promise<Settings> {
  const s = await getJson<Partial<Settings>>(store, SETTINGS_KEY);
  const r = Number(s?.riskInr), p = Number(s?.positionInr);
  return {
    riskInr: Number.isFinite(r) && r >= RISK_MIN && r <= RISK_MAX ? r : RISK_DEFAULT,
    version: s?.version === 'wide' || s?.version === 'w' ? s.version : 'narrow',
    positionInr: Number.isFinite(p) && p >= POSITION_MIN && p <= POSITION_MAX ? p : POSITION_DEFAULT,
    tp2Cap: (TP2_CAPS as readonly number[]).includes(Number(s?.tp2Cap)) ? (Number(s!.tp2Cap) as Tp2Cap) : 2,
  };
}
export async function saveSettings(store: Store, s: Settings): Promise<void> { await putJson(store, SETTINGS_KEY, s); }

const modelCache = new Map<string, { at: number; m: LiveModel }>();
/** a model by version, kept 10 minutes; `fresh` (or a kept model for another month) reads it again, so a new month's model
 * shows the moment it is saved */
export async function loadModelOf(store: Store, version: Version, fresh = false): Promise<LiveModel | undefined> {
  const key = modelKey(version), c = modelCache.get(key);
  if (!fresh && c && Date.now() - c.at < 10 * 60_000 && c.m.month === istNow().date.slice(0, 7)) return c.m;
  const m = await getJson<LiveModel>(store, key);
  if (m) modelCache.set(key, { at: Date.now(), m });
  return m;
}
/** the model as traded under these settings: TP2 at its switched cap (its bar for that cap); the others as they are */
export const tradedModel = (m: LiveModel | undefined, settings: Pick<Settings, 'version' | 'tp2Cap'>): LiveModel | undefined =>
  m && settings.version === 'w' ? applyCap(m, settings.tp2Cap) : m;
/** the model Algo Live trades: the one the page is switched to (Settings.version), at TP2's switched cap */
export async function loadModel(store: Store, fresh = false): Promise<LiveModel | undefined> {
  const settings = await loadSettings(store);
  return tradedModel(await loadModelOf(store, settings.version, fresh), settings);
}

class Gate { private next = 0; constructor(private gap: number) {} async wait() { const now = Date.now(), at = Math.max(now, this.next); this.next = at + this.gap; if (at > now) await new Promise((r) => setTimeout(r, at - now)); } }
async function pool<T>(items: T[], n: number, fn: (x: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const r2 = (x: number) => Math.round(x * 100) / 100;

/* ---- 1. the day list -------------------------------------------------------------------------------------- */

/** the day list's screener per model: the narrow backtest's (lib/setups/universe.ts) or the wide dataset's (lib/ml/wide.ts) */
export interface LiveUniverse { priceMin: number; priceMax: number; volMin: number; wide: boolean }
export const universeOf = (v: Version): LiveUniverse => v === 'wide' || v === 'w'
  ? { priceMin: WIDE_PRICE_MIN, priceMax: WIDE_PRICE_MAX, volMin: WIDE_VOL_MIN, wide: true }
  : { priceMin: SCREENER.priceMin, priceMax: SCREENER.priceMax, volMin: SCREENER.avgVolMin, wide: false };

/** every NSE equity whose quote is anywhere near the price range (the daily candles decide in `screen`); the wide list
 * leaves ETFs out, as its dataset did */
export async function candidates(dhan: DhanClient, clientId: string, fetchText: (u: string) => Promise<string> = async (u) => (await fetch(u)).text(), u = universeOf('narrow'), onTicks?: (ticks: Record<string, number>) => Promise<void>): Promise<{ symbol: string; securityId: string; tick?: number }[]> {
  const csv = await fetchText(SCRIP_MASTER_URL);
  const ticks = parseTicks(csv);
  await onTicks?.(ticks);
  const master = parseScripMaster(csv), etfs = u.wide ? etfSymbols(csv) : new Set<string>();
  const byId = new Map([...master.entries()].filter(([s]) => !etfs.has(s.toUpperCase())).map(([s, id]) => [id, s]));
  const ids = [...byId.keys()].filter(Boolean);
  const out: { symbol: string; securityId: string; tick?: number }[] = [];
  const lo = u.priceMin * 0.9, hi = u.priceMax * 1.1;
  for (let i = 0; i < ids.length; i += 1000) {
    if (i) await sleep(1100); // the quote API allows one call a second
    const q = await dhan.ohlc(clientId, 'NSE_EQ', ids.slice(i, i + 1000));
    for (const [id, x] of q) if ([x.close, x.last, x.open].some((p) => p >= lo && p <= hi)) out.push({ symbol: byId.get(id)!, securityId: id, ...(ticks[id] ? { tick: ticks[id] } : {}) });
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/** the screener for `date` on daily candles that end before it (avgVol: 10-day average shares; the wide screener
 * compares it scaled to a ₹340 stock, as lib/ml/wide.ts wideDays, and keeps the 20-day move for the market gate) */
export function passes(daily: Candles, date: string, u = universeOf('narrow')): { prevClose: number; avgVol: number; ret20d?: number } | undefined {
  const d = dailyBefore(daily, date), n = d.c.length;
  if (n < 10) return undefined;
  const pc = d.c[n - 1];
  let v = 0;
  for (let j = n - 10; j < n; j++) v += d.v[j];
  const vol = u.wide ? wideVol(v / 10, pc) : v / 10;
  if (!(pc >= u.priceMin && pc <= u.priceMax && vol > u.volMin)) return undefined;
  if (!u.wide) return { prevClose: pc, avgVol: Math.round(v / 10) };
  const r = ret20dOf(d);
  return { prevClose: pc, avgVol: Math.round(v / 10), ...(Number.isFinite(r) ? { ret20d: r } : {}) };
}

/** daily candles of some candidates; those that pass go on the list and their history is saved for the day */
export async function screen(dhan: DhanClient, store: Store, date: string, items: { symbol: string; securityId: string; tick?: number }[], uni = universeOf('narrow')): Promise<{ passed: ListItem[]; failed: string[] }> {
  const gate = new Gate(260);
  const passed: ListItem[] = [], failed: string[] = [];
  await pool(items, 3, async (u) => {
    try {
      await gate.wait();
      const daily = await dhan.daily({ securityId: u.securityId, segment: 'NSE_EQ', instrument: 'EQUITY', from: DAILY_FROM, to: date });
      const p = passes(daily, date, uni);
      if (!p) return;
      await gate.wait();
      const hist = await dhan.intraday({ securityId: u.securityId, segment: 'NSE_EQ', instrument: 'EQUITY', from: addDays(date, -45), to: addDays(date, -1), interval: 1 });
      const sessions = toSessions(hist).filter((s) => s.date < date).slice(-20);
      const bars = sessions.flatMap((s) => s.bars);
      const history: Candles = { t: bars.map((b) => b.t), o: bars.map((b) => b.o), h: bars.map((b) => b.h), l: bars.map((b) => b.l), c: bars.map((b) => b.c), v: bars.map((b) => b.v) };
      await putJson(store, stockKey(date, u.symbol), { symbol: u.symbol, securityId: u.securityId, daily: dailyBefore(daily, date), history } satisfies StockPrep);
      const tick = tickFor(u.tick, daily, date);
      passed.push({ symbol: u.symbol, securityId: u.securityId, ...p, ...(tick > TICK ? { tick } : {}) });
    } catch (e) {
      if (e instanceof DhanError && (e.isAuth || e.isNoDataPlan)) throw e;
      failed.push(u.symbol);
    }
  });
  return { passed, failed };
}

/** the list for the order-book recorder: all of it, or the 50 busiest if more passed */
export function recordList(list: ListItem[]): string[] {
  const top = list.length > RECORD_MAX ? [...list].sort((a, b) => b.avgVol - a.avgVol).slice(0, RECORD_MAX) : list;
  return top.map((x) => x.symbol).sort();
}

/* ---- 3. a 10-minute close ------------------------------------------------------------------------------------ */

const toBars = (c: Candles): Bar[] => c.t.map((t, i) => ({ t, o: c.o[i], h: c.h[i], l: c.l[i], c: c.c[i], v: c.v[i] }));

export interface ScoreResult {
  scored: Scored[]; missing: string[]; facts: Map<string, Record<string, number>>; preps: Map<string, StockPrep>;
  /** (TP2) the day's list: as given, or ranked at this close if none was (the caller keeps it in the day's state) */
  dayList?: ListRank[];
}
/** (TP2) what the day list needs besides the stocks' own candles: the Nifty 500's daily closes and the results calendar */
export interface ListInput { ctx?: DailyContext | null; dayList?: ListRank[] }
export const dailyContextKey = (date: string) => `setups/live/${date}/daily-context.json.gz`;

/**
 * (TP2) the day list's context, made with the day list: the Nifty 500's daily closes before today (as daily.bin's, from the
 * same start as the stocks' candles) and NSE's results calendar around today (null if NSE refuses: then no stock counts as
 * having results, and the page says so).
 */
export async function makeDailyContext(dhan: DhanClient, store: Store, date: string, fetchImpl: typeof fetch = fetch): Promise<DailyContext> {
  const n = await dhan.daily({ ...NIFTY, from: DAILY_FROM, to: date });
  const d = dailyBefore(n, date);
  const byDate = new Map<string, number>();
  d.t.forEach((t, i) => byDate.set(new Date(t * 1000 + IST).toISOString().slice(0, 10), d.c[i]));
  const dates = [...byDate.keys()].sort();
  let results: Record<string, string[]> | null = null;
  try {
    const r = await fetchResultsDays(addDays(date, -120), addDays(date, 3), fetchImpl);
    results = Object.fromEntries([...r.entries()].map(([sym, days]) => [sym, [...days].sort()]));
  } catch { results = null; }
  const ctx: DailyContext = { dates, nifty: dates.map((x) => byDate.get(x) ?? null), results };
  await putJson(store, dailyContextKey(date), ctx);
  return ctx;
}

/** today's facts and the model's prediction for every stock on the list at slot k */
export async function scoreAt(dhan: DhanClient, store: Store, model: LiveModel, date: string, list: ListItem[], k: number, li?: ListInput): Promise<ScoreResult> {
  const preps = new Map<string, StockPrep>();
  await pool(list, 8, async (it) => { const p = await getJson<StockPrep>(store, stockKey(date, it.symbol)); if (p) preps.set(it.symbol, p); });
  const gate = new Gate(260);
  const fetchToday = async (x: { securityId: string; segment: string; instrument: string }) => { await gate.wait(); return toBars(await dhan.intraday({ ...x, from: date, to: date, interval: 1 })); };
  let nifty: Bar[] = [];
  const today = new Map<string, Bar[]>();
  const load = async (syms: string[]) => {
    await pool(syms, 3, async (s) => {
      const p = preps.get(s);
      if (!p) return;
      try { today.set(s, await fetchToday({ securityId: p.securityId, segment: 'NSE_EQ', instrument: 'EQUITY' })); } catch (e) { if (e instanceof DhanError && e.isAuth) throw e; }
    });
  };
  const want = list.map((x) => x.symbol).filter((s) => preps.has(s));
  nifty = await fetchToday(NIFTY);
  await load(want);
  // Dhan serves a minute a few seconds after it closes: fetch again the ones whose last minute is not in yet
  for (let attempt = 0; attempt < 3; attempt++) {
    const late = want.filter((s) => !hasMinute(today.get(s) ?? [], k));
    const niftyLate = !hasMinute(nifty, k);
    if (!late.length && !niftyLate) break;
    await sleep(4000);
    if (niftyLate) nifty = await fetchToday(NIFTY);
    await load(late);
  }
  return scoreFrom(model, date, list, k, preps, today, nifty, (p) => toSessions(p.history).filter((x) => x.date < date).slice(-20), li);
}

/** (TP2) what scoreFrom needs for the day list: the day's list if it is ranked already, else the context to rank it */
export async function listInputOf(store: Store, model: LiveModel, state: Pick<DayState, 'date' | 'dayList'>): Promise<ListInput | undefined> {
  if (!model.list) return undefined;
  if (state.dayList?.length) return { dayList: state.dayList };
  return { ctx: (await getJson<DailyContext>(store, dailyContextKey(state.date))) ?? null };
}

/**
 * The scoring itself, on minutes already in hand: the REST path above fetches them, the live-feed engine
 * (lib/algoLive/runner.ts) has them in memory. `sessionsOf` gives a stock's last 20 sessions before today (the engine
 * keeps them for the day: the same array every close, so gridDay keeps their part of the work between closes).
 */
export function scoreFrom(model: LiveModel, date: string, list: ListItem[], k: number, preps: Map<string, StockPrep>, today: Map<string, Bar[]>, nifty: Bar[],
  sessionsOf: (p: StockPrep) => Session[], li?: ListInput): ScoreResult {
  const want = list.map((x) => x.symbol).filter((s) => preps.has(s));
  const facts = new Map<string, Record<string, number>>();
  const missing: string[] = [];
  for (const s of want) {
    const p = preps.get(s)!, bars = today.get(s);
    // a quiet stock may simply not have traded in the last minute (the backtest fills such minutes flat, and so does
    // gridDay here); one with nothing in the last 3 minutes is left out
    if (!bars?.length || !(hasMinute(bars, k) || hasMinute(bars, k - 1) || hasMinute(bars, k - 2))) { missing.push(s); continue; }
    const f = factsAt({ date, history: sessionsOf(p), today: bars, nifty, daily: p.daily }, k);
    if (f) facts.set(s, f);
    else missing.push(s);
  }
  const syms = [...facts.keys()];
  const rows = syms.map((s) => ({ ...facts.get(s)! }));
  addRanks(rows, model.ranked);
  const floor = model.rules.minTurnoverRs, wide = versionOf(model) === 'wide';
  const scored: Scored[] = rows.map((x, i) => {
    const pred = predictVector(model, vectorOf(model, x));
    const daily = preps.get(syms[i])!.daily, n = daily.c.length;
    const adr = daily.h.slice(-10).reduce((a, h, j) => a + h - daily.l[n - 10 + j], 0) / 10;
    const out: Scored = { symbol: syms[i], pred: Math.round(pred * 10000) / 10000, price: x.priceRs, adr: r2(adr), above: model.threshold !== null && pred > model.threshold };
    if (floor) {
      // the dataset's turnover: avgVol (scaled to a ₹340 stock above it) x the price at this close, capped at ₹340
      const t = turnoverOf(avgVolOf(daily, wide), x.priceRs, model.rules.refPrice ?? 340);
      out.turnover = Math.round(t);
      out.thin = !(t >= floor);
      if (out.thin) { out.above = false; out.note = `under ₹${Math.round(floor / 1e7)} crore a day`; }
    }
    return out;
  });
  for (const s of list.map((x) => x.symbol)) if (!facts.has(s)) scored.push({ symbol: s, pred: null, above: false, note: preps.has(s) ? 'no facts at this close' : 'not prepared' });
  // (TP2) only the day's best 50 may trade: the list ranked at the first close (each stock's daily facts and today's open)
  let dayList = li?.dayList;
  if (model.list) {
    if (!dayList?.length && li?.ctx) {
      const stocks = list.map((x) => x.symbol).filter((s) => preps.has(s) && today.get(s)?.length)
        .map((s) => ({ symbol: s, daily: preps.get(s)!.daily, open: today.get(s)![0].o }));
      dayList = rankList(model, stocks, date, li.ctx);
    }
    const by = new Map((dayList ?? []).map((x) => [x.symbol, x]));
    for (const x of scored) {
      const r = by.get(x.symbol);
      x.listRank = r?.rank ?? null;
      if (r?.inList) continue;
      if (x.above || x.pred !== null) x.note = !dayList?.length ? 'no day list (make the day list again)' : `not in the day's best ${model.list.top}${r?.rank ? ` (rank ${r.rank})` : ''}`;
      x.above = false;
    }
  }
  scored.sort((a, b) => (b.pred ?? -9) - (a.pred ?? -9));
  return { scored, missing, facts, preps, ...(dayList ? { dayList } : {}) };
}

/** an order is still taking (or took) one of the day's places unless it was rejected or cancelled before it filled */
// an entry that did not fill (immediate-or-cancel: CANCELLED / EXPIRED) gives its place back
export const counts = (o: OrderRec) => !['REJECTED', 'ERROR', 'CANCELLED', 'EXPIRED', 'NOT_SENT'].includes(o.status);

/**
 * The picks at a close: the bar cleared, not vetoed, not traded today, at most `cap` a day in all; within one close the
 * stronger prediction first (the backtest's first come, first served).
 */
export function pick(model: LiveModel, state: DayState, scored: Scored[], k: number): Scored[] {
  if (model.standAside || model.threshold === null) return [];
  if (gateBlocks(model, state)) return [];
  if (k < model.rules.firstSlot || k > model.rules.lastSlot) return [];
  const used = new Set(state.orders.filter(counts).map((o) => o.symbol));
  const tried = new Set(state.orders.map((o) => o.symbol));
  const free = model.rules.cap - used.size;
  if (free <= 0) return [];
  const veto = new Set(state.vetoes);
  return scored.filter((x) => x.above && x.pred !== null && !veto.has(x.symbol) && !tried.has(x.symbol)).sort((a, b) => b.pred! - a.pred!).slice(0, free);
}

/**
 * The wide model trades nothing on a day its market gate says hot, and nothing when the gate is unknown (a list made
 * before this check, or no 20-day moves): only on a day it can show is not hot.
 */
export function gateBlocks(model: LiveModel, state: DayState): string | null {
  if (!model.gate) return null;
  if (!state.gate || state.gate.move === null) return 'the market gate is unknown today: make the day list again';
  if (state.gate.hot) return `market gate: the market's 20-day move (${state.gate.move.toFixed(2)}%) is in the top third of its last 250 days (above ${state.gate.bar?.toFixed(2)}%): no trades today`;
  return null;
}

/** today's gate from the finished day list (wide model only): the 20-day moves of every stock on it, the model's history and
 * the days saved since its data ends */
export function gateFor(model: LiveModel, list: ListItem[], date: string, saved: Record<string, number>): GateToday | undefined {
  if (!model.gate) return undefined;
  return gateToday(model, saved, date, list.map((x) => x.ret20d ?? NaN));
}
/** the market's 20-day move of each day Algo Live made a wide list, kept for the gate after the model's data ends */
export const MARKET_MOVE_KEY = 'setups/live/market-move.json';

/**
 * The short as the backtest takes it: stop ½ the usual daily range above the close, target ½ below. Sized at `riskInr`
 * (the narrow model, ₹300 risk), or, for the wide model, as a position of `positionInr` rupees of stock.
 */
/**
 * (8 Dec 2026) the entry never chases: a short sells at the close minus this share of the usual daily range or higher,
 * or not at all. 8 Dec SWANCORP filled 0.19 of the range below its close (stop 6.43 away, target 2.87: 0.45 to 1).
 */
export const NO_CHASE_ADR = 0.1;

export function orderFor(model: LiveModel, x: Scored, date: string, k: number, securityId: string, riskInr = model.rules.riskInr, positionInr?: number, tick = TICK): Omit<OrderRec, 'sentAt' | 'status'> {
  const price = x.price!, adr = x.adr!;
  const stop = onTick(price + model.rules.stopAdr * adr, 1, tick), target = onTick(price - model.rules.targetAdr * adr, -1, tick);
  // up to the tick: never lower than the rule allows
  const limit = onTick(price - NO_CHASE_ADR * adr, 1, tick);
  const entry = price - tick; // a market order fills about a tick worse than the close
  const qty = positionInr ? Math.max(1, Math.floor(positionInr / price)) : sizeFor(riskInr, stop - entry);
  const correlationId = `te-${date.replace(/-/g, '')}-${x.symbol.replace(/[^A-Za-z0-9]/g, '')}`.slice(0, 30);
  return { symbol: x.symbol, securityId, slot: k, pred: x.pred!, price, adr, qty, stop, target, correlationId, limit, ...(tick > TICK ? { tick } : {}) };
}

export const toScaler = (o: OrderRec): ScalerOrder => ({
  symbol: o.symbol, securityId: o.securityId, qty: o.qty, targetPrice: o.target, stopLossPrice: o.stop, correlationId: o.correlationId,
  // an older trading-scaler ignores these two (then: a market entry and its own stop gap)
  ...(o.limit && o.limit > o.target && o.limit < o.stop ? { limitPrice: o.limit } : {}), adr: o.adr, ...(o.tick ? { tick: o.tick } : {}),
});

/** one line of Dhan's trade list (GET /trades) */
export interface TradeRow { orderId?: string | number; tradedQuantity?: number | string; tradedPrice?: number | string; securityId?: string | number; transactionType?: string; createTime?: string; exchangeTime?: string }

/** the executions of one entry: by Dhan's order id, else the stock's sells within 2 minutes of the order going out */
function fillsOf(o: OrderRec, trades: TradeRow[]): TradeRow[] {
  const byId = trades.filter((t) => o.orderId && String(t.orderId ?? '') === String(o.orderId));
  if (byId.length) return byId;
  return trades.filter((t) => String(t.securityId ?? '') === o.securityId && /^S/i.test(String(t.transactionType ?? ''))
    && [t.exchangeTime, t.createTime].some((x) => { const at = parseIst(String(x ?? '')); return Number.isFinite(at) && Math.abs(at - o.sentAt) <= 120_000; }));
}

/**
 * Brings the day's orders up to date from trading-scaler's view of Dhan. `trades` (Dhan's trade list) decides how many
 * shares an entry filled: on 28 Dec 2026 IDEAFORGE sold 2 of 8, yet Dhan's order list had it as filled in full. Without it
 * (at a close, where nothing extra is asked of Dhan) the order list's count stands in, and nothing is said about it yet.
 */
export function reconcile(state: DayState, st: ScalerStatus, trades?: TradeRow[]): void {
  for (const o of state.orders) {
    const s = st.orders.find((x) => x.correlationId === o.correlationId);
    if (s) o.orderId = s.orderId || o.orderId;
    const mine = fillsOf(o, trades ?? []);
    const got = Math.min(o.qty, mine.reduce((a, t) => a + (Number(t.tradedQuantity) || 0), 0));
    if (got > 0) {
      o.filledQty = got; o.fromTrades = true; o.status = 'TRADED';
      o.avgPrice = Math.round((mine.reduce((a, t) => a + (Number(t.tradedQuantity) || 0) * (Number(t.tradedPrice) || 0), 0) / mine.reduce((a, t) => a + (Number(t.tradedQuantity) || 0), 0)) * 100) / 100 || o.avgPrice;
    }
    if (!s) continue;
    // an immediate-or-cancel entry that filled in part ends CANCELLED with a position open: it took its place
    // (one that expired with nothing filled is the same as a cancelled one: no trade)
    const over = ['CANCELLED', 'EXPIRED'].includes(s.orderStatus);
    if (!o.fromTrades) {
      o.status = over ? (s.filledQty > 0 ? 'TRADED' : 'CANCELLED') : s.orderStatus;
      if (s.filledQty > 0) o.filledQty = s.filledQty;
      if (s.avgPrice) o.avgPrice = s.avgPrice;
    }
    if (s.error) o.error = s.error;
    // a part fill or a miss, in the day's log once, in plain words
    const x = outcomeOf(o);
    if (trades && !o.told && (x.kind === 'part' || x.kind === 'missed')) { o.told = true; note(state, `${o.symbol}: ${x.text}`); }
  }
  // a stop / target the exchange rejected, as trading-scaler tells it: in the day's log once
  for (const a of st.alerts ?? []) {
    const msg = `trading-scaler ${slotTime(istNow(a.at).min - 555)}: ${a.msg}`;
    if (!state.log.some((l) => l.msg === msg)) note(state, msg);
  }
}

/**
 * The entries Dhan's trade list had nothing on (in the evening it can come back without them): the journal's own fills,
 * logged live from that same list, decide. `held` gives the shares a trade really had (lib/algoLive/fills.ts).
 */
export function fillsFromJournal(state: DayState, held: (o: OrderRec) => number | undefined): string[] {
  const fixed: string[] = [];
  for (const o of state.orders) {
    const q = o.fromTrades || o.status !== 'TRADED' ? undefined : held(o);
    if (!q || q >= filledOf(o)) continue;
    o.filledQty = q; o.fromTrades = true;
    fixed.push(o.symbol);
    if (!o.told) { o.told = true; note(state, `${o.symbol}: ${outcomeOf(o).text}`); }
  }
  return fixed;
}
