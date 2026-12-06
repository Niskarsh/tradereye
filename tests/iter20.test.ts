import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { epochOffset, parseCandles } from '../lib/dhan';
import { inPiece } from '../lib/ml/swingJob';
import { I20_ITERATION } from '../lib/ml/iter20Meta';
import { buildIter20 } from '../lib/ml/iter20';

const IST = (d: string) => Date.parse(`${d}T09:15:00+05:30`) / 1000;
const NOW = Date.parse('2026-12-07T12:00:00+05:30');

test('iter20: a 2015 daily candle stays in 2015 (iteration 19 read it as 2025), in either epoch', () => {
  const unix2015 = IST('2015-01-02');
  // the old guess (no window): only the last ~6 years, so a real 2015 Unix stamp was pushed 10 years forward
  assert.equal(epochOffset(unix2015, NOW), 315532800);
  const w = { from: '2015-01-01', to: '2019-01-01' };
  assert.equal(epochOffset(unix2015, NOW, w), 0);
  assert.equal(epochOffset(unix2015 - 315532800, NOW, w), 315532800); // the same day in Dhan's 1980 form
  const c = parseCandles({ open: [1], high: [1], low: [1], close: [1], volume: [1], timestamp: [unix2015] }, NOW, w);
  assert.equal(new Date(c.t[0] * 1000).getUTCFullYear(), 2015);
  // recent intraday candles: unchanged in both forms
  const d = IST('2026-12-04');
  assert.equal(epochOffset(d, NOW, { from: '2026-12-04', to: '2026-12-04' }), 0);
  assert.equal(epochOffset(d - 315532800, NOW, { from: '2026-12-04', to: '2026-12-04' }), 315532800);
});

test('iter20: candles outside the piece asked for are dropped, not moved into another year', () => {
  const c = { t: [IST('2018-12-31'), IST('2025-01-02'), IST('2016-05-05')], o: [1, 2, 3], h: [1, 2, 3], l: [1, 2, 3], c: [1, 2, 3], v: [1, 2, 3] };
  let dropped = 0;
  const k = inPiece(c, '2015-01-01', '2018-12-31', () => dropped++);
  assert.deepEqual(k.c, [1, 3]);
  assert.equal(dropped, 1);
});

test('iter20: the Run button starts iteration 20 first, and the Python side is the same iteration', () => {
  const card = readFileSync(new URL('../components/algo/RunIterationCard.tsx', import.meta.url), 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I20_ITERATION', '/api/algo/iter20']); // the newest iteration is the one Run button
  const py = readFileSync(new URL('../scripts/ml_iter20.py', import.meta.url), 'utf8');
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(py)![1]), I20_ITERATION);
  const wf = readFileSync(new URL('../.github/workflows/algo-lab-20.yml', import.meta.url), 'utf8');
  for (const s of ['scripts/ml_iter20.py ml-data swing', 'scripts/ml_iter20.py ml-data merge', 'STATUS: iter20', 'HANDOFF_BANDS: narrow', 'scripts/ml-iter20-upload.ts']) assert.ok(wf.includes(s), s);
});

test('iter20: the filed result and its Markdown carry both parts', async () => {
  const p = { n: 300, netR: 0.05, t: 2.1, sumR: 15, maxDD: 6, pain: 2.5, rMonth: 1.1, worstMonth: -5, monthsGreen: 20, months: 38, perWeek: 7, maxPerDay: 2 };
  const row = (id: string) => ({ id, base: id, veto: '', name: id, dev: p, exam: p, shadow: p, all: p, untouched: p, standAside: 0, byMonth: { '2026-07': 4.2 },
    draws: { main: { exam: 0.05, examN: 20, dev: 0.05 } }, money: { perMonth300: 330, samePainRisk: 300, samePainPerMonth: 330 } });
  const intra = { table: [row('N1055'), row('S5')], versions: [{ id: 'S5', name: 'S5', checks: [{ label: 'x', ok: false }], pass: false, drawsBeating: 1 }],
    verdict: { pick: null, outcome: 'not-better', message: 'Selectivity does not beat Algo Live as now: keep iteration 10.' }, control: 'N1055',
    score: { cuts: [1, 2, 3, 4], rows: [1, 2, 3, 4, 5].map((q) => ({ fifth: q, from: q === 1 ? null : q, to: q === 5 ? null : q + 1, dev: p, unseen: p })), spread: 0.01, stepsUp: 2, rank: 0.01, works: false, message: 'A higher score does not reliably mean a better trade', unseenTrades: 200 },
    draws: ['main'], vetoes: { monthStop: -4, weekStop: -3 }, period: { from: '2022-01-03', to: '2026-12-04' }, stocks: 150 };
  const ml = buildIter20({ runId: 'r', createdAt: 0, code: 'abc', iteration: 20, intra, swingMissing: 'The swing part was cancelled (time limit?).' });
  assert.equal(ml.v, 3);
  assert.equal(ml.best, 'N1055');
  assert.deepEqual(ml.strategies!.map((s) => s.id), ['N1055', 'S5']);
  const { mlToMarkdown } = await import('../lib/ml/exportMd');
  const md = mlToMarkdown(ml as never);
  for (const s of ['# Algo Lab iteration 20', 'keep iteration 10', 'Score check', 'A higher score does not reliably', '| S5 |', 'control', 'N1055: 2026-07 4.2R', 'The swing part was cancelled']) assert.ok(md.includes(s), s);
});
