import type { Bar } from '../live/enrich';

/**
 * 1-minute candles built live from Dhan's market feed (quote packets), for Algo Live's sub-second closes (8 Dec 2026):
 * at a 10-minute close every stock's minutes are already in memory, nothing to fetch.
 *
 *  - The minute of a packet is the exchange's time (LTT). Dhan's feed has sent LTT both as plain epoch seconds and
 *    shifted by IST (+5:30), so whichever of the two is within 2 minutes of the arrival time is taken; neither: the
 *    arrival time.
 *  - open / close: the first / last price in the minute; high / low: the highest / lowest price seen, widened by the
 *    day high / low whenever those move during the minute (a trade between two packets is then still counted).
 *  - volume: the day's cumulative volume at the minute's last packet minus that at the last packet before the minute.
 *  - complete minutes: those that started after the feed was subscribed (`since`); a minute it joined half way through
 *    is left to Dhan's own candles. A stock with no packet in a complete minute simply did not trade in it.
 * Pure: unit-tested in tests/liveFeed.test.ts; checked against Dhan's own candles after every session (feed parity).
 */

export interface FeedQuote { ltp: number; volume?: number; dayHigh?: number; dayLow?: number; ltt?: number; at: number }

const IST_S = 19800;

/** the exchange time of a packet (epoch seconds) */
export function exchangeSec(ltt: number | undefined, atMs: number): number {
  const now = atMs / 1000;
  if (ltt && ltt > 0) {
    if (Math.abs(ltt - now) < 120) return ltt;
    if (Math.abs(ltt - IST_S - now) < 120) return ltt - IST_S;
  }
  return Math.floor(now);
}

export class MinuteBars {
  /** minute start (epoch s) -> candle */
  readonly bars = new Map<number, Bar>();
  /** the day's cumulative volume at the last packet of each minute */
  private cumEnd = new Map<number, number>();
  private dayHi = NaN;
  private dayLo = NaN;
  last = 0;
  /** the first complete minute (epoch s): the first minute that started after the feed was subscribed */
  readonly from: number;
  /** @param since when the feed was subscribed (epoch s) */
  constructor(since: number) { this.from = Math.ceil(since / 60) * 60; }

  push(q: FeedQuote): void {
    if (!(q.ltp > 0)) return;
    const m = Math.floor(exchangeSec(q.ltt, q.at) / 60) * 60;
    // a packet for a minute already passed by more than one (a late resend) is ignored
    if (this.last && m < this.last - 60) return;
    let b = this.bars.get(m);
    if (!b) { b = { t: m, o: q.ltp, h: q.ltp, l: q.ltp, c: q.ltp, v: 0 }; this.bars.set(m, b); }
    else { if (q.ltp > b.h) b.h = q.ltp; if (q.ltp < b.l) b.l = q.ltp; b.c = q.ltp; }
    // the day's high / low moved since the last packet: that price traded in this minute
    if (q.dayHigh && q.dayHigh > 0) { if (Number.isFinite(this.dayHi) && q.dayHigh > this.dayHi && q.dayHigh > b.h) b.h = q.dayHigh; this.dayHi = Math.max(Number.isFinite(this.dayHi) ? this.dayHi : 0, q.dayHigh); }
    if (q.dayLow && q.dayLow > 0) { if (Number.isFinite(this.dayLo) && q.dayLow < this.dayLo && q.dayLow < b.l) b.l = q.dayLow; this.dayLo = Math.min(Number.isFinite(this.dayLo) ? this.dayLo : Infinity, q.dayLow); }
    if (q.volume !== undefined && q.volume >= 0) {
      this.cumEnd.set(m, Math.max(this.cumEnd.get(m) ?? 0, q.volume));
      // nothing seen before a complete minute: the day's volume before it was 0 (the feed was there before the open)
      const prev = this.prevCum(m) ?? 0;
      b.v = Math.max(0, (this.cumEnd.get(m) ?? 0) - prev);
    }
    if (m > this.last) this.last = m;
  }

  private prevCum(m: number): number | undefined {
    let best: number | undefined, bt = -Infinity;
    for (const [t, v] of this.cumEnd) if (t < m && t > bt) { bt = t; best = v; }
    return best;
  }

  /** the complete minutes from `from` (inclusive) to `to` (exclusive), oldest first */
  range(from: number, to: number): Bar[] {
    const out: Bar[] = [];
    const lo = Math.max(from, this.from);
    for (const [t, b] of this.bars) if (t >= lo && t < to) out.push({ ...b });
    return out.sort((a, b) => a.t - b.t);
  }
}

/**
 * A stock's minutes at a close: Dhan's own (REST) candles for every minute they cover, the feed's for the minutes after.
 *  - `rest` candles count only up to `restUpTo` (epoch s, exclusive): minutes that had fully closed when they were fetched;
 *  - the feed fills from there to `closeAt` (exclusive), but only from its first complete minute (`feedFrom`).
 * `gap` is true when minutes between the two are covered by neither (then the close fetches Dhan's candles for it).
 */
export function mergeBars(rest: Bar[], restUpTo: number, feed: MinuteBars | undefined, closeAt: number): { bars: Bar[]; gap: boolean; fromFeed: number } {
  const own = rest.filter((b) => b.t < restUpTo && b.t < closeAt);
  if (!feed) return { bars: own, gap: restUpTo < closeAt, fromFeed: 0 };
  const tail = feed.range(Math.max(restUpTo, feed.from), closeAt);
  // minutes neither covers: Dhan's candles stop before the feed's first complete minute
  return { bars: [...own, ...tail], gap: restUpTo < Math.min(feed.from, closeAt), fromFeed: tail.length };
}

/** the feed packets of Dhan's live market feed we read: ticker (2) and quote (4); full (8) carries the same fields */
export function parseFeedQuotes(buf: ArrayBuffer, at: number): { key: string; q: FeedQuote }[] {
  const dv = new DataView(buf);
  const out: { key: string; q: FeedQuote }[] = [];
  let off = 0;
  while (off + 8 <= buf.byteLength) {
    const code = dv.getUint8(off), len = dv.getInt16(off + 1, true), seg = dv.getUint8(off + 3), securityId = String(dv.getInt32(off + 4, true));
    // the segment is part of the key: an index and a stock can share a security id
    const key = feedKey(seg, securityId);
    if (code === 2 && off + 16 <= buf.byteLength) out.push({ key, q: { ltp: paisa(dv.getFloat32(off + 8, true)), ltt: dv.getInt32(off + 12, true), at } });
    else if ((code === 4 && off + 50 <= buf.byteLength) || (code === 8 && off + 62 <= buf.byteLength)) {
      out.push({ key, q: {
        ltp: paisa(dv.getFloat32(off + 8, true)), ltt: dv.getInt32(off + 14, true), volume: dv.getInt32(off + 22, true),
        dayHigh: paisa(dv.getFloat32(off + (code === 4 ? 42 : 54), true)), dayLow: paisa(dv.getFloat32(off + (code === 4 ? 46 : 58), true)), at,
      } });
    }
    const fallback = code === 4 ? 50 : code === 8 ? 162 : code === 2 ? 16 : code === 6 ? 16 : code === 5 ? 12 : 8;
    off += len >= 8 ? len : fallback;
  }
  return out;
}

/** Dhan's feed segment codes: IDX_I 0, NSE_EQ 1 */
export const SEGMENT_CODE: Record<string, number> = { IDX_I: 0, NSE_EQ: 1 };
export const feedKey = (seg: number | string, securityId: string) => `${typeof seg === 'number' ? seg : SEGMENT_CODE[seg] ?? seg}:${securityId}`;

/** float32 prices to the paisa (the feed sends 262.549987 for 262.55) */
export const paisa = (x: number) => Math.round(x * 100) / 100;

/**
 * Feed parity after the session: the feed's minutes against Dhan's own candles for the same minutes. A minute "differs"
 * when its close differs by more than half a tick, or its volume by more than 10% (and 100 shares).
 */
export interface ParityStock { symbol: string; minutes: number; closeOff: number; highLowOff: number; volOff: number; worstClose: number }
export function parityOf(symbol: string, feed: Bar[], rest: Bar[]): ParityStock {
  const byT = new Map(rest.map((b) => [b.t, b]));
  let minutes = 0, closeOff = 0, highLowOff = 0, volOff = 0, worstClose = 0;
  for (const f of feed) {
    const r = byT.get(f.t);
    if (!r) continue;
    minutes++;
    const dc = Math.abs(paisa(f.c) - r.c);
    if (dc > 0.025) closeOff++;
    worstClose = Math.max(worstClose, dc);
    if (Math.abs(paisa(f.h) - r.h) > 0.025 || Math.abs(paisa(f.l) - r.l) > 0.025) highLowOff++;
    if (Math.abs(f.v - r.v) > Math.max(100, 0.1 * r.v)) volOff++;
  }
  return { symbol, minutes, closeOff, highLowOff, volOff, worstClose: paisa(worstClose) };
}
