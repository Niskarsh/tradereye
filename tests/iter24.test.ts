import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { I24_ITERATION } from '../lib/ml/iter24Meta';
import { buildIter24, type Iter24 } from '../lib/ml/iter24';
import type { I22P } from '../lib/ml/iter22';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';

test('iter24: Run button, workflow, route, Python and the data scripts agree', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I24_ITERATION', '/api/algo/iter24']);
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(readFileSync('scripts/ml_iter24.py', 'utf8'))![1]), I24_ITERATION);
  const wf = readFileSync('.github/workflows/algo-lab-24.yml', 'utf8');
  for (const s of ['STATUS: iter24', 'HANDOFF_BANDS: wide', 'BAND: wide', 'name: daily-i24', 'scripts/ml_iter24.py ml-data ${{ matrix.shard }}', 'scripts/ml_iter24.py ml-data merge', 'scripts/ml-iter24-upload.ts', 'pattern: i24-*'])
    assert.ok(wf.includes(s), s);
  assert.ok(!/iter23|i23|multiday/.test(wf));
  const route = readFileSync('app/api/algo/iter24/route.ts', 'utf8');
  assert.ok(route.includes("'algo-lab-24.yml'") && route.includes('usesDhan(other23)') && !route.includes('isActive(other'));
  for (const n of [17, 18, 19, 20, 21, 22, 23]) assert.ok(readFileSync(`app/api/algo/iter${n}/route.ts`, 'utf8').includes('I24_STATUS_KEY'), `iteration ${n} knows 24`);
  assert.ok(readFileSync('scripts/ml-iter18-grid.ts', 'utf8').includes('plain: ITER22 || ITER24'));
  assert.ok(readFileSync('scripts/ml-swing-data.ts', 'utf8').includes("'iter24' ? I24_STATUS_KEY"));
});

test('iter24: the filed result and its Markdown', () => {
  const p: I22P = { n: 300, netR: 0.08, t: 2.6, sumR: 24, rMonth: 1.9, maxDD: 9, pain: 2.7, worstMonth: -5, monthsGreen: 22, months: 36 };
  const row = (id: string) => ({ id, name: id, dev: p, exam: p, shadow: p, all: p, untouched: p, byMonth: { '2026-07': 2.4 }, draws: { main: 0.08 }, money: { perMonth: 570 } });
  const res: Iter24 = {
    table: [row('W'), row('L50'), row('R50')], versions: [{ id: 'L50', name: 'L50', checks: [{ label: 'x', ok: true }], pass: true, drawsBeating: 5 }],
    verdict: { pick: 'L50', outcome: 'better', message: 'W on the day\'s best 50 beats W.' }, weights: [{ fact: 'gapU', base: 0.4, low: 0.3, high: 0.55, lift: 0.6 }],
    stocksPerDay: 420, control: 'W', draws: ['main'],
  };
  const ml = buildIter24({ runId: 'r', createdAt: 0, code: null, iteration: I24_ITERATION, res });
  assert.equal(ml.best, 'L50');
  const md = mlToMarkdown(ml as unknown as ExportMl);
  for (const s of ['# Algo Lab iteration 24', 'beats W.', 'gapU', 'random list', '2026-07 2.4R']) assert.ok(md.includes(s), s);
});
