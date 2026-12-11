import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { I28_ITERATION } from '../lib/ml/iter28Meta';
import { buildIter28, type Iter28 } from '../lib/ml/iter28';
import type { I22P } from '../lib/ml/iter22';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';

test('iter28: Run button, workflow, route and Python agree; no Dhan; data already built', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I28_ITERATION', '/api/algo/iter28']);
  assert.ok(card.includes('cur.iteration === I28_ITERATION ? undefined'), 'nothing blocks it');
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(readFileSync('scripts/ml_iter28.py', 'utf8'))![1]), I28_ITERATION);
  assert.ok(readFileSync('scripts/ml_iter28.py', 'utf8').includes('CAPS = [2, 3, 4]'));
  const wf = readFileSync('.github/workflows/algo-lab-28.yml', 'utf8');
  for (const s of ['algo-lab-26.yml/runs', 'setups-backtest.yml/runs', 'grid-i26 daily-i26', 'grid-tp2 daily-tp2', 'name: ${{ needs.data.outputs.grid }}', 'scripts/ml_iter28.py ml-data ${{ matrix.shard }}', 'scripts/ml_iter28.py ml-data merge', 'scripts/ml-iter28-upload.ts', 'dataset done'])
    assert.ok(wf.includes(s), s);
  assert.ok(!wf.includes('DHAN') && !wf.includes('ml-iter18-grid') && !wf.includes('ml-swing-data'), 'no Dhan, no dataset build');
  const route = readFileSync('app/api/algo/iter28/route.ts', 'utf8');
  assert.ok(route.includes("'algo-lab-28.yml'") && !route.includes('pendingKey'));
});

test('iter28: the filed result and its Markdown', () => {
  const p: I22P = { n: 300, netR: 0.08, t: 2.6, sumR: 24, rMonth: 1.9, maxDD: 9, pain: 2.7, worstMonth: -5, monthsGreen: 22, months: 36 };
  const row = (c: number) => ({ id: `TP2-${c}`, name: `TP2, ${c} a day`, dev: p, exam: p, shadow: p, all: p, untouched: p, byMonth: { '2026-07': 2.4 }, draws: { main: 1.9 }, money: { perMonth: 570 }, cap: c, perDay: { mean: c - 0.1, max: c }, capitalPer300: 4900 * c });
  const res: Iter28 = { iteration: 28, changes: ['x'], table: [row(2), row(3), row(4)], control: 'TP2-2', draws: ['main'],
    versions: [{ id: 'TP2-3', name: 'TP2, 3 a day', checks: [{ label: 'y', ok: true }], pass: true, drawsBeating: 5 }, { id: 'TP2-4', name: 'TP2, 4 a day', checks: [{ label: 'z', ok: false }], pass: false, drawsBeating: 2 }],
    verdict: { pick: 'TP2-3', outcome: 'better', message: '3 a day beats 2 a day.' } };
  const ml = buildIter28({ runId: 'r', createdAt: 0, code: null, iteration: I28_ITERATION, res });
  assert.equal(ml.best, 'TP2-3');
  const md = mlToMarkdown(ml as unknown as ExportMl);
  for (const s of ['# Algo Lab iteration 28', '3 a day beats 2 a day.', '2.9 / 3', '₹14,700', '| control |', '✗ z']) assert.ok(md.includes(s), s);
});
