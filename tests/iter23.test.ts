import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSlots } from '../lib/setups/engine';
import type { Bar } from '../lib/live/enrich';
import { roundTripCharges } from '../lib/setups/costs';
import { I23_COLS, I23_EXIT, simMove } from '../lib/ml/iter23';
import { I23_ITERATION } from '../lib/ml/iter23Meta';
import { buildIter23 } from '../lib/ml/iter23Result';
import { cachedDaily, mergeDaily } from '../lib/candles/dailyCache';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';
import type { Candles } from '../lib/dhan';

const IST = 19800;
const sec = (date: string) => Date.parse(`${date}T09:15:00Z`) / 1000 - IST;
function flatDay(px: number, edits: Record<number, Partial<Bar>> = {}) {
  const bars: Bar[] = [];
  for (let k = 0; k < 375; k++) bars.push({ t: sec('2025-01-06') + k * 60, o: px, h: px, l: px, c: px, v: 1000, ...edits[k] });
  return toSlots(bars)!;
}
const F = { slip: 0, through: 1, stopPct: 0, fast: 0, outSlip: 0 };

test('iter23: Run button, workflow, route, Python and the dataset mode agree', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  assert.ok(card.includes("{ iteration: I23_ITERATION, route: '/api/algo/iter23', question: I23_QUESTION }"));
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(readFileSync('scripts/ml_iter23.py', 'utf8'))![1]), I23_ITERATION);
  const wf = readFileSync('.github/workflows/algo-lab-23.yml', 'utf8');
  for (const s of ['STATUS: iter23', 'HANDOFF_BANDS: wide', 'BAND: wide', 'scripts/ml_iter23.py ml-data daily', 'scripts/ml_iter23.py ml-data intra', 'scripts/ml_iter23.py ml-data merge',
    'scripts/ml-iter23-upload.ts', 'numba', 'DAILY: ${{ needs.multiday.result }}']) assert.ok(wf.includes(s), s);
  assert.ok(!/iter22|i22/.test(wf));
  const route = readFileSync('app/api/algo/iter23/route.ts', 'utf8');
  assert.ok(route.includes("'algo-lab-23.yml'") && route.includes('usesDhan(other22)') && !route.includes('isActive(other'));
  for (const n of [17, 18, 19, 20, 21, 22]) assert.ok(readFileSync(`app/api/algo/iter${n}/route.ts`, 'utf8').includes('I23_STATUS_KEY'), `iteration ${n} waits for 23`);
  assert.ok(readFileSync('scripts/ml-iter18-grid.ts', 'utf8').includes('moves: ITER23'));
  assert.equal(I23_COLS.length, 16);
});

test('iter23: a long pyramid by hand: adds at +1 / +2 units, stops to break-even then the average, the 1-unit trail', () => {
  // u = 1. Entry 100 at minute 20; +1 at minute 30 (101), +2 at minute 40 (102), best 104 at minute 50, back to 103 at 60
  const day = flatDay(100, {
    30: { h: 101, c: 101, o: 100.5, l: 100.5 }, 31: { o: 101, h: 101, l: 101, c: 101 },
    40: { h: 102, c: 102, o: 101.5, l: 101.5 }, 50: { h: 104, o: 103, l: 103, c: 104 }, 51: { o: 104, h: 104, l: 104, c: 104 },
    60: { o: 103.5, h: 103.5, l: 102.9, c: 103 },
  });
  // fill the plateaus: after each step the price stays there (flatDay keeps 100 otherwise, which would hit the stops)
  for (let k = 31; k < 40; k++) { day.o[k] = 101; day.h[k] = 101; day.l[k] = 101; day.c[k] = 101; }
  for (let k = 41; k < 50; k++) { day.o[k] = 102; day.h[k] = 102; day.l[k] = 102; day.c[k] = 102; }
  for (let k = 51; k < 60; k++) { day.o[k] = 104; day.h[k] = 104; day.l[k] = 104; day.c[k] = 104; }
  for (let k = 61; k < 375; k++) { day.o[k] = 103; day.h[k] = 103; day.l[k] = 103; day.c[k] = 103; }
  const qty = 10;
  const r = simMove(day, 20, 1, 100, 1, qty, F, { stopU: 1, adds: 2, pieces0: 1, trail: 'unit' });
  // the trail reached 104 - 1 = 103: minute 60's low (102.9) takes all three out at 103, less a tick of stop slippage
  const want = [100, 101, 102].reduce((a, px) => a + (102.95 - px) * qty - roundTripCharges(qty, px, 102.95, 1), 0);
  assert.ok(Math.abs(r.inr - want) < 0.02, `${r.inr} vs ${want}`);
  assert.equal(r.mfeU, 4);
  // one piece, no adds: only the first piece's profit
  const one = simMove(day, 20, 1, 100, 1, qty, F, { stopU: 1, adds: 0, pieces0: 1, trail: 'unit' });
  assert.ok(Math.abs(one.inr - ((102.95 - 100) * qty - roundTripCharges(qty, 100, 102.95, 1))) < 0.02);
  // a short mirror: a falling day makes money short, loses long
  const down = flatDay(100);
  for (let k = 25; k < 375; k++) { const p = 100 - Math.min(5, (k - 24) * 0.05); down.o[k] = p; down.h[k] = p; down.l[k] = p; down.c[k] = p; }
  assert.ok(simMove(down, 20, -1, 100, 1, qty, F, { stopU: 1, adds: 2, pieces0: 1, trail: 'unit' }).inr > 0);
  assert.ok(simMove(down, 20, 1, 100, 1, qty, F, { stopU: 1, adds: 2, pieces0: 1, trail: 'unit' }).inr < 0);
  assert.ok(I23_EXIT === 354);
});

test('iter23: the first stop: A (1 unit) is taken by a 1.5-unit dip that B (2 units) survives', () => {
  const day = flatDay(100);
  for (let k = 25; k < 30; k++) { day.l[k] = 98.5; }
  for (let k = 30; k < 375; k++) { const p = Math.min(106, 100 + (k - 29) * 0.1); day.o[k] = p; day.h[k] = p; day.l[k] = p; day.c[k] = p; }
  const a = simMove(day, 20, 1, 100, 1, 10, F, { stopU: 1, adds: 2, pieces0: 1, trail: 'unit' });
  const b = simMove(day, 20, 1, 100, 1, 10, F, { stopU: 2, adds: 2, pieces0: 1, trail: 'unit' });
  assert.ok(a.inr < 0 && b.inr > 0, `${a.inr} ${b.inr}`);
});

test('iter23: daily candles from the S3 copy, topped up with only the missing days', async () => {
  const mem = new Map<string, Uint8Array>();
  const store = { get: async (k: string) => mem.get(k), put: async (k: string, b: Uint8Array) => { mem.set(k, b); } };
  const day = (d: string, c: number): Candles => ({ t: [Date.parse(`${d}T00:00:00Z`) / 1000 - IST], o: [c], h: [c], l: [c], c: [c], v: [1] });
  const join = (...cs: Candles[]) => cs.reduce((a, b) => ({ t: [...a.t, ...b.t], o: [...a.o, ...b.o], h: [...a.h, ...b.h], l: [...a.l, ...b.l], c: [...a.c, ...b.c], v: [...a.v, ...b.v] }));
  const asked: [string, string][] = [];
  const fetchRange = async (a: string, b: string) => {
    asked.push([a, b]);
    const all = ['2025-01-01', '2025-01-02', '2025-01-03', '2025-01-06', '2025-01-07'].filter((d) => d >= a && d <= b);
    return { c: join(...all.map((d, i) => day(d, 100 + i + (b === '2025-01-07' ? 1 : 0)))), partial: false };
  };
  const r1 = await cachedDaily(store, '42', 'NSE_EQ', '2025-01-01', '2025-01-03', fetchRange);
  assert.equal(r1.c.t.length, 3); assert.equal(r1.fetched, 1);
  const r2 = await cachedDaily(store, '42', 'NSE_EQ', '2025-01-02', '2025-01-03', fetchRange);
  assert.equal(r2.fetched, 0, 'inside the copy: no Dhan call'); assert.equal(r2.c.t.length, 2);
  const r3 = await cachedDaily(store, '42', 'NSE_EQ', '2025-01-01', '2025-01-07', fetchRange);
  assert.deepEqual(asked.at(-1), ['2025-01-01', '2025-01-07'].map((x, i) => (i === 0 ? '2025-01-01' : x)), 'the gap from 2 days before the copy\'s end');
  assert.equal(r3.c.t.length, 5, 'one candle a date after the merge');
  // a partial answer (a refused piece) is used but never saved
  const store2 = { get: async () => undefined, put: async () => { throw new Error('must not save'); } };
  const r4 = await cachedDaily(store2, '7', 'NSE_EQ', '2025-01-01', '2025-01-03', async () => ({ c: day('2025-01-02', 5), partial: true }));
  assert.equal(r4.c.t.length, 1);
  // merge: new candles win their date
  const m = mergeDaily(join(day('2025-01-01', 1), day('2025-01-02', 2)), join(day('2025-01-02', 9), day('2025-01-03', 3)), '2025-01-02');
  assert.deepEqual(m.c, [1, 9, 3]);
});

test('iter23: the filed result and its Markdown carry both parts', () => {
  const m = { n: 120, perTrade: 150, t: 2.5, sum: 18000, perMonth: 1800, hit: 0.4, maxDD: 6000, worstMonth: -2000, monthsGreen: 20, months: 36 };
  const blk = { pyramid: m, onePiece: { ...m, perMonth: 900 }, fullSize: { ...m, perMonth: 1200 }, candleTrail: m, randomPerTrade: 10, vsRandom: { perTrade: 140, t: 2.4 } };
  const intra = { table: [{ id: 'A', name: 'Intraday A', dev: blk, exam: blk, shadow: blk, all: blk, untouched: m, draws: { main: 150 }, checks: [{ label: 'x', ok: true }], pass: true, addingWorks: true, trailBetter: false, byMonth: { '2026-07': 1800 } }],
    verdict: { pick: 'A', outcome: 'better', message: 'Intraday A passes.' }, weights: { 'long A': [{ fact: 'rvolSame', base: 0.05, low: 0.03, high: 0.08, lift: 1 }] }, moveRate: { mvA_L: 0.05 }, draws: ['main'] };
  const ml = buildIter23({ runId: 'r', createdAt: 0, code: null, iteration: I23_ITERATION, intra, dailyMissing: 'The multi-day part was cancelled.' });
  assert.equal(ml.best, 'IA');
  const md = mlToMarkdown(ml as unknown as ExportMl);
  for (const s of ['# Algo Lab iteration 23', 'Intraday A passes.', 'rvolSame', '## Multi-day\nThe multi-day part was cancelled.', '2026-07 ₹1,800']) assert.ok(md.includes(s), s);
});

test('daily cache: a stock listed after 2015 (Dhan refuses its early pieces) is still saved; a hole after its first candle is not', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { runIter19Data } = await import('../lib/ml/swingJob');
  const { DhanError } = await import('../lib/dhan');
  const { dailyCacheKey } = await import('../lib/candles/dailyCache');
  const files = new Map<string, Uint8Array>();
  const store = { get: async (k: string) => files.get(k), put: async (k: string, b: Uint8Array) => { files.set(k, b); } };
  const csv = 'SEM_EXM_EXCH_ID,SEM_SEGMENT,SEM_SMST_SECURITY_ID,SEM_INSTRUMENT_NAME,SEM_TRADING_SYMBOL,SEM_SERIES\nNSE,E,11,EQUITY,AAA,EQ\nNSE,E,22,EQUITY,NEWCO,EQ\nNSE,E,33,EQUITY,HOLEY,EQ\n';
  const refuse = () => new DhanError(400, 'DH-905', 'no data for this range');
  const daily = async (q: { securityId: string; from: string; to: string }) => {
    const from = Date.parse(`${q.from}T04:00:00Z`) / 1000, to = Date.parse(`${q.to}T04:00:00Z`) / 1000;
    if (q.securityId === '22' && q.from < '2023-01-01') throw refuse(); // listed in 2023
    if (q.securityId === '33' && q.from <= '2024-12-31' && q.to >= '2024-01-01') throw refuse(); // a hole in 2024
    const d = { t: [] as number[], o: [] as number[], h: [] as number[], l: [] as number[], c: [] as number[], v: [] as number[] };
    for (let x = from; x < to; x += 86400) { if (q.securityId === '22' && x < Date.parse('2023-01-01T00:00:00Z') / 1000) continue; d.t.push(x); d.o.push(300); d.h.push(303); d.l.push(297); d.c.push(300); d.v.push(4e6); }
    return d;
  };
  const dir = join(mkdtempSync(join(tmpdir(), 'cache-')), 'ml-data');
  let t = Date.parse('2026-12-06T20:00:00+05:30');
  await runIter19Data('r', t, { store, dhan: { daily }, fetchText: async () => csv, dir, now: () => (t += 1), minGapMs: 0, results: false });
  assert.ok(files.has(dailyCacheKey('11')), `a full history is saved: ${[...files.keys()].join(', ')}`);
  assert.ok(files.has(dailyCacheKey('22')), 'a stock listed in 2023 is saved (its early pieces had nothing to miss)');
  assert.ok(!files.has(dailyCacheKey('33')), 'a hole after the first candle is never saved');
});
