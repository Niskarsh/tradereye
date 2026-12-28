import { loadSwitches, tradingOff } from '../automation/switches';
import {
  counts, gateBlocks, istNow, loadState, note, orderFor, pick, reconcile, saveState, slotTime, toScaler,
  type DayState, type OrderRec, type ScoreResult, type Settings, type TickLog,
} from './engine';
import { DhanClient } from '../dhan';
import type { LiveModel } from './model';
import { outcomeOf, tooLate } from './outcome';
import { scaler, type ScalerStatus } from './scaler';
import { liveStore } from './store';

/**
 * One 10-minute close, decided and sent: shared by the live-feed engine (lib/algoLive/runner.ts, the fast path, within a
 * second of the close) and the page's tick (app/api/algo-live/tick, the slow REST path, its fallback).
 *
 * Exactly once per close: one close at a time in this server, and a close already in the day's state is never decided
 * again (the page's tick that arrives after the engine's just gets the engine's answer back).
 */

const locks = new Map<string, Promise<unknown>>();
async function once<T>(key: string, f: () => Promise<T>): Promise<T> {
  while (locks.has(key)) await locks.get(key)!.catch(() => undefined);
  const p = f();
  locks.set(key, p);
  try { return await p; } finally { locks.delete(key); }
}

/** the close's tick, if it was already decided (by the engine or a page) */
export async function decidedTick(date: string, k: number): Promise<{ tick: TickLog; state: DayState } | null> {
  const s = await loadState(liveStore, date);
  const t = s.ticks[String(k)];
  return t ? { tick: t, state: s } : null;
}

/** how long after its orders went out a close looks at what became of them: by then their stops and targets are in, so this
 * never competes with them for Dhan's rate limit; the second look only if one had no answer yet */
const SETTLE_MS = [30_000, 90_000];

/** (28 Dec 2026) what Dhan filled, saved with the page closed too: the last close's orders were never looked at again */
function settleLater(token: string, date: string, ids: string[], i = 0): void {
  if (i >= SETTLE_MS.length) return;
  const t = setTimeout(() => {
    void (async () => {
      const [st, trades] = await Promise.all([scaler.status(token), new DhanClient({ token }).trades().catch(() => undefined)]);
      const s = await loadState(liveStore, date); // after the read, so nothing saved meanwhile is lost
      reconcile(s, st, trades);
      await saveState(liveStore, s);
      if (s.orders.some((o) => ids.includes(o.correlationId) && (outcomeOf(o).kind === 'pending' || !trades))) settleLater(token, date, ids, i + 1);
    })().catch(() => settleLater(token, date, ids, i + 1));
  }, SETTLE_MS[i]);
  t.unref?.();
}

export interface CloseInput {
  token: string; settings: Settings; model: LiveModel; date: string; k: number; res: ScoreResult;
  /** the close's time (epoch ms): every order records how long after it it went out */
  closeMs: number; by: 'engine' | 'page';
  /** trading-scaler's view of the orders, when the caller read it just before the close (saves a round trip) */
  status?: ScalerStatus | null; statusError?: string;
}

export async function decideClose(c: CloseInput): Promise<{ tick: TickLog; state: DayState; already: boolean }> {
  const { model, settings, date, k, res } = c;
  return once(`${date}:${k}`, async () => {
    // the state again (a veto or the arm switch may have changed meanwhile), and the close not decided yet
    const s = await loadState(liveStore, date);
    if (s.ticks[String(k)]) return { tick: s.ticks[String(k)], state: s, already: true };
    s.model = { month: model.month, threshold: model.threshold, standAside: model.standAside, createdAt: model.createdAt, version: settings.version, iteration: model.iteration };
    // (TP2) the day's list, ranked at its first close: kept for the rest of the day
    if (res.dayList?.length && !s.dayList?.length) {
      s.dayList = res.dayList; s.dayListAt = Date.now();
      const top = res.dayList.filter((x) => x.inList).sort((a, b) => a.rank! - b.rank!).map((x) => x.symbol);
      note(s, `${slotTime(k)}: day list ranked from daily facts and today's open: ${res.dayList.filter((x) => x.rank !== null).length} stocks, the best ${top.length} may trade (${top.slice(0, 10).join(', ')}${top.length > 10 ? ', ...' : ''})`);
    }
    const trading = k >= model.rules.firstSlot && k <= model.rules.lastSlot && k % 10 === 0;
    if (trading) {
      let st = c.status ?? null, err = c.statusError;
      if (!st && !err) { try { st = await scaler.status(c.token); } catch (e) { err = (e as Error).message; } }
      if (st) reconcile(s, st);
      else note(s, `${slotTime(k)}: could not read the orders from trading-scaler (${err ?? 'no answer'})`);
    }
    const picks = trading ? pick(model, s, res.scored, k) : [];
    const gate = gateBlocks(model, s);
    // (23 Dec 2026) the Automation switches' trading switch (from memory: never waits on S3 at a close)
    const off = tradingOff(await loadSwitches(), date);
    // last, after everything above that waits on something: what counts is when the order would go out
    const late = tooLate(c.closeMs, Date.now());
    let msg: string;
    if (!trading) msg = `shortlist: ${res.scored.filter((x) => x.above).length} above the bar at ${slotTime(k)}${gate ? ` (${gate})` : ''}`;
    else if (model.standAside) msg = 'standing aside this month (no bar made money on the 3 months before)';
    else if (gate) msg = gate;
    else if (!picks.length) msg = s.orders.filter(counts).length >= model.rules.cap ? `the day's ${model.rules.cap} trades are taken` : 'nothing cleared the bar';
    else if (!s.armed) msg = `NOT ARMED: would have shorted ${picks.map((x) => x.symbol).join(', ')}`;
    else if (off) msg = `${off.toUpperCase()}: would have shorted ${picks.map((x) => x.symbol).join(', ')}`;
    else if (late) msg = `${picks.length} pick${picks.length === 1 ? '' : 's'} SKIPPED, ${late}: ${picks.map((x) => x.symbol).join(', ')}`;
    else msg = `shorting ${picks.map((x) => x.symbol).join(', ')}`;
    const log: TickLog = { slot: k, at: Date.now(), scored: res.scored, picked: picks.map((x) => x.symbol), note: msg, missing: res.missing };
    s.ticks[String(k)] = log;
    note(s, `${slotTime(k)}: ${msg}${res.missing.length ? ` (no data for ${res.missing.length})` : ''} · decided ${((Date.now() - c.closeMs) / 1000).toFixed(2)} s after the close (${c.by === 'engine' ? 'live feed' : 'page, Dhan candles'})`);

    if (trading && picks.length && s.armed && !off && !model.standAside && !late) {
      const { riskInr, positionInr } = settings;
      const wide = settings.version === 'wide';
      const recs: OrderRec[] = picks.map((x) => {
        const it = s.list.find((l) => l.symbol === x.symbol)!;
        const o = orderFor(model, x, date, k, it.securityId, riskInr, wide ? positionInr : undefined, it.tick);
        // the wide model sizes by position: its risk is the stop's distance on that many shares
        return { ...o, risk: wide ? Math.round(o.qty * (o.stop - o.price)) : riskInr, sentAt: Date.now(), status: 'SENDING', by: c.by };
      });
      s.orders.push(...recs);
      await saveState(liveStore, s); // written before sending: nothing ever sends the same stock again
      try {
        const sentAt = Date.now();
        for (const o of recs) { o.sentAt = sentAt; o.closeToSendMs = sentAt - c.closeMs; }
        const r = await scaler.place(c.token, recs.map(toScaler));
        for (const o of recs) {
          const p = r.placed.find((x) => x.correlationId === o.correlationId);
          o.orderId = p?.orderId; o.status = p?.error ? 'REJECTED' : (p?.orderStatus ?? 'UNKNOWN'); o.error = p?.error;
          note(s, `${o.symbol}: short ${o.qty}${wide ? ` (~₹${Math.round(o.qty * o.price).toLocaleString('en-IN')} position)` : ''} (₹${o.risk} risk) at ${o.limit ?? 'market'} or better, stop ${o.stop}, target ${o.target}, sent ${((o.closeToSendMs ?? 0) / 1000).toFixed(2)} s after the close -> ${o.status}${o.error ? ` (${o.error})` : ''}`);
        }
      } catch (e) {
        // unknown whether Dhan got it: trading-scaler refuses the same order id twice, and the next status read settles it
        for (const o of recs) { o.status = 'UNKNOWN'; o.error = (e as Error).message; }
        note(s, `sending failed: ${(e as Error).message}`);
      }
      settleLater(c.token, date, recs.map((o) => o.correlationId));
    }
    await saveState(liveStore, s);
    return { tick: log, state: s, already: false };
  });
}

/** for the page and the engine: the IST minute of slot k's close, as epoch ms */
export function closeMsOf(date: string, k: number): number {
  return Date.parse(`${date}T00:00:00Z`) - 19800_000 + (555 + k) * 60_000;
}
export { istNow };
