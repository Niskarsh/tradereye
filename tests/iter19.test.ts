import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chunks, DAILY_COLS } from '../lib/ml/swingJob';
import { I19_ITERATION } from '../lib/ml/iter19Meta';
import { deliveryCharges } from '../lib/setups/costs';

test('iter19: daily candles are asked for about 4 years at a time, covering every day once', () => {
  const c = chunks('2015-01-01', '2026-12-03');
  assert.deepEqual(c[0], ['2015-01-01', '2018-12-31']);
  assert.deepEqual(c.at(-1), ['2023-01-01', '2026-12-03']);
  for (let i = 1; i < c.length; i++) assert.equal(Date.parse(c[i][0]) - Date.parse(c[i - 1][1]), 86400_000);
  assert.deepEqual(chunks('2015-01-01', '2016-05-01'), [['2015-01-01', '2016-05-01']]);
});

test('iter19: the Python side reads the same columns, the same iteration and the same delivery charges', () => {
  const py = readFileSync(new URL('../scripts/ml_swing.py', import.meta.url), 'utf8');
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(py)![1]), I19_ITERATION);
  for (const c of DAILY_COLS) assert.ok(py.includes(`'${c}'`), c);
  // python: delivery_charges(100, 500, 520); tests/py/test_ml_swing.py checks the same number
  const want = 102 + 3.0294 + 0.102 + 7.5 + 12.5 + 0.18 * (3.0294 + 0.102 + 12.5);
  assert.ok(Math.abs(deliveryCharges(100, 500, 520) - want) < 1e-6);
});

test('iter19: the downloaded Markdown is its own swing report', async () => {
  const { mlToMarkdown } = await import('../lib/ml/exportMd');
  const p = { n: 120, netR: 0.12, t: 2.6, sumR: 14.4 };
  const m = { inrMonth: 900, retMonth: 0.045, sharpe: 1.1, maxDDPct: 0.12, monthsGreen: 60, months: 100, capitalFor1L: 2222222 };
  const md = mlToMarkdown({
    iteration: 19, runId: 'r1', createdAt: 0, strategies: [], changes: ['swing longs'], period: { from: '2015-01-01', to: '2026-12-02' },
    iter19: {
      table: [{ id: 'B20-time10', name: 'Breakout', dev: p, exam: p, untouched: p, shadow: { n: 0, netR: 0, t: 0 }, random: { n: 120, netR: 0.01, t: 0.1 }, vsRandom: 0.11,
        money: { cash: m, mtf: m, scale: m }, indexSharpe: 0.8, corr: 0.1, corrMonths: 30, stable: [5, 5], checks: [{ label: 't 2.5+', ok: true }, { label: 'untouched', ok: null }], pass: true, tradesPerMonth: 4, holdDays: 8 }],
      verdict: { message: 'Breakout passes', outcome: 'better', pick: 'B20-time10' },
      modes: { cash: '₹20,000 cash, 3 positions' }, data: { stocks: 1800 }, assumptions: ['Survivorship'], periods: { untouched: 'to 2017-12', decide: '2018-01 to 2026-05', exam: 'x', shadow: 'y' },
      details: { 'B20-time10': { byMonth: { '2024-01': 1200 } } },
      intraday: {
        table: [{ id: 'N1055', name: '₹250–340 · entries to 10:55', dev: p, exam: { n: 140, netR: 0.03, t: 0.5, sumR: 4.9 }, shadow: { n: 0, netR: 0, t: 0 }, untouched: p, draws: { main: { dev: 0, exam: 0.03 } }, months: [{ month: '2026-07', n: 33, sumR: 8 }] },
          { id: 'N955', name: '₹250–340 · entries to 09:55', dev: p, exam: { n: 120, netR: 0.08, t: 1.1, sumR: 9.6 }, shadow: { n: 0, netR: 0, t: 0 }, untouched: p, draws: { main: { dev: 0.02, exam: 0.08 } } }],
        versions: [{ id: 'N955', name: '₹250–340 · entries to 09:55', checks: [{ label: 'more R on the exam months than Algo Live as now', ok: true }], pass: false }],
        verdict: { message: 'Neither entry fix beats Algo Live', outcome: 'not-better', pick: null }, control: 'N1055', missingBands: ['₹250–1000'],
      },
    },
  });
  for (const s of ['# Algo Lab iteration 19', 'Breakout passes', '| B20-time10 |', '₹900', '✓ t 2.5+', '– untouched', '2024-01 ₹1,200', 'Survivorship', '## Intraday', 'Neither entry fix beats Algo Live', '| N955 |', 'control', '2026-07 8.0R', 'Did not finish: ₹250–1000', '## Swing verdict']) assert.ok(md.includes(s), s);
  assert.ok(!md.includes('moments'), 'no intraday wording');
});

test('iter19: the data step creates its folder itself (a fresh GitHub runner has no ml-data/) and writes daily.bin + daily.json', async () => {
  const { mkdtempSync, existsSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { runIter19Data } = await import('../lib/ml/swingJob');
  const files = new Map<string, Uint8Array>();
  const store = { get: async (k: string) => files.get(k), put: async (k: string, b: Uint8Array) => { files.set(k, b); } };
  const csv = 'SEM_EXM_EXCH_ID,SEM_SEGMENT,SEM_SMST_SECURITY_ID,SEM_INSTRUMENT_NAME,SEM_TRADING_SYMBOL,SEM_SERIES\nNSE,E,11,EQUITY,AAA,EQ\nNSE,E,22,EQUITY,BBB,EQ\n';
  const start = Date.parse('2024-01-01T04:00:00Z') / 1000;
  const daily = async () => {
    const d = { t: [] as number[], o: [] as number[], h: [] as number[], l: [] as number[], c: [] as number[], v: [] as number[] };
    for (let i = 0; i < 600; i++) { d.t.push(start + i * 86400); d.o.push(300); d.h.push(303); d.l.push(297); d.c.push(300); d.v.push(4e6); }
    return d;
  };
  const dir = join(mkdtempSync(join(tmpdir(), 'i19-')), 'ml-data'); // does not exist yet
  assert.ok(!existsSync(dir));
  let t = Date.parse('2026-12-06T20:00:00+05:30');
  const r = await runIter19Data('r', t, { store, dhan: { daily }, fetchText: async () => csv, dir, now: () => (t += 1), minGapMs: 0, results: false });
  assert.equal(r.stocks, 2);
  assert.ok(statSync(join(dir, 'daily.bin')).size > 0 && existsSync(join(dir, 'daily.json')));
});
