import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { I26_ITERATION } from '../lib/ml/iter26Meta';
import { buildIter26, type Iter26 } from '../lib/ml/iter26';
import type { I22P } from '../lib/ml/iter22';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';

test('iter26: Run button, workflow, route, Python and the data scripts agree', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I26_ITERATION', '/api/algo/iter26']);
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(readFileSync('scripts/ml_iter26.py', 'utf8'))![1]), I26_ITERATION);
  const wf = readFileSync('.github/workflows/algo-lab-26.yml', 'utf8');
  for (const s of ['STATUS: iter26', 'HANDOFF_BANDS: wide', 'BAND: wide', 'name: daily-i26', 'scripts/ml_iter26.py ml-data ${{ matrix.shard }}', 'scripts/ml_iter26.py ml-data merge', 'scripts/ml-iter26-upload.ts', 'pattern: i26-*', 'group: algo-lab-26'])
    assert.ok(wf.includes(s), s);
  assert.ok(!/iter24|i24|ml_iter24/.test(wf));
  const route = readFileSync('app/api/algo/iter26/route.ts', 'utf8');
  assert.ok(route.includes("'algo-lab-26.yml'") && route.includes('usesDhan(other24)') && route.includes('I25_STATUS_KEY') && !route.includes('isActive(other'));
  for (const n of [17, 18, 19, 20, 21, 22]) assert.ok(readFileSync(`app/api/algo/iter${n}/route.ts`, 'utf8').includes('isActive(await getJson<RunStatus>(store, I26_STATUS_KEY))'), `iteration ${n} waits for 26`);
  for (const n of [23, 24, 25]) assert.ok(readFileSync(`app/api/algo/iter${n}/route.ts`, 'utf8').includes('usesDhan(await getJson<RunStatus>(store, I26_STATUS_KEY))'), `iteration ${n} knows 26`);
  assert.ok(readFileSync('scripts/ml-iter18-grid.ts', 'utf8').includes('plain: ITER22 || ITER24 || ITER26'));
  assert.ok(readFileSync('scripts/ml-swing-data.ts', 'utf8').includes("'iter26' ? I26_STATUS_KEY"));
});

test('iter26: the filed result and its Markdown', () => {
  const p: I22P = { n: 300, netR: 0.08, t: 2.6, sumR: 24, rMonth: 1.9, maxDD: 9, pain: 2.7, worstMonth: -5, monthsGreen: 22, months: 36 };
  const row = (id: string, size?: { mean: number; max: number; half: number }) => ({ id, name: id, dev: p, exam: p, shadow: p, all: p, untouched: p, byMonth: { '2026-07': 2.4 }, draws: { main: 1.9 }, money: { perMonth: 570 }, size });
  const res: Iter26 = {
    table: [row('C'), row('W'), row('R50'), row('C-rankB', { mean: 1.02, max: 1.5, half: 0.3 }), row('T10', { mean: 0.9, max: 1, half: 0.2 })],
    versions: [{ id: 'C-rankB', name: 'C-rankB', checks: [{ label: 'x', ok: true }], pass: true, drawsBeating: 5 }],
    verdict: { pick: 'C-rankB', outcome: 'better', message: 'C, sized by morning rank beats C.' }, stages: { base: 'C', sizing: 'C-rankB', streak: null },
    weights: [{ fact: 'adrPct', base: 0.48, low: 0.44, high: 0.51, lift: 0.14 }], stocksPerDay: 217, control: 'C', reference: 'W', draws: ['main'],
  };
  const ml = buildIter26({ runId: 'r', createdAt: 0, code: null, iteration: I26_ITERATION, res });
  assert.equal(ml.best, 'C-rankB');
  const md = mlToMarkdown(ml as unknown as ExportMl);
  for (const s of ['# Algo Lab iteration 26', 'beats C.', 'adrPct', 'reference', 'control', '1.02x (max 1.50x', 'streak version that passed: none', '2026-07 2.4R']) assert.ok(md.includes(s), s);
});
