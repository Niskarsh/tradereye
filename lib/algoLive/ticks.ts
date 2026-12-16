import type { Candles } from '../dhan';
import { getJson, putJson, type Store } from '../setups/store';
import { dailyBefore } from './features';
import { TICK } from '../study/mine';

/**
 * A stock's tick (the step its orders must be priced in). NSE fixes it for a whole month from the close on the last
 * trading day of the month before, so today's price does not tell it: KANOHAR closed November 2026 at 1,013.30, traded
 * in steps of 0.10 all December, and on 16 Dec an entry at 935.35 was rejected (EXCH:16283).
 *
 * Two sources: Dhan's instrument list, and NSE's own rule on the month-end close (from the daily candles the day list
 * reads anyway). Each NSE tick is a multiple of every finer one, so the coarser of the two is valid whichever is right.
 * Never finer than 0.05: what every price here has always been rounded to.
 */
export const NSE_TICKS = [0.01, 0.05, 0.1, 0.5, 1, 5];

/** NSE's rule (circular CMTR67133, from 15 Apr 2025) */
export const tickOfClose = (close: number) => (close < 250 ? 0.01 : close <= 1000 ? 0.05 : close <= 5000 ? 0.1 : close <= 10_000 ? 0.5 : close <= 20_000 ? 1 : 5);

/** the last close of the month before `date` (undefined for a stock listed this month) */
export function monthEndClose(daily: Candles, date: string): number | undefined {
  return dailyBefore(daily, `${date.slice(0, 7)}-01`).c.at(-1);
}

/** the tick to price orders in: the coarser of Dhan's and the rule's, at least 0.05 */
export function tickFor(dhanTick: number | undefined, daily: Candles, date: string): number {
  const c = monthEndClose(daily, date);
  return Math.max(TICK, dhanTick ?? 0, c && c > 0 ? tickOfClose(c) : 0);
}

/**
 * Dhan's instrument list (SEM_TICK_SIZE, in paise: "10.0000" = ₹0.10) -> securityId -> tick in rupees, only the NSE
 * equities coarser than 0.05 (a few hundred). A value that is not an NSE tick is left out.
 */
export function parseTicks(csv: string): Record<string, number> {
  const out: Record<string, number> = {};
  const lines = csv.split(/\r?\n/);
  const split = (line: string) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1].replace(/^"|"$/g, '').trim());
  const head = split(lines[0] ?? '').map((h) => h.replace(/^﻿/, ''));
  const col = (...n: string[]) => n.map((x) => head.indexOf(x)).find((i) => i >= 0) ?? -1;
  const iEx = col('SEM_EXM_EXCH_ID', 'EXCH_ID'), iSeg = col('SEM_SEGMENT', 'SEGMENT'), iId = col('SEM_SMST_SECURITY_ID', 'SECURITY_ID'), iTick = col('SEM_TICK_SIZE', 'TICK_SIZE');
  if (iEx < 0 || iSeg < 0 || iId < 0 || iTick < 0) return out;
  for (const line of lines) {
    if (!line.includes('NSE')) continue;
    const f = split(line);
    if (f[iEx] !== 'NSE' || f[iSeg] !== 'E') continue;
    const t = NSE_TICKS.find((x) => Math.abs(x * 100 - Number(f[iTick])) < 1e-6);
    if (t && t > TICK) out[f[iId]] = t;
  }
  return out;
}

/** every stock's tick (the ones coarser than 0.05), saved with each day list: for stocks traded by hand from the Charts page */
export const TICKS_KEY = 'setups/live/ticks.json';
let cache: { at: number; t: Record<string, number> } | null = null;
export async function saveTicks(store: Store, ticks: Record<string, number>): Promise<void> {
  if (!Object.keys(ticks).length) return; // an unreadable list never wipes the last good one
  cache = { at: Date.now(), t: ticks };
  await putJson(store, TICKS_KEY, ticks);
}
/** a stock's tick if it is coarser than 0.05; undefined = 0.05, or not known. Never throws: an order must not wait on this */
export async function savedTick(store: Store, securityId: string): Promise<number | undefined> {
  try {
    if (!cache || Date.now() - cache.at > 10 * 60_000) cache = { at: Date.now(), t: (await getJson<Record<string, number>>(store, TICKS_KEY)) ?? {} };
    return cache.t[securityId];
  } catch { return undefined; }
}
