import test from 'node:test';
import assert from 'node:assert/strict';
import { decideClose } from '../lib/algoLive/close';
import { counts, type DayState, type ScoreResult, type Settings } from '../lib/algoLive/engine';
import type { LiveModel } from '../lib/algoLive/model';
import { tooLate } from '../lib/algoLive/outcome';
import { scaler } from '../lib/algoLive/scaler';
import { liveStore } from '../lib/algoLive/store';

const D = '2026-12-28', KEY = `setups/live/${D}/state.json`, SYMS = ['IDEAFORGE', 'BORORENEW', 'BONFIG', 'KROSS'];
const model = { month: '2026-12', threshold: 0.05, standAside: false, rules: { cap: 4, firstSlot: 20, lastSlot: 100, riskInr: 200, stopAdr: 0.5, targetAdr: 1 } } as unknown as LiveModel;
const day = (): DayState => ({ v: 1, date: D, list: SYMS.map((symbol, i) => ({ symbol, securityId: String(i + 1) })), prepared: [], vetoes: [], armed: true, ticks: {}, orders: [], log: [] }) as unknown as DayState;
const res = { scored: SYMS.map((symbol, i) => ({ symbol, pred: 0.2 - i / 100, price: 300, adr: 9, above: true })), missing: [], facts: new Map(), preps: new Map() } as unknown as ScoreResult;

/** one 09:35 close, `lateS` seconds after it, with the store and trading-scaler stood in for */
async function close(lateS: number, k = 20, st = day()) {
  const files = new Map<string, Uint8Array>([[KEY, Buffer.from(JSON.stringify(st))]]), sent: string[] = [];
  liveStore.get = async (key) => files.get(key);
  liveStore.put = async (key, b) => { files.set(key, b as Uint8Array); };
  scaler.place = (async (_t: string, orders: { symbol: string; correlationId: string }[]) => { sent.push(...orders.map((o) => o.symbol)); return { placed: orders.map((o) => ({ correlationId: o.correlationId, orderId: '1', orderStatus: 'TRANSIT' })) }; }) as never;
  const r = await decideClose({ token: 't', settings: { version: 'w', riskInr: 200 } as unknown as Settings, model, date: D, k, res, closeMs: Date.now() - lateS * 1000, by: 'engine', status: { orders: [], positions: [], maxPerDay: 4 } as never });
  return { sent, state: JSON.parse(Buffer.from(files.get(KEY)!).toString()) as DayState, note: r.tick.note };
}

test('on time, and after a short feed hiccup: all four go out', async () => {
  for (const s of [0.6, 25]) assert.deepEqual((await close(s)).sent, SYMS, `${s} s`);
});

test('28 Dec: 114 s late sends nothing, says so, and takes no place in the day', async () => {
  const r = await close(114.3);
  assert.deepEqual([r.sent, r.state.orders.filter(counts).length], [[], 0]);
  assert.equal(r.note, '4 picks SKIPPED, 114 s late (limit 30 s): IDEAFORGE, BORORENEW, BONFIG, KROSS');
  assert.ok(r.state.log.some((l) => l.msg.includes('4 picks SKIPPED, 114 s late')));
  // the same stocks may still be taken at a later close that is on time
  assert.deepEqual((await close(0.6, 30, r.state)).sent, SYMS);
});

test('the limit is 30 seconds, to the second', () => {
  assert.deepEqual([tooLate(0, 30_000), tooLate(0, 31_000)], [null, '31 s late (limit 30 s)']);
});
