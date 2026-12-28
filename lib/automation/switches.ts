import { getJson, putJson } from '../setups/store';
import { liveStore } from '../algoLive/store';

/**
 * (23 Dec 2026) Automation switches, on the Algo Live page: every automated step can be turned off. All on by default.
 * Kept in S3 (setups/live/automation.json) so the server jobs (scripts/worker.ts) follow them with no page open; this
 * server keeps a copy in memory so a close never waits for S3.
 *
 * Trading has two kinds of off: "off today" (back on by itself the next IST day) and "off" (until he turns it back on).
 */
export interface Switches {
  /** Trade Assistant logs in to Dhan at 08:45 IST by itself (pushed to Trade Assistant when changed) */
  autoLogin: boolean;
  /** Algo Live sends orders (the day list and picks still show when off) */
  trading: boolean;
  /** off for this IST date only */
  tradingOffOn?: string;
  /** the server records the order book */
  orderBook: boolean;
  /** at 09:25 the Order Book list becomes TP2's best 50 */
  bestFifty: boolean;
  /** the server captures your trades into the journal (the Live page's session) */
  liveRecording: boolean;
  /** 16:00 IST Mon-Fri, on a day with trades: the Instagram post */
  instaPost: boolean;
  /** ... and every slide as its own Instagram story */
  instaStories: boolean;
  /** (28 Dec 2026) 16:00 IST: the day's trades are tagged momentum / reversal in the journal (lib/live/setupTag.ts) */
  setupTags: boolean;
}
export const DEFAULTS: Switches = { autoLogin: true, trading: true, orderBook: true, bestFifty: true, liveRecording: true, instaPost: true, instaStories: true, setupTags: true };
export const SWITCH_KEYS = ['autoLogin', 'trading', 'orderBook', 'bestFifty', 'liveRecording', 'instaPost', 'instaStories', 'setupTags'] as const;
const KEY = 'setups/live/automation.json';

export const istDate = (now = Date.now()) => new Date(now + 19_800_000).toISOString().slice(0, 10);

/** why trading is off on this IST date, or null when it is on */
export function tradingOff(s: Switches, date = istDate()): string | null {
  if (!s.trading) return 'trading is switched off (Automation switches)';
  if (s.tradingOffOn === date) return 'trading is switched off for today (Automation switches)';
  return null;
}

/** what a stored file says, filled with the defaults (a switch added later starts on) */
export function normalize(raw: unknown): Switches {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULTS };
  for (const k of SWITCH_KEYS) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  if (typeof r.tradingOffOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.tradingOffOn)) out.tradingOffOn = r.tradingOffOn;
  return out;
}

const g = globalThis as unknown as { __teSwitches?: { s: Switches; at: number } };
/** from memory (re-read from S3 at most once a minute): safe to call at a close */
export async function loadSwitches(fresh = false): Promise<Switches> {
  const c = g.__teSwitches;
  if (c && !fresh && Date.now() - c.at < 60_000) return c.s;
  try { const s = normalize(await getJson(liveStore, KEY)); g.__teSwitches = { s, at: Date.now() }; return s; }
  catch { return c?.s ?? DEFAULTS; } // S3 down: the last known, else all on (as before this existed)
}

export async function saveSwitches(patch: Partial<Switches> & { tradingToday?: boolean }): Promise<Switches> {
  const cur = await loadSwitches(true);
  const next: Switches = { ...cur };
  for (const k of SWITCH_KEYS) if (typeof patch[k] === 'boolean') next[k] = patch[k] as boolean;
  if (typeof patch.tradingToday === 'boolean') next.tradingOffOn = patch.tradingToday ? undefined : istDate();
  if (next.tradingOffOn && next.tradingOffOn !== istDate()) next.tradingOffOn = undefined;
  if (patch.trading === true) next.tradingOffOn = undefined; // turning trading on undoes "off today" too
  await putJson(liveStore, KEY, next);
  g.__teSwitches = { s: next, at: Date.now() };
  return next;
}

/** the server jobs' last word (scripts/worker.ts sends it every 15 s), kept in this server's memory */
export interface WorkerBeat { at: number; token: boolean; recorder: { status: string; stocks: number; symbols?: string[]; rssMb?: number; note?: string }; live: { status: string; note?: string }; algo: { note?: string }; log: { at: number; msg: string }[] }
const b = globalThis as unknown as { __teWorker?: WorkerBeat };
export const setBeat = (w: WorkerBeat) => { b.__teWorker = { ...w, at: Date.now() }; };
export const getBeat = () => b.__teWorker ?? null;
/** the server job is running (heard from in the last 45 s) */
export const workerAlive = (now = Date.now()) => !!b.__teWorker && now - b.__teWorker.at < 45_000;
