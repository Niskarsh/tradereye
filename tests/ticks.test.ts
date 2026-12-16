import test from 'node:test';
import assert from 'node:assert/strict';
import { candidates, orderFor, reconcile, screen, toScaler, universeOf, type DayState, type Scored } from '../lib/algoLive/engine';
import { protectLevels, tradePlan } from '../lib/algoLive/levels';
import type { LiveModel } from '../lib/algoLive/model';
import type { ScalerStatus } from '../lib/algoLive/scaler';
import { monthEndClose, parseTicks, savedTick, saveTicks, tickFor, tickOfClose } from '../lib/algoLive/ticks';
import type { Candles, DhanClient } from '../lib/dhan';
import { onTick, TICK } from '../lib/study/mine';

/** 16 Dec 2026: KANOHAR at ~₹935 was still on a 0.10 tick (it closed November at 1,013.30): 935.35 was rejected. */

const on = (v: number, t: number) => Math.round(v * 100) % Math.round(t * 100) === 0;
const tp2 = { rules: { firstSlot: 20, lastSlot: 100, cap: 4, stopAdr: 0.5, targetAdr: 1, exitSlot: 360, riskInr: 300 } } as unknown as LiveModel;
const kanohar: Scored = { symbol: 'KANOHAR', pred: 0.3, price: 938.8, adr: 34.95, above: true };
const day = (d: string) => Date.parse(`${d}T00:00:00+05:30`) / 1000;
const candles = (rows: [string, number][], v = 4e6): Candles => ({ t: rows.map((r) => day(r[0])), o: rows.map((r) => r[1]), h: rows.map((r) => r[1]), l: rows.map((r) => r[1]), c: rows.map((r) => r[1]), v: rows.map(() => v) });
const november: [string, number][] = [['2026-11-16', 1030], ['2026-11-17', 1031], ['2026-11-18', 1040], ['2026-11-19', 1052.7], ['2026-11-20', 1040], ['2026-11-25', 1010], ['2026-11-26', 992.2], ['2026-11-27', 1028], ['2026-11-30', 1013.3]];
const december: [string, number][] = [['2026-12-01', 1004], ['2026-12-14', 960], ['2026-12-15', 948]];

const CSV = `SEM_EXM_EXCH_ID,SEM_SEGMENT,SEM_SMST_SECURITY_ID,SEM_INSTRUMENT_NAME,SEM_EXPIRY_CODE,SEM_TRADING_SYMBOL,SEM_LOT_UNITS,SEM_CUSTOM_SYMBOL,SEM_EXPIRY_DATE,SEM_STRIKE_PRICE,SEM_OPTION_TYPE,SEM_TICK_SIZE,SEM_EXPIRY_FLAG,SEM_EXCH_INSTRUMENT_TYPE,SEM_SERIES,SM_SYMBOL_NAME
NSE,E,7,EQUITY,0,KANOHAR,1.0,Kanohar Electricals,,,,10.0000,NA,ES,EQ,"KANOHAR, ELECTRICALS LTD"
NSE,E,3045,EQUITY,0,SBIN,1.0,State Bank,,,,5.0000,NA,ES,EQ,SBI
NSE,E,14366,EQUITY,0,IDEA,1.0,"Vodafone, Idea",,,,1.0000,NA,ES,EQ,VI
NSE,E,9,EQUITY,0,ODD,1.0,Odd,,,,7.0000,NA,ES,EQ,ODD
BSE,E,500,EQUITY,0,KANOHAR,1.0,Kanohar,,,,10.0000,NA,ES,A,K
NSE,D,600,FUTSTK,0,KANOHAR-FUT,1.0,Kanohar,,,,10.0000,M,FUT,,NSE`;

test('the order that was rejected, priced on its own tick', () => {
  const was = orderFor(tp2, kanohar, '2026-12-16', 20, '7', 300);
  assert.equal(was.limit, 935.35, 'what was sent on 16 Dec');
  assert.equal(was.target, 903.85);
  const o = orderFor(tp2, kanohar, '2026-12-16', 20, '7', 300, undefined, 0.1);
  assert.equal(o.limit, 935.4); assert.equal(o.stop, 956.3); assert.equal(o.target, 903.8);
  for (const v of [o.limit!, o.stop, o.target]) assert.ok(on(v, 0.1));
  assert.ok(o.limit! >= 938.8 - 3.495, 'still never lower than the no-chase rule');
  assert.ok(o.qty * (o.stop - (938.8 - 0.1)) <= 300, 'still inside the ₹300 risk');
  const s = toScaler({ ...o, sentAt: 0, status: 'X' });
  assert.equal(s.tick, 0.1); assert.equal(s.limitPrice, 935.4);
  const l = protectLevels({ ...o, avgPrice: 938.5 }, 5e6);
  assert.ok(on(l.at90, 0.1) && on(l.moveStop, 0.1));
  assert.ok(on(tradePlan({ dir: -1, entry: 938.5, qty: 11, avgVol: 5e6, tick: 0.1 }).moveStop, 0.1));
});

test('a 0.05 stock: the order and what is sent are exactly as before, with nothing added', () => {
  for (let i = 0; i < 2000; i++) {
    const x: Scored = { symbol: 'X', pred: 0.2, price: Math.round((250 + i * 0.3735) * 20) / 20, adr: 5 + (i % 37) * 0.83, above: true };
    const o = orderFor(tp2, x, '2026-12-16', 20, '1', 300);
    assert.deepEqual(orderFor(tp2, x, '2026-12-16', 20, '1', 300, undefined, TICK), o);
    assert.ok(!('tick' in o) && !('tick' in toScaler({ ...o, sentAt: 0, status: 'X' })));
    const t = (x.price! + 0.5 * x.adr!) / 0.05;
    assert.equal(o.stop, Math.round(Math.ceil(t - 1e-9) * 0.05 * 100) / 100);
    assert.equal(onTick(x.price!, -1), onTick(x.price!, -1, 0.05));
  }
});

test('the tick comes from the month-end close, not today\'s price', () => {
  const d = candles([...november, ...december]);
  assert.equal(monthEndClose(d, '2026-12-16'), 1013.3);
  assert.equal(tickFor(undefined, d, '2026-12-16'), 0.1, 'even when Dhan\'s list is missing or behind');
  assert.equal(tickFor(0.1, d, '2026-12-16'), 0.1);
  assert.equal(tickFor(undefined, d, '2027-01-04'), 0.05, 'January: December closed under 1,000');
  assert.equal(tickFor(0.1, candles([['2026-12-10', 900]]), '2026-12-16'), 0.1, 'listed this month: Dhan\'s');
  assert.equal(tickFor(undefined, candles([]), '2026-12-16'), 0.05);
  assert.equal(tickFor(0.01, candles([['2026-11-30', 240]]), '2026-12-16'), 0.05, 'never finer than before');
  assert.deepEqual([249.99, 250, 1000, 1000.05, 5000, 5000.5, 10001, 20001].map(tickOfClose), [0.01, 0.05, 0.05, 0.1, 0.1, 0.5, 1, 5]);
});

test('Dhan\'s instrument list: paise to rupees, NSE equities coarser than 0.05 only', () => {
  assert.deepEqual(parseTicks(CSV), { 7: 0.1 });
  assert.deepEqual(parseTicks(''), {}); assert.deepEqual(parseTicks('a,b\n1,2'), {});
});

test('the day list carries the tick from the scan to the order', async () => {
  const saved = new Map<string, Buffer>();
  const store = { get: async (k: string) => saved.get(k), put: async (k: string, b: Buffer) => { saved.set(k, b); } } as never;
  const quote = { last: 940, open: 940, high: 940, low: 940, close: 948 };
  const dhan = {
    ohlc: async (_c: string, _s: string, ids: string[]) => new Map(ids.map((id) => [id, quote])),
    daily: async (p: { securityId: string }) => (p.securityId === '7' ? candles([...november, ...december]) : candles([...november, ...december].map(([d, c]) => [d, c / 2]))),
    intraday: async () => candles([]),
  } as unknown as DhanClient;
  const c = await candidates(dhan, '1', async () => CSV, universeOf('w'), (t) => saveTicks(store, t));
  assert.equal(c.find((x) => x.symbol === 'KANOHAR')!.tick, 0.1);
  assert.ok(!('tick' in c.find((x) => x.symbol === 'SBIN')!));
  const { passed } = await screen(dhan, store, '2026-12-16', c, universeOf('w'));
  assert.equal(passed.find((x) => x.symbol === 'KANOHAR')!.tick, 0.1);
  assert.ok(!('tick' in passed.find((x) => x.symbol === 'SBIN')!));
  assert.equal(await savedTick(store, '7'), 0.1);
  assert.equal(await savedTick(store, '3045'), undefined);
  await saveTicks(store, {});
  assert.equal(await savedTick(store, '7'), 0.1, 'an empty list never wipes the last good one');
});

test('a rejected stop told by trading-scaler goes in the day\'s log once; an older trading-scaler sends none', () => {
  const s = { v: 1, date: '2026-12-16', list: [], prepared: [], vetoes: [], armed: true, ticks: {}, orders: [], log: [] } as DayState;
  const st = { orders: [], positions: [], maxPerDay: 4, alerts: [{ at: Date.parse('2026-12-16T09:36:00+05:30'), msg: 'STOP REJECTED: X' }] } as ScalerStatus;
  reconcile(s, st); reconcile(s, st);
  assert.deepEqual(s.log.map((l) => l.msg), ['trading-scaler 09:36: STOP REJECTED: X']);
  reconcile(s, { orders: [], positions: [], maxPerDay: 4 });
  assert.equal(s.log.length, 1);
});
