import type { Candles } from '../dhan';
import { colLetter, rowToObject, type SheetsClient } from '../sheetsApi';
import type { Direction } from './types';
import { monthSheetTitle, normDate, normTime, parseIst } from './time';

/**
 * (28 Dec 2026) Tags a day's journal trades momentum or reversal from the chart and the entry. The definition is the
 * co-pilot's own (lib/copilot/features.ts SetupByMove): today's move, from the open to his entry, in % of the stock's
 * usual daily range (10 days). With it = momentum, against it = reversal; 10% or less either way is flat.
 *
 * Flat at the entry: the bigger of the day's two swings from the open so far decides (a stock that ran up and came all the
 * way back is a reversal for a short). Neither swing big enough, or both about the same: left blank, with the reason.
 *
 * Only candles that had closed before the entry are used. No Claude. A tag that is already there is never changed: the
 * answer says where the app would have tagged it differently.
 */
export type SetupTag = 'momentum' | 'reversal';
export const FLAT_PCT = 10, SWING_PCT = 25, SWING_LEAD_PCT = 10;
export interface Judged { tag: SetupTag | null; why: string }

const pct = (x: number) => `${Math.abs(Math.round(x))}%`;

export function judgeSetup(p: { direction: Direction; entryMs: number; entry: number; day: Candles; adr: number }): Judged {
  const { direction, entryMs, entry, day, adr } = p;
  const sign = direction === 'LONG' ? 1 : -1, trade = direction === 'LONG' ? 'long' : 'short';
  const cut = Math.floor(entryMs / 60_000) * 60;
  const i = day.t.flatMap((t, k) => (t < cut ? [k] : []));
  if (!(adr > 0)) return { tag: null, why: 'its usual daily range is not known' };
  if (!i.length) return { tag: null, why: 'no closed candle before the entry' };
  const open = day.o[i[0]], move = ((entry - open) / adr) * 100;
  if (Math.abs(move) >= FLAT_PCT) {
    const tag = move * sign > 0 ? 'momentum' : 'reversal';
    return { tag, why: `${move > 0 ? 'up' : 'down'} ${pct(move)} of its usual daily range from the open, and you went ${trade}` };
  }
  const up = ((Math.max(entry, ...i.map((k) => day.h[k])) - open) / adr) * 100, down = ((open - Math.min(entry, ...i.map((k) => day.l[k]))) / adr) * 100;
  if (Math.max(up, down) < SWING_PCT || Math.abs(up - down) < SWING_LEAD_PCT) return { tag: null, why: `flat at your entry (${pct(move)} from the open), with no clear swing before it: tag it yourself` };
  const ranUp = up > down;
  return { tag: ranUp === (sign > 0) ? 'momentum' : 'reversal', why: `ran ${ranUp ? 'up' : 'down'} ${pct(ranUp ? up : down)} of its usual daily range, was back near the open, and you went ${trade}` };
}

/** the usual daily range on `date`: the average of the 10 sessions before it */
export function usualRange(daily: Candles, date: string): number {
  const before = daily.t.flatMap((t, k) => (new Date(t * 1000 + 19_800_000).toISOString().slice(0, 10) < date ? [k] : [])).slice(-10);
  return before.length < 10 ? 0 : before.reduce((a, k) => a + daily.h[k] - daily.l[k], 0) / 10;
}

export interface TagResult {
  date: string;
  tagged: { groupId: string; symbol: string; tag: SetupTag; why: string }[];
  /** already tagged: `app` is what the chart says (null: it cannot tell) */
  kept: { groupId: string; symbol: string; tag: string; app: SetupTag | null; why: string }[];
  left: { groupId: string; symbol: string; why: string }[];
}
export interface TagDeps {
  sheets: Pick<SheetsClient, 'ensureTab' | 'readAll' | 'updateRanges' | 'listTabs'>;
  /** the day's 1-minute candles and the daily ones (lib/candles/store.ts: saved ones first) */
  candles: (symbol: string, date: string, securityId?: string) => Promise<{ day: Candles; daily: Candles }>;
}

export async function tagDay(deps: TagDeps, date: string): Promise<TagResult> {
  const out: TagResult = { date, tagged: [], kept: [], left: [] };
  const tab = monthSheetTitle(date);
  if (!(await deps.sheets.listTabs(true)).some((t) => t.title === tab)) return out; // no trades that month
  const { headers } = await deps.sheets.ensureTab(tab, ['Setup']);
  const { rows } = await deps.sheets.readAll(tab);
  const col = headers.indexOf('Setup');
  const groups = new Map<string, { rowNumber: number; o: Record<string, string> }[]>();
  for (const r of rows) {
    const o = rowToObject(headers, r.cells), id = (o.TradeGroupId ?? '').trim();
    if (!id || !o.Symbol || normDate(o['Date (IST)']) !== date) continue;
    groups.set(id, [...(groups.get(id) ?? []), { rowNumber: r.rowNumber, o }]);
  }
  const updates: { range: string; values: string[][] }[] = [];
  for (const [groupId, rs] of groups) {
    const symbol = rs[0].o.Symbol.trim().toUpperCase();
    const have = rs.map((r) => String(r.o.Setup ?? '').trim().toLowerCase()).find(Boolean) ?? '';
    let j: Judged;
    try {
      // the first fill is the entry, and its side the direction (the Direction column can be wrong)
      const fills = rs.map((r) => ({ ts: parseIst(`${date} ${normTime(r.o['Time (IST)'])}`), side: String(r.o.OrderType).trim().toUpperCase(), price: Number(String(r.o.Price).replace(/,/g, '')) }))
        .filter((f) => Number.isFinite(f.ts) && f.price > 0).sort((a, b) => a.ts - b.ts);
      if (!fills.length) throw new Error('no time or price on its rows');
      const { day, daily } = await deps.candles(symbol, date, rs[0].o.SecurityId?.trim() || undefined);
      j = judgeSetup({ direction: fills[0].side === 'SELL' ? 'SHORT' : 'LONG', entryMs: fills[0].ts, entry: fills[0].price, day, adr: usualRange(daily, date) });
    } catch (e) { j = { tag: null, why: (e as Error).message }; }
    if (have) out.kept.push({ groupId, symbol, tag: have, app: j.tag, why: j.why });
    else if (!j.tag) out.left.push({ groupId, symbol, why: j.why });
    else {
      out.tagged.push({ groupId, symbol, tag: j.tag, why: j.why });
      for (const r of rs) updates.push({ range: `'${tab}'!${colLetter(col)}${r.rowNumber}`, values: [[j.tag]] });
    }
  }
  if (updates.length) await deps.sheets.updateRanges(updates, true);
  return out;
}

/** one line for the log, the page and the switches card */
export function tagSummary(r: TagResult): string {
  const n = r.tagged.length + r.kept.length + r.left.length;
  if (!n) return 'no trades in the journal that day';
  const bits: string[] = [];
  if (r.tagged.length) bits.push(`tagged ${r.tagged.map((x) => `${x.symbol} ${x.tag}`).join(', ')}`);
  if (r.kept.length) bits.push(`${r.kept.length} already tagged, left as ${r.kept.length === 1 ? 'it is' : 'they are'}`);
  const off = r.kept.filter((x) => x.app && x.app !== x.tag);
  if (off.length) bits.push(`the chart reads differently on ${off.map((x) => `${x.symbol} (${x.app})`).join(', ')}`);
  if (r.left.length) bits.push(`not tagged: ${r.left.map((x) => `${x.symbol} (${x.why})`).join('; ')}`);
  return bits.join(' · ');
}
