import { DhanClient, DhanError, type Candles } from '../dhan';
import { disconnectCode, disconnectReason, FEED_URL } from '../book/feed';
import { toSessions, type Bar, type Session } from '../live/enrich';
import { getJson, putJson } from '../setups/store';
import { saveCloseFacts } from '../chart/algo';
import { closeMsOf, decideClose } from './close';
import {
  istNow, listInputOf, loadModelOf, tradedModel, loadSettings, loadState, NIFTY, note, saveState, scoreFrom, slotTime, stockKey,
  type ListItem, type Settings, type StockPrep,
} from './engine';
import { feedKey, mergeBars, MinuteBars, parityOf, parseFeedQuotes, type ParityStock } from './liveBars';
import type { LiveModel } from './model';
import { scaler, type ScalerStatus } from './scaler';
import { liveStore } from './store';
import type { DailyContext, ListRank } from './dailyList';
import { TokenKeeper, type Verdict } from './tokenKeeper';

/**
 * Algo Live's live-feed engine (8 Dec 2026): decides each 10-minute close within about a second, on this server, instead
 * of the page fetching every stock's minutes from Dhan after the close (68 s on 8 Dec: SWANCORP filled ₹1.78 below the
 * close it was priced at).
 *
 *  - The token that works is kept, whoever else offers another (28 Dec 2026, lib/algoLive/tokenKeeper.ts).
 *  - The page hands it the Dhan token (POST /api/algo-live/engine, every 30 s while open; kept in memory only, never
 *    written or logged). Once it has one it runs by itself for the day, page open or not.
 *  - From 09:05: the day list's stocks and Nifty on ONE Dhan market-feed socket (Dhan allows 5 a day per account: the
 *    order-book recorder uses 2, the Charts page 1); every packet goes into 1-minute candles (lib/algoLive/liveBars.ts).
 *    The socket closes after the last trading close.
 *  - Meanwhile, slowly (about one stock every few seconds, a full round every ~9 minutes, a fraction of Dhan's rate
 *    limit), Dhan's own minute candles of every stock: at a close, every minute they cover is Dhan's own, the feed only
 *    fills the minutes since. Minutes neither has (the feed was down) are fetched at the close for those stocks only.
 *  - 3 s before a close: the settings, the model and trading-scaler's view of the orders (so the close waits for none
 *    of them; trading-scaler keeps the order lists it read and runs its guards on them at the close).
 *  - 0.3 s after the close: the facts (the backtest's own code, facts only), the model, the picks, the orders: the same
 *    decision as the page's tick (lib/algoLive/close.ts, which makes sure a close is decided once).
 *  - After the last close: feed parity, the feed's minutes against Dhan's own candles (S3 setups/live/<date>/feed-parity.json
 *    and one line in the day's log): how far live minutes differ from what the model learned on.
 */

const GRACE_MS = 300;
const FEED_FROM_MIN = 9 * 60 + 5, FEED_TO_MIN = 11 * 60 + 5;
const SLOTS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const NIFTY_SYM = '__NIFTY__';
const PARITY_KEY = (date: string) => `setups/live/${date}/feed-parity.json`;

type WS = { readyState: number; binaryType: string; send(d: string): void; close(): void; onopen: (() => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: ((e: unknown) => void) | null };

export interface EngineInfo {
  state: 'off' | 'loading' | 'live' | 'error' | 'idle'; message: string; feedUp: boolean; stocks: number; packets: number;
  lastClose?: { slot: number; decidedMs: number; feedMinutes: number; restFetched: number; at: number };
  tokenAgeS?: number; parity?: string;
}

interface Day {
  date: string; listKey: string; list: ListItem[]; version: string; preps: Map<string, StockPrep>; sessions: Map<string, Session[]>;
  /** (TP2) the day's list once ranked, and the context to rank it */
  dayList?: ListRank[]; listCtx?: DailyContext | null;
  /** symbol -> feed key, and back */
  keyOf: Map<string, string>; symOf: Map<string, string>;
  feeds: Map<string, MinuteBars>;
  /** symbol -> Dhan's own minutes and the minute (epoch s, exclusive) they are good up to */
  rest: Map<string, { bars: Bar[]; upTo: number }>;
  /** minutes (epoch s, [from, to)) the feed was down after it first came up */
  holes: [number, number][];
  done: Set<number>; prefetch: Map<number, Prefetch>; restIdx: number; parityDone: boolean;
  /** a close that failed: how many times, and not before when to try again */
  tries: Map<number, number>; retryAt: Map<number, number>;
}

/** what is read in the 3 s before a close */
interface Prefetch { settings?: Settings; model?: LiveModel; status?: ScalerStatus; error?: string; ready?: Promise<void> }

interface Engine {
  token: string | null; tokenAt: number; keeper?: TokenKeeper; day: Day | null; info: EngineInfo; loop: ReturnType<typeof setInterval> | null;
  loading: boolean; lastLoadAt: number; ws: WS | null; wsUp: boolean; wsDownAt: number; retry: number; reconnect: ReturnType<typeof setTimeout> | null;
  restBusy: boolean; restNextAt: number; packets: number;
}
const g = globalThis as unknown as { __teAlgoEngine?: Engine };
const E: Engine = (g.__teAlgoEngine ??= {
  token: null, tokenAt: 0, day: null, info: { state: 'off', message: 'waiting for the Algo Live page to hand it the Dhan token', feedUp: false, stocks: 0, packets: 0 },
  loop: null, loading: false, lastLoadAt: 0, ws: null, wsUp: false, wsDownAt: 0, retry: 0, reconnect: null, restBusy: false, restNextAt: 0, packets: 0,
});

/** Dhan's data rate limit: REST calls at a close at least this far apart (the same gap as the page's tick) */
const GAP_MS = 260;
let nextCall = 0;
async function gate() { const now = Date.now(), at = Math.max(now, nextCall); nextCall = at + GAP_MS; if (at > now) await new Promise((r) => setTimeout(r, at - now)); }

const toBars = (c: Candles): Bar[] => c.t.map((t, i) => ({ t, o: c.o[i], h: c.h[i], l: c.l[i], c: c.c[i], v: c.v[i] }));
const dhan = () => new DhanClient({ token: E.token! });
const set = (state: EngineInfo['state'], message: string) => { E.info.state = state; E.info.message = message; };

/** the page's hello: the token (kept in memory), and the engine started if it is not running */
export function engineHello(token: string): EngineInfo & { refused?: boolean } {
  const good = keeper().offer(token);
  if (E.token) E.tokenAt = Date.now();
  if (!E.loop) E.loop = setInterval(() => { void step().catch((e) => set('error', (e as Error).message)); }, 200);
  return { ...engineInfo(), ...(good ? {} : { refused: true }) };
}

/** is this token still taken by Dhan (its profile: no order, no data, no rate limit shared with a close) */
async function askDhan(token: string): Promise<Verdict> {
  try { await new DhanClient({ token, fetchImpl: (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(5000) }) }).profile(); return 'ok'; }
  catch (e) { return e instanceof DhanError && e.isAuth ? 'bad' : 'unknown'; }
}
/** the token the engine uses stays until Dhan refuses it, whoever else offers another (lib/algoLive/tokenKeeper.ts) */
function keeper(): TokenKeeper {
  return (E.keeper ??= new TokenKeeper(askDhan, (t) => {
    const had = E.token;
    E.token = t;
    if (E.ws) dropFeed('new token');
    if (!t) set('error', 'Dhan refused the token: waiting for a new one (the server job asks Trade Assistant for it)');
    else if (had !== t && E.info.state === 'error') { set('idle', 'a new Dhan token is in'); E.lastLoadAt = 0; if (E.day) set('live', 'a new Dhan token is in'); }
  }));
}

export function engineInfo(): EngineInfo {
  return { ...E.info, feedUp: E.wsUp, packets: E.packets, stocks: E.day?.list.length ?? 0, tokenAgeS: E.tokenAt ? Math.round((Date.now() - E.tokenAt) / 1000) : undefined };
}
/** is the engine deciding today's closes (the page then does not run them itself) */
export const engineLive = () => E.info.state === 'live' && !!E.day && E.day.date === istNow().date && Date.now() - E.tokenAt < 20 * 3600_000;

async function step(): Promise<void> {
  const now = istNow(), wd = new Date(Date.now() + 19800_000).getUTCDay();
  if (!E.token || wd === 0 || wd === 6) return;
  if (E.day && E.day.date !== now.date) { dropFeed('a new day'); E.day = null; }
  if (now.min < FEED_FROM_MIN) { if (E.info.state !== 'idle') set('idle', 'starts at 09:05'); return; }

  // the token, once a minute, not around a close (the close has Dhan to itself)
  const toClose = 600_000 - ((((Date.now() - closeMsOf(now.date, 0)) % 600_000) + 600_000) % 600_000);
  if (toClose > 8_000 && toClose < 590_000) void keeper().check();

  // the day: loaded once; looked at again every 30 s (a day list made again is picked up; the same list changes nothing)
  if (!E.loading && (!E.day || Date.now() - E.lastLoadAt > 30_000)) void load();
  const d = E.day;
  if (!d) return;

  // after the last close: the socket goes, then the parity check (once)
  if (now.min >= FEED_TO_MIN) {
    if (E.ws) dropFeed('after the last close');
    if (!d.parityDone && !E.restBusy) { d.parityDone = true; void parity(d).catch((e) => note2(d, `feed parity failed: ${(e as Error).message}`)); }
    if (E.info.state === 'live') set('idle', 'done for the day');
    return;
  }
  if (!E.ws && !E.reconnect) openFeed(d);
  if (Date.now() >= E.restNextAt) void restOne(d);

  for (const k of SLOTS) {
    const closeMs = closeMsOf(d.date, k), t = Date.now();
    if (t >= closeMs - 3000 && t < closeMs && !d.prefetch.has(k)) {
      // read before the close, so the close waits for none of it: the settings and the model (S3), and trading-scaler's
      // view of the orders (which also lets trading-scaler run its guards at the close without asking Dhan again)
      const pf: Prefetch = {};
      d.prefetch.set(k, pf);
      pf.ready = Promise.all([
        loadSettings(liveStore).then((x) => { pf.settings = x; }),
        loadModelOf(liveStore, d.version as Settings['version']).then((m) => { pf.model = m; }),
        k >= 20 ? scaler.status(E.token).then((st) => { pf.status = st; }, (e) => { pf.error = (e as Error).message; }) : Promise.resolve(),
      ]).then(() => undefined, () => undefined);
    }
    if (t >= closeMs + GRACE_MS && t < closeMs + 4 * 60_000 && !d.done.has(k) && t >= (d.retryAt.get(k) ?? 0)) {
      d.done.add(k);
      void runClose(d, k, closeMs).catch((e) => {
        // tried again (at most 3 times, 3 s apart): a close is decided once whatever happens (lib/algoLive/close.ts)
        if (e instanceof DhanError && e.isAuth) void keeper().check(true); // a spare token takes over before the next try
        const n = (d.tries.get(k) ?? 0) + 1;
        d.tries.set(k, n);
        if (n < 3) { d.done.delete(k); d.retryAt.set(k, Date.now() + 3000); }
        void note2(d, `${slotTime(k)}: the engine failed (${(e as Error).message})${n < 3 ? ', trying again' : ''}`);
      });
    }
  }
}

/** a line in the day's log, from outside a close */
async function note2(d: Day, msg: string) {
  try { const s = await loadState(liveStore, d.date); note(s, `engine: ${msg}`); await saveState(liveStore, s); } catch { /* the log is best effort */ }
  E.info.message = msg;
}

async function load(): Promise<void> {
  E.loading = true; E.lastLoadAt = Date.now();
  try {
    const { date } = istNow();
    const [s, settings] = await Promise.all([loadState(liveStore, date), loadSettings(liveStore)]);
    if (!s.list.length) { set('idle', 'no day list yet: make it on the Algo Live page'); return; }
    if ((s.version ?? 'narrow') !== settings.version) { set('idle', `the day list was made for the ${s.version ?? 'narrow'} model and Algo Live is switched to ${settings.version}: make it again`); return; }
    const listKey = `${settings.version}|${s.version ?? 'narrow'}|${s.list.map((x) => x.symbol).join(',')}`;
    if (E.day && E.day.date === date && E.day.listKey === listKey) return;
    set('loading', `loading ${s.list.length} stocks`);
    const preps = new Map<string, StockPrep>();
    let i = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (i < s.list.length) { const it = s.list[i++]; const p = await getJson<StockPrep>(liveStore, stockKey(date, it.symbol)); if (p) preps.set(it.symbol, p); }
    }));
    // the last 20 sessions before today: worked out once, the same array all day (gridDay keeps its part of the work)
    const sessions = new Map<string, Session[]>();
    for (const [sym, p] of preps) sessions.set(sym, toSessions(p.history).filter((x) => x.date < date).slice(-20));
    const keyOf = new Map<string, string>([[NIFTY_SYM, feedKey(NIFTY.segment, NIFTY.securityId)]]);
    for (const it of s.list) keyOf.set(it.symbol, feedKey('NSE_EQ', it.securityId));
    const symOf = new Map([...keyOf].map(([a, b]) => [b, a]));
    if (E.ws) dropFeed('the day list changed');
    E.day = { date, listKey, list: s.list, version: settings.version, preps, sessions, keyOf, symOf, feeds: new Map(), rest: new Map(), holes: [], done: new Set(), prefetch: new Map(), restIdx: 0, parityDone: false, tries: new Map(), retryAt: new Map() };
    // closes already decided today (a restart mid-morning) are not decided again
    for (const k of Object.keys(s.ticks)) E.day.done.add(Number(k));
    set('live', `${preps.size} of ${s.list.length} stocks prepared${preps.size < s.list.length ? ' (the rest are not scored)' : ''}`);
  } catch (e) {
    set('error', `could not load the day: ${(e as Error).message}`);
  } finally { E.loading = false; }
}

/* ---- the feed ------------------------------------------------------------------------------------------------- */

function openFeed(d: Day) {
  const W = (globalThis as unknown as { WebSocket?: new (url: string) => WS }).WebSocket;
  if (!W || !E.token) { set('error', 'this Node has no WebSocket (needs Node 22+)'); return; }
  const clientId = clientIdOf(E.token);
  const ws = new W(`${FEED_URL}?version=2&token=${encodeURIComponent(E.token)}&clientId=${encodeURIComponent(clientId)}&authType=2`);
  ws.binaryType = 'arraybuffer';
  E.ws = ws;
  ws.onopen = () => {
    const items = [...d.keyOf.entries()].map(([sym, key]) => ({ ExchangeSegment: sym === NIFTY_SYM ? NIFTY.segment : 'NSE_EQ', SecurityId: key.split(':')[1] }));
    for (let i = 0; i < items.length; i += 100) {
      const part = items.slice(i, i + 100);
      ws.send(JSON.stringify({ RequestCode: 17, InstrumentCount: part.length, InstrumentList: part }));
    }
    const since = Date.now() / 1000;
    // the first time: every stock's candles start here; after a drop: the minutes it was down are a hole
    if (!d.feeds.size) for (const key of d.symOf.keys()) d.feeds.set(key, new MinuteBars(since));
    else if (E.wsDownAt) d.holes.push([Math.floor(E.wsDownAt / 60_000) * 60, Math.ceil(since / 60) * 60 + 60]);
    E.wsUp = true; E.retry = 0; E.wsDownAt = 0;
  };
  ws.onmessage = (e) => {
    if (!(e.data instanceof ArrayBuffer)) return;
    const dc = disconnectCode(e.data, 'feed');
    if (dc !== undefined) { E.info.message = `feed: ${disconnectReason(dc)}`; if (dc >= 807) void keeper().check(true); return; }
    const at = Date.now();
    for (const { key, q } of parseFeedQuotes(e.data, at)) { const f = d.feeds.get(key); if (f) { f.push(q); E.packets++; } }
  };
  ws.onerror = () => { /* onclose follows */ };
  ws.onclose = () => {
    if (E.ws !== ws) return; // dropped on purpose
    E.ws = null; E.wsUp = false; E.wsDownAt ||= Date.now();
    const wait = Math.min(30_000, 1000 * 2 ** E.retry++);
    E.reconnect = setTimeout(() => { E.reconnect = null; }, wait); // step() opens it again after the wait
  };
}

function dropFeed(why: string) {
  const ws = E.ws;
  E.ws = null; E.wsUp = false;
  if (E.reconnect) { clearTimeout(E.reconnect); E.reconnect = null; }
  if (ws) { try { ws.send(JSON.stringify({ RequestCode: 12 })); } catch { /* not open */ } try { ws.close(); } catch { /* gone */ } }
  // a new token keeps the minutes so far: only the ones it was down are missing (a hole, filled below)
  if (why === 'new token') E.wsDownAt ||= Date.now();
  else if (E.day && why !== 'after the last close') E.day.feeds.clear();
}

function clientIdOf(token: string): string {
  if (process.env.DHAN_CLIENT_ID) return process.env.DHAN_CLIENT_ID;
  try { return String(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).dhanClientId ?? ''); } catch { return ''; }
}

/* ---- Dhan's own minutes, slowly --------------------------------------------------------------------------------- */

async function fetchRest(d: Day, sym: string): Promise<void> {
  await gate();
  const startedAt = Date.now();
  const x = sym === NIFTY_SYM ? NIFTY : { securityId: d.list.find((l) => l.symbol === sym)!.securityId, segment: 'NSE_EQ', instrument: 'EQUITY' };
  const bars = toBars(await dhan().intraday({ ...x, from: d.date, to: d.date, interval: 1 }));
  // good up to the minutes that had closed 10 s before the fetch (Dhan serves a minute a few seconds after it closes)
  d.rest.set(sym, { bars, upTo: Math.floor((startedAt - 10_000) / 60_000) * 60 });
}

/** how long after a feed hole its minutes are fetched first (269 stocks at 2.5 a second: under 2 minutes) */
const REPAIR_S = 240;
/** the stocks a finished feed hole still leaves without some minutes, the day's best 50 first */
function holed(d: Day, syms: string[]): string[] {
  // Dhan's candles cover a hole's last minute 10 s after it closed (fetchRest)
  const end = Math.max(0, ...d.holes.map(([, b]) => b).filter((b) => Date.now() / 1000 - 10 >= b));
  if (!end || Date.now() / 1000 - end > REPAIR_S) return []; // the normal round has them by then
  const left = syms.filter((s) => (d.rest.get(s)?.upTo ?? 0) < end);
  return bestFirst(d, left).slice(0, 20); // a few at a time, in turn: one stock Dhan has no candles for cannot block the rest
}
const bestFirst = (d: Day, syms: string[]) => {
  const top = new Set((d.dayList ?? []).filter((x) => x.inList).map((x) => x.symbol));
  const at = (s: string) => (s === NIFTY_SYM ? 0 : top.has(s) ? 1 : 2);
  return [...syms].sort((a, b) => at(a) - at(b));
};

async function restOne(d: Day): Promise<void> {
  if (E.restBusy || !E.token) return;
  const every = [NIFTY_SYM, ...d.list.map((x) => x.symbol).filter((s) => d.preps.has(s))];
  // after a feed drop: the stocks still missing those minutes first, as fast as allowed (Nifty and the day's best 50
  // first of all), so the next close does not have to fetch them
  const behind = E.wsUp ? holed(d, every) : [];
  const syms = behind.length ? behind : every;
  // a round in about 9 minutes, never faster than 2.5 a second nor slower than one every 3 s
  E.restNextAt = Date.now() + (behind.length ? 400 : Math.min(3000, Math.max(400, 540_000 / syms.length)));
  // not in the second before / after a close: the close has the rate limit to itself
  const ms = (((Date.now() - closeMsOf(d.date, 0)) % 600_000) + 600_000) % 600_000; // ms since the last 10-minute close
  if (ms > 597_000 || ms < 3_000) return;
  E.restBusy = true;
  const sym = syms[d.restIdx++ % syms.length];
  try { await fetchRest(d, sym); }
  catch (e) { if (e instanceof DhanError && e.isAuth) void keeper().check(true); }
  finally { E.restBusy = false; }
}

/* ---- a close ----------------------------------------------------------------------------------------------------- */

async function runClose(d: Day, k: number, closeMs: number): Promise<void> {
  // read before the close; whatever is missing (a slow S3, an engine started at the last second) is read now
  const pre = d.prefetch.get(k);
  if (pre?.ready) await Promise.race([pre.ready, new Promise((r) => setTimeout(r, 200))]);
  const [settings, model0] = await Promise.all([pre?.settings ?? loadSettings(liveStore), pre?.model ?? loadModelOf(liveStore, (d.version as Settings['version']))]);
  const model = tradedModel(model0, settings); // TP2: its switched cap and that cap's bar
  if (!model) { await note2(d, `${slotTime(k)}: no live model`); return; }
  if (model.month !== d.date.slice(0, 7)) { await note2(d, `${slotTime(k)}: the live model is for ${model.month}: make this month's`); return; }
  if (settings.version !== d.version) { await note2(d, `${slotTime(k)}: Algo Live was switched to ${settings.version}: make the day list again`); return; }
  const trading = k >= model.rules.firstSlot && k <= model.rules.lastSlot;
  if (k !== 10 && !trading) return;

  const closeAt = closeMs / 1000;
  const minutesOf = (sym: string) => {
    const r = d.rest.get(sym) ?? { bars: [], upTo: 0 };
    const m = mergeBars(r.bars, r.upTo, E.wsUp || d.feeds.size ? d.feeds.get(d.keyOf.get(sym)!) : undefined, closeAt);
    const from = Math.max(r.upTo, d.feeds.get(d.keyOf.get(sym)!)?.from ?? Infinity);
    // the feed was down for part of what it should cover, or is down now: Dhan's own candles for this stock
    const holed = d.holes.some(([a, b]) => a < closeAt && b > from) || (!E.wsUp && from < closeAt);
    return { ...m, gap: m.gap || holed };
  };
  const today = new Map<string, Bar[]>(), gaps: string[] = [];
  let feedMinutes = 0;
  for (const it of d.list) {
    if (!d.preps.has(it.symbol)) continue;
    const m = minutesOf(it.symbol);
    if (m.gap) gaps.push(it.symbol); else { today.set(it.symbol, m.bars); feedMinutes += m.fromFeed; }
  }
  let niftyM = minutesOf(NIFTY_SYM);
  if (niftyM.gap) { await fetchRest(d, NIFTY_SYM); niftyM = minutesOf(NIFTY_SYM); }
  // the slow path, only for the stocks that need it (3 at a time, Dhan's rate limit)
  if (gaps.length) {
    const order = bestFirst(d, gaps);
    let i = 0;
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (i < order.length) { const s = order[i++]; try { await fetchRest(d, s); const r = d.rest.get(s)!; today.set(s, r.bars.filter((b) => b.t < closeAt)); } catch { /* left out: "no data" */ } }
    }));
  }
  // (TP2) the day's list: kept once ranked (the state has it after the first close), else what ranking it needs
  if (model.list && !d.dayList?.length) {
    const li = await listInputOf(liveStore, model, await loadState(liveStore, d.date)).catch(() => undefined);
    if (li?.dayList?.length) d.dayList = li.dayList; else d.listCtx = li?.ctx ?? d.listCtx;
  }
  const res = scoreFrom(model, d.date, d.list, k, d.preps, today, niftyM.bars, (p) => d.sessions.get(p.symbol) ?? [],
    model.list ? (d.dayList?.length ? { dayList: d.dayList } : { ctx: d.listCtx ?? null }) : undefined);
  if (res.dayList?.length) d.dayList = res.dayList;
  const r = await decideClose({ token: E.token!, settings, model, date: d.date, k, res, closeMs, by: 'engine', status: pre?.status ?? null, statusError: pre?.error ?? (pre ? undefined : 'not read before the close') });
  E.info.lastClose = { slot: k, decidedMs: r.tick.at - closeMs, feedMinutes, restFetched: gaps.length, at: Date.now() };
  // a slow close says why, so a late order is never a mystery
  if (!r.already && gaps.length) void note2(d, `${slotTime(k)}: ${gaps.length} of ${d.list.length} stocks had no complete live minutes (${E.wsUp ? 'the feed had dropped' : 'the feed is down'}), so they were fetched from Dhan at the close first: this is what makes an order late`);
  if (!r.already) void saveCloseFacts(liveStore, d.date, k, res.facts).catch(() => undefined);
}

/* ---- feed parity ------------------------------------------------------------------------------------------------- */

async function parity(d: Day): Promise<void> {
  E.restBusy = true;
  const out: ParityStock[] = [];
  try {
    const end = closeMsOf(d.date, 100) / 1000 + 600;
    for (const [sym, key] of d.keyOf) {
      const f = d.feeds.get(key);
      if (!f || (sym !== NIFTY_SYM && !d.preps.has(sym))) continue;
      try { await fetchRest(d, sym); } catch { continue; }
      await new Promise((res) => setTimeout(res, 350));
      const inHole = (t: number) => d.holes.some(([a, b]) => t >= a && t < b);
      out.push(parityOf(sym === NIFTY_SYM ? 'NIFTY' : sym, f.range(f.from, end).filter((b) => !inHole(b.t)), d.rest.get(sym)!.bars));
    }
  } finally { E.restBusy = false; }
  const mins = out.reduce((a, x) => a + x.minutes, 0), pct = (n: number) => (mins ? ((100 * n) / mins).toFixed(1) : '–');
  const closeOff = out.reduce((a, x) => a + x.closeOff, 0), volOff = out.reduce((a, x) => a + x.volOff, 0), hlOff = out.reduce((a, x) => a + x.highLowOff, 0);
  const line = `feed parity: ${out.length} stocks, ${mins} minutes vs Dhan's candles: close off in ${pct(closeOff)}%, high/low in ${pct(hlOff)}%, volume in ${pct(volOff)}%${d.holes.length ? ` (feed down ${d.holes.length}x)` : ''}`;
  await putJson(liveStore, PARITY_KEY(d.date), { v: 1, date: d.date, at: Date.now(), holes: d.holes, stocks: out.sort((a, b) => b.closeOff - a.closeOff) });
  E.info.parity = line;
  await note2(d, line);
}

/** the saved parity of a day (the page shows its line) */
export const loadParity = (date: string) => getJson<{ stocks: ParityStock[] }>(liveStore, PARITY_KEY(date));
