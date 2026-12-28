import type { OrderRec } from './engine';

/**
 * What became of an Algo Live entry, in plain words (28 Dec 2026: one entry filled 20% and one not at all, and nothing
 * on the page said so or why). Pure: safe to import in the browser.
 *
 * The entry is a LIMIT, immediate-or-cancel (NO_CHASE_ADR in engine.ts): whatever finds no buyer at the limit or higher
 * at once is cancelled. So "cancelled" on an entry is the no-chase rule at work, not a fault and not something he did.
 */
export type OutcomeKind = 'full' | 'part' | 'missed' | 'rejected' | 'pending';
export interface Outcome { kind: OutcomeKind; asked: number; filled: number; label: string; text: string }
type Rec = Pick<OrderRec, 'symbol' | 'qty' | 'price' | 'adr' | 'status'> & Partial<Pick<OrderRec, 'filledQty' | 'limit' | 'error' | 'avgPrice'>>;

const OVER = /CANCEL|EXPIRE/i;

/**
 * The shares an order really filled: what was read from Dhan, or the journal's biggest position in that trade when that
 * is smaller (it is made from the executions; Dhan's order list can say "filled" for a part fill). Neither: the whole order.
 */
export function filledOf(o: Pick<OrderRec, 'qty' | 'filledQty'>, journalQty?: number): number {
  return Math.min(o.qty, o.filledQty || o.qty, journalQty || o.qty);
}

export function outcomeOf(o: Rec): Outcome {
  const asked = o.qty, at = `₹${o.limit?.toFixed(2)} or higher`;
  const under = o.limit && o.adr > 0 && o.price > o.limit
    ? ` (₹${(o.price - o.limit).toFixed(2)} under the ₹${o.price.toFixed(2)} close, ${Math.round((100 * (o.price - o.limit)) / o.adr)}% of its usual daily range)` : '';
  if (/REJECT|ERROR|NOT_SENT/i.test(o.status)) return { kind: 'rejected', asked, filled: 0, label: 'Rejected', text: `Rejected${o.error ? `: ${o.error}` : ''}. No trade.` };
  // an order without a no-chase limit (before 8 Dec 2026) could be cancelled for other reasons: say only what is known
  if (OVER.test(o.status) && !o.filledQty && !o.limit) return { kind: 'missed', asked, filled: 0, label: 'Not filled', text: `Cancelled with none of its ${asked} shares filled. No trade.` };
  if (OVER.test(o.status) && !o.filledQty) {
    return { kind: 'missed', asked, filled: 0, label: 'Not filled',
      text: `Not filled: no buyer at ${at}${under} at that moment, so the app's no-chase rule cancelled all ${asked} shares. You did not cancel it. No trade, no loss, and its place went back to the day.` };
  }
  if (o.status !== 'TRADED' && !OVER.test(o.status)) return { kind: 'pending', asked, filled: o.filledQty ?? 0, label: o.status, text: 'Waiting for Dhan\'s answer.' };
  const filled = filledOf(o);
  if (filled < asked) {
    return { kind: 'part', asked, filled, label: `Part filled ${Math.round((100 * filled) / asked)}%`,
      text: !o.limit ? `Part filled: ${filled} of ${asked} shares (${Math.round((100 * filled) / asked)}%). The rest was cancelled.` : `Part filled: ${filled} of ${asked} shares (${Math.round((100 * filled) / asked)}%). The other ${asked - filled} found no buyer at ${at}${under} at that moment, so the app's no-chase rule cancelled them. You did not cancel them.` };
  }
  return { kind: 'full', asked, filled, label: 'Filled', text: `Filled in full: ${asked} shares.` };
}

/**
 * An order is sent only if its close was at most this many seconds ago: the backtest enters at the close, and on 28 Dec 2026
 * orders sent 114 s late were a different trade (it was 4 minutes before). A normal close takes about a second; 30 s leaves
 * room to fetch about 100 stocks after a short feed drop. A judgement, not a tested number: the log keeps how late each went.
 */
export const MAX_LATE_S = 30;
/** "114 s late (limit 30 s)" when a close is too old to trade, else null */
export function tooLate(closeMs: number, now: number): string | null {
  const late = (now - closeMs) / 1000;
  return late > MAX_LATE_S ? `${Math.round(late)} s late (limit ${MAX_LATE_S} s)` : null;
}
