import test from 'node:test';
import assert from 'node:assert/strict';
import { exchangeSec, feedKey, mergeBars, MinuteBars, parityOf, parseFeedQuotes } from '../lib/algoLive/liveBars';
import { NO_CHASE_ADR, orderFor, toScaler, type Scored } from '../lib/algoLive/engine';
import type { LiveModel } from '../lib/algoLive/model';
import type { Bar } from '../lib/live/enrich';

/** 8 Dec 2026: Algo Live's live-feed candles (lib/algoLive/liveBars.ts) and the no-chase entry */

const T0 = Date.parse('2026-12-08T04:05:00Z') / 1000; // 09:35:00 IST
const at = (sec: number) => (T0 + sec) * 1000;

test('the exchange time: plain epoch, IST-shifted epoch, or the arrival time', () => {
  assert.equal(exchangeSec(T0 + 5, at(5.2)), T0 + 5);
  assert.equal(exchangeSec(T0 + 5 + 19800, at(5.2)), T0 + 5);
  assert.equal(exchangeSec(12345, at(5.9)), T0 + 5);
  assert.equal(exchangeSec(undefined, at(7.5)), T0 + 7);
});

test('minute candles from quote packets: OHLC, day-high moves, volume from the cumulative day volume', () => {
  const m = new MinuteBars(T0 - 120); // subscribed 2 minutes before
  // minute 09:33
  m.push({ ltp: 262.5, volume: 1000, dayHigh: 270, dayLow: 255, ltt: T0 - 120 + 3, at: at(-117) });
  m.push({ ltp: 262.8, volume: 1300, dayHigh: 270, dayLow: 255, ltt: T0 - 120 + 40, at: at(-80) });
  // minute 09:34: a trade at 263.4 between packets lifts nothing (below the day high); the day low moving does
  m.push({ ltp: 262.6, volume: 1500, dayHigh: 270, dayLow: 255, ltt: T0 - 60 + 1, at: at(-59) });
  m.push({ ltp: 262.0, volume: 2100, dayHigh: 270, dayLow: 254.9, ltt: T0 - 60 + 30, at: at(-30) });
  m.push({ ltp: 262.55, volume: 2400, dayHigh: 270, dayLow: 254.9, ltt: T0 - 1, at: at(-0.8) });
  const bars = m.range(0, T0);
  assert.equal(bars.length, 2);
  assert.deepEqual(bars[0], { t: T0 - 120, o: 262.5, h: 262.8, l: 262.5, c: 262.8, v: 1300 }); // nothing before: from 0
  assert.deepEqual(bars[1], { t: T0 - 60, o: 262.6, h: 262.6, l: 254.9, c: 262.55, v: 1100 });
  // the minute the feed joined half way is not complete: left out
  const late = new MinuteBars(T0 - 90);
  late.push({ ltp: 1, volume: 5, ltt: T0 - 85, at: at(-85) });
  late.push({ ltp: 2, volume: 9, ltt: T0 - 30, at: at(-30) });
  assert.deepEqual(late.range(0, T0).map((b) => b.t), [T0 - 60]);
});

test('merge: Dhan\'s own candles first, the feed after them; a gap when neither covers', () => {
  const rest: Bar[] = [T0 - 300, T0 - 240, T0 - 180].map((t) => ({ t, o: 1, h: 1, l: 1, c: 1, v: 1 }));
  const f = new MinuteBars(T0 - 600);
  for (const t of [T0 - 240, T0 - 180, T0 - 120, T0 - 60, T0]) f.push({ ltp: 2, volume: (t - T0 + 600) * 10, ltt: t + 1, at: (t + 1) * 1000 });
  const m = mergeBars(rest, T0 - 180, f, T0);
  assert.equal(m.gap, false);
  assert.deepEqual(m.bars.map((b) => [b.t - T0, b.c]), [[-300, 1], [-240, 1], [-180, 2], [-120, 2], [-60, 2]]); // never the close's own minute
  assert.equal(m.fromFeed, 3);
  // the feed came up after Dhan's candles end: those minutes are nobody's
  const lateFeed = new MinuteBars(T0 - 100);
  assert.equal(mergeBars(rest, T0 - 180, lateFeed, T0).gap, true);
  assert.equal(mergeBars(rest, T0 - 180, undefined, T0).gap, true);
  assert.equal(mergeBars(rest, T0, undefined, T0).gap, false);
});

test('the feed\'s binary packets: ticker and quote, keyed by segment and id, prices to the paisa', () => {
  const buf = new ArrayBuffer(16 + 50);
  const dv = new DataView(buf);
  // ticker: code 2, len 16, segment 0 (IDX_I), id 19, ltp, ltt
  dv.setUint8(0, 2); dv.setInt16(1, 16, true); dv.setUint8(3, 0); dv.setInt32(4, 19, true); dv.setFloat32(8, 24123.45, true); dv.setInt32(12, T0, true);
  // quote: code 4, len 50, segment 1 (NSE_EQ), id 19 (the same id as the index), ltp, ltq, ltt, atp, volume, ..., high, low
  const o = 16;
  dv.setUint8(o, 4); dv.setInt16(o + 1, 50, true); dv.setUint8(o + 3, 1); dv.setInt32(o + 4, 19, true); dv.setFloat32(o + 8, 262.55, true);
  dv.setInt32(o + 14, T0 + 2, true); dv.setInt32(o + 22, 123456, true); dv.setFloat32(o + 42, 271.2, true); dv.setFloat32(o + 46, 254.9, true);
  const out = parseFeedQuotes(buf, 1);
  assert.deepEqual(out.map((x) => x.key), [feedKey('IDX_I', '19'), feedKey('NSE_EQ', '19')]);
  assert.equal(out[0].q.ltp, 24123.45);
  assert.equal(out[1].q.ltp, 262.55); // float32 262.549988 -> 262.55
  assert.equal(out[1].q.volume, 123456);
  assert.equal(out[1].q.dayHigh, 271.2);
});

test('parity: closes and volumes against Dhan\'s candles', () => {
  const r: Bar[] = [{ t: 0, o: 1, h: 2, l: 1, c: 1.5, v: 1000 }, { t: 60, o: 1, h: 2, l: 1, c: 1.6, v: 1000 }];
  const f: Bar[] = [{ t: 0, o: 1, h: 2, l: 1, c: 1.5, v: 1050 }, { t: 60, o: 1, h: 2.1, l: 1, c: 1.7, v: 500 }, { t: 120, o: 1, h: 1, l: 1, c: 1, v: 1 }];
  assert.deepEqual(parityOf('X', f, r), { symbol: 'X', minutes: 2, closeOff: 1, highLowOff: 1, volOff: 1, worstClose: 0.1 });
});

test('the no-chase entry: a LIMIT a tenth of the daily range below the close, between the target and the stop', () => {
  const model = { rules: { firstSlot: 20, lastSlot: 100, cap: 2, stopAdr: 0.5, targetAdr: 0.5, exitSlot: 360, riskInr: 400 } } as unknown as LiveModel;
  // 8 Dec SWANCORP: close 262.55, daily range 9.30
  const x: Scored = { symbol: 'SWANCORP', pred: 0.3, price: 262.55, adr: 9.3, above: true };
  const o = orderFor(model, x, '2026-12-08', 20, '123', 400);
  assert.equal(o.stop, 267.2);
  assert.equal(o.target, 257.9);
  assert.equal(o.qty, 85);
  assert.equal(o.limit, 261.65); // 262.55 - 0.93 = 261.62, up to the tick
  assert.ok(Math.abs(o.limit! - (262.55 - NO_CHASE_ADR * 9.3)) < 0.05);
  const s = toScaler({ ...o, sentAt: 0, status: 'X' });
  assert.equal(s.limitPrice, 261.65);
  assert.equal(s.adr, 9.3);
  // that day's fill (260.77) would have been refused: the short sells at 261.65 or higher, or not at all
  assert.ok(260.77 < s.limitPrice!);
});
