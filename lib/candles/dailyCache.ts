import type { Candles } from '../dhan';
import { getJson, putJson, type Store } from '../setups/store';

/**
 * Daily candles kept in S3 for the Algo Lab iterations, so each run asks Dhan only for the days since the last run.
 *
 *   candles/daily-full/<SEGMENT>_<securityId>.json.gz   { v, from, to, c: Candles }   every daily candle from `from` up to `to`
 *
 * `to` is the last IST date that was asked of Dhan (not the last candle: a holiday or a stock not trading has no candle). A
 * read that wants an earlier start than the file has fetches the whole range again; a read past `to` fetches only the gap.
 * The last two days are always asked again, since a candle fetched during a session is not that day's final candle.
 * Dhan's daily candles are not adjusted for splits and bonuses, and neither is this file: the jobs even them out themselves.
 */
export interface DailyFile { v: 1; from: string; to: string; c: Candles }

const DAY = 86400_000, IST = 19800_000;
const dateOf = (sec: number) => new Date(sec * 1000 + IST).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const REFETCH_DAYS = 2;

export const dailyCacheKey = (securityId: string, segment = 'NSE_EQ') => `candles/daily-full/${segment}_${securityId}.json.gz`;

/** candles on or after `from` (IST dates) */
function since(c: Candles, from: string): Candles {
  const out: Candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < c.t.length; i++) {
    if (dateOf(c.t[i]) < from) continue;
    out.t.push(c.t[i]); out.o.push(c.o[i]); out.h.push(c.h[i]); out.l.push(c.l[i]); out.c.push(c.c[i]); out.v.push(c.v[i]);
  }
  return out;
}

/** old candles before `cut` plus the new ones; one candle a date (the new one wins) */
export function mergeDaily(old: Candles, fresh: Candles, cut: string): Candles {
  const out: Candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  const push = (c: Candles, i: number) => { out.t.push(c.t[i]); out.o.push(c.o[i]); out.h.push(c.h[i]); out.l.push(c.l[i]); out.c.push(c.c[i]); out.v.push(c.v[i]); };
  for (let i = 0; i < old.t.length; i++) if (dateOf(old.t[i]) < cut) push(old, i);
  const seen = new Set(out.t.map(dateOf));
  const idx = fresh.t.map((_, i) => i).sort((a, b) => fresh.t[a] - fresh.t[b]);
  for (const i of idx) { const d = dateOf(fresh.t[i]); if (!seen.has(d)) { seen.add(d); push(fresh, i); } }
  return out;
}

/**
 * Daily candles from `from` to `to` (IST dates, inclusive) for one instrument: the S3 copy, topped up with only what is
 * missing. `fetchRange(a, b)` asks Dhan for [a, b] and returns the candles inside that range (the caller keeps its own
 * piece checks; `partial` = some piece was refused, so the result is used but never saved). Returns the candles and how
 * many Dhan ranges were asked (0 = served from S3 alone).
 */
export async function cachedDaily(store: Store, securityId: string, segment: string, from: string, to: string,
  fetchRange: (a: string, b: string) => Promise<{ c: Candles; partial: boolean }>): Promise<{ c: Candles; fetched: number }> {
  const key = dailyCacheKey(securityId, segment);
  const file = await getJson<DailyFile>(store, key).catch(() => undefined);
  if (file && file.v === 1 && file.from <= from && file.to >= to) return { c: since(file.c, from), fetched: 0 };
  let c: Candles, start = from, partial = false;
  if (file && file.v === 1 && file.from <= from) {
    // only the gap since the file's end (and its last days again: they may have been fetched mid-session)
    const a = addDays(file.to, -REFETCH_DAYS);
    const fresh = await fetchRange(a, to);
    partial = fresh.partial;
    c = mergeDaily(file.c, fresh.c, a);
    start = file.from;
  } else {
    const fresh = await fetchRange(from, to);
    partial = fresh.partial;
    c = mergeDaily({ t: [], o: [], h: [], l: [], c: [], v: [] }, fresh.c, from);
  }
  if (c.t.length && !partial) await putJson(store, key, { v: 1, from: start, to, c } satisfies DailyFile).catch(() => undefined); // a failed write only costs a refetch next time
  return { c: since(c, from), fetched: 1 };
}
