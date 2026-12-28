import test from 'node:test';
import assert from 'node:assert/strict';
import { counts, fillsFromJournal, reconcile, type DayState, type OrderRec } from '../lib/algoLive/engine';
import type { ScalerStatus } from '../lib/algoLive/scaler';
import { filledOf, outcomeOf } from '../lib/algoLive/outcome';
import { gapOf, gapTotals, judge } from '../lib/algoLive/meVsAlgo';
import { journalOf, journalTrades, liveOrders } from '../lib/algoLive/fills';
import type { Candles } from '../lib/dhan';
import type { Store } from '../lib/setups/store';
import type { SheetsClient } from '../lib/sheetsApi';

const D = '2026-12-28';
const sec = (t: string) => Date.parse(`${D}T${t}:00Z`) / 1000 - 19800;
const rec = (o: Partial<OrderRec> = {}): OrderRec => ({ symbol: 'ABC', securityId: '1', slot: 30, pred: 0.1, price: 300, adr: 8, qty: 50, stop: 304, target: 292, limit: 299.2, correlationId: 'c', sentAt: sec('09:45') * 1000 + 900, status: 'TRANSIT', ...o });
const day = (orders: OrderRec[]) => ({ v: 1, date: D, list: [], prepared: [], vetoes: [], armed: true, ticks: {}, orders, log: [] }) as DayState;
const says = (orderStatus: string, filledQty: number, avgPrice = 0) => ({ orders: [{ orderId: '9', correlationId: 'c', symbol: 'ABC', orderStatus, qty: 50, filledQty, avgPrice, legs: [] }], positions: [], maxPerDay: 4 }) as ScalerStatus;
const candles = (path: [string, number, number][]): Candles => ({ t: path.map((p) => sec(p[0])), o: path.map((p) => p[1]), h: path.map((p) => p[1]), l: path.map((p) => p[2]), c: path.map((p) => (p[1] + p[2]) / 2), v: path.map(() => 1) });

test('a part fill keeps both counts, takes its place, and is told in the log once', () => {
  const s = day([rec()]);
  reconcile(s, says('CANCELLED', 10, 299.3), []); reconcile(s, says('CANCELLED', 10, 299.3), []);
  const o = s.orders[0];
  assert.deepEqual([o.status, o.qty, o.filledQty, counts(o)], ['TRADED', 50, 10, true]);
  assert.equal(s.log.length, 1);
  assert.match(s.log[0].msg, /ABC: Part filled: 10 of 50 shares \(20%\).*₹299\.20 or higher.*10% of its usual daily range/);
});

test('a miss (cancelled or expired) is no trade, gives its place back and says why', () => {
  for (const st of ['CANCELLED', 'EXPIRED']) {
    const s = day([rec()]);
    reconcile(s, says(st, 0));
    assert.equal(s.log.length, 0, 'not said before the trade list was read');
    reconcile(s, says(st, 0), []);
    assert.deepEqual([s.orders[0].status, counts(s.orders[0]), outcomeOf(s.orders[0]).kind], ['CANCELLED', false, 'missed']);
    assert.match(s.log[0].msg, /Not filled.*You did not cancel it/);
  }
});

test('full, waiting and rejected are not told as misses; an order without a limit claims nothing about no-chase', () => {
  const s = day([rec()]);
  reconcile(s, says('TRADED', 50, 299.9), []);
  assert.deepEqual([outcomeOf(s.orders[0]).kind, s.log.length], ['full', 0]);
  assert.equal(outcomeOf(rec()).kind, 'pending');
  assert.equal(outcomeOf(rec({ status: 'PART_TRADED', filledQty: 5 })).kind, 'pending');
  assert.equal(outcomeOf(rec({ status: 'REJECTED', error: 'margin' })).kind, 'rejected');
  assert.doesNotMatch(outcomeOf(rec({ status: 'CANCELLED', limit: undefined })).text, /no-chase/);
});

test('the journal position wins when it is smaller', () => {
  assert.deepEqual([filledOf(rec(), 10), filledOf(rec(), 80), filledOf(rec()), filledOf(rec({ filledQty: 20 }), 10)], [10, 50, 50, 10]);
});

test('Me vs Algo counts a part fill at the shares that filled', () => {
  const c = candles([['09:45', 300, 299], ['10:00', 304.5, 300]]);
  const full = judge(D, rec({ status: 'TRADED', avgPrice: 300 }), undefined, c, true)!;
  const part = judge(D, rec({ status: 'TRADED', avgPrice: 300, filledQty: 10 }), undefined, c, true)!;
  assert.deepEqual([part.qty, part.askedQty], [10, 50]);
  assert.ok(Math.abs(part.planInr! * 5 - full.planInr!) <= 3, `${part.planInr} vs ${full.planInr}`);
  assert.ok(Math.abs(part.planR! - full.planR!) <= 0.02); // the same R at any size (rupees are rounded)
});

test('what the missed shares would have made: a stop saved, a target lost', () => {
  const lost = gapOf(D, rec({ status: 'CANCELLED' }), 0, 299.95, candles([['09:45', 299, 298], ['10:10', 304.2, 300]]), true)!;
  assert.deepEqual([lost.kind, lost.outcome, lost.low, lost.high], ['missed', 'STOP', 298, 299]);
  assert.ok(lost.inr! < -200);
  const won = gapOf(D, rec({ status: 'TRADED', filledQty: 10 }), 10, 299.3, candles([['09:45', 299.5, 298], ['10:10', 296, 291]]), true)!;
  assert.equal(won.kind, 'part');
  assert.ok(won.inr! > 40 * 7.3 - 30 && won.inr! < 40 * 7.3);
  assert.equal(gapOf(D, rec(), 50, 300, undefined, true), undefined);
  const open = gapOf(D, rec({ status: 'CANCELLED' }), 0, 299.95, candles([['09:45', 299, 298]]), false)!;
  assert.equal(open.inr, null);
  assert.deepEqual(gapTotals([lost, won, open]), { missed: 2, part: 1, judged: 2, winners: 1, losers: 1, inr: lost.inr! + won.inr! });
});

test('misses are listed apart from the filled orders', async () => {
  const st = day([rec({ status: 'CANCELLED' }), rec({ symbol: 'DEF', correlationId: 'd', status: 'TRADED', filledQty: 10 }), rec({ symbol: 'GHI', correlationId: 'g', status: 'REJECTED' })]);
  const store = { get: async (k: string) => (k === `setups/live/${D}/state.json` ? Buffer.from(JSON.stringify(st)) : undefined), put: async () => undefined } as unknown as Store;
  const sheets = { listTabs: async () => [] } as unknown as SheetsClient;
  const r = await liveOrders(store, sheets, D);
  assert.deepEqual([r.orders.map((x) => x.o.symbol), r.missed.map((x) => x.o.symbol)], [['DEF'], ['ABC']]);
});

test('28 Dec, IDEAFORGE: Dhan\'s order list says filled in full, its trade list 2 of 8: the trades win, and stay', () => {
  const s = day([rec({ symbol: 'IDEAFORGE', qty: 8, price: 857.9, limit: 853, adr: 49, stop: 882.5, target: 808.75 })]);
  const full = { orders: [{ orderId: '9', correlationId: 'c', symbol: 'IDEAFORGE', orderStatus: 'TRADED', qty: 8, filledQty: 8, avgPrice: 853, legs: [] }], positions: [], maxPerDay: 4 } as ScalerStatus;
  // the buy that closed it is another order: never counted
  reconcile(s, full, [{ orderId: 9, tradedQuantity: 1, tradedPrice: 853 }, { orderId: '9', tradedQuantity: '1', tradedPrice: 853.1 }, { orderId: '12', tradedQuantity: 2, tradedPrice: 831.5 }]);
  const o = s.orders[0], x = outcomeOf(o);
  assert.deepEqual([o.filledQty, o.qty, o.avgPrice, x.kind, x.label], [2, 8, 853.05, 'part', 'Part filled 25%']);
  assert.match(s.log[0].msg, /2 of 8 shares.*other 6 found no buyer at ₹853\.00 or higher/);
  reconcile(s, full); // the next close, without the trade list
  assert.deepEqual([s.orders[0].filledQty, s.orders[0].status, s.log.length], [2, 'TRADED', 1]);
});

test('a part fill the order list calls cancelled with nothing filled is still a trade', () => {
  const s = day([rec()]);
  reconcile(s, says('CANCELLED', 0), [{ orderId: '9', tradedQuantity: 10, tradedPrice: 299.3 }]);
  assert.deepEqual([outcomeOf(s.orders[0]).kind, counts(s.orders[0])], ['part', true]);
});

test('the trade list comes back empty in the evening: the journal corrects 8 to 2, once, and nothing else', () => {
  const at = { limit: 853, price: 857.9, adr: 49, stop: 882.5, target: 808.75 };
  const s = day([rec({ ...at, symbol: 'IDEAFORGE', qty: 8, status: 'TRADED', filledQty: 8, orderId: '9' }), rec({ symbol: 'KROSS', correlationId: 'k', qty: 29, status: 'TRADED', filledQty: 29 })]);
  reconcile(s, { orders: [], positions: [], maxPerDay: 4 } as unknown as ScalerStatus, []);
  const H = ['TradeGroupId', 'Date (IST)', 'Time (IST)', 'Symbol', 'Direction', 'OrderType', 'Qty', 'Price'];
  const j = journalTrades(H, [['a', D, '09:46:54', 'IDEAFORGE', 'SHORT', 'SELL', '2', '853'], ['a', D, '13:21:39', 'IDEAFORGE', 'SHORT', 'BUY', '2', '831.5'], ['b', D, '09:46:54', 'KROSS', 'SHORT', 'SELL', '29', '255.92']].map((cells) => ({ cells })));
  const held = (o: OrderRec) => journalOf(D, o, j)?.peakQty;
  assert.deepEqual(fillsFromJournal(s, held), ['IDEAFORGE']);
  assert.deepEqual(s.orders.map((o) => [outcomeOf(o).filled, o.qty]), [[2, 8], [29, 29]]);
  assert.match(s.log[0].msg, /2 of 8 shares/);
  assert.deepEqual([fillsFromJournal(s, held), s.log.length], [[], 1]);
});

test('executions without a matching order id are found by stock, side and time', () => {
  const s = day([rec({ orderId: 'x' })]);
  const row = (o: object) => ({ securityId: 1, transactionType: 'SELL', tradedQuantity: 10, tradedPrice: 299.3, exchangeTime: `${D} 09:45:02`, orderId: 'other', ...o });
  reconcile(s, says('TRADED', 50, 299.3), [row({ exchangeTime: `${D} 11:00:00` }), row({ transactionType: 'BUY' }), row({ securityId: 2 })]);
  assert.equal(s.orders[0].fromTrades, undefined);
  reconcile(s, { ...says('TRADED', 50, 299.3), orders: [] }, [row({})]);
  assert.deepEqual([s.orders[0].filledQty, s.orders[0].fromTrades], [10, true]);
});
