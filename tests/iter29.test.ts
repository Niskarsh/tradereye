import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { I29_ITERATION } from '../lib/ml/iter29Meta';
import { buildIter29, type Iter29 } from '../lib/ml/iter29';
import type { I22P } from '../lib/ml/iter22';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';

test('iter29: Run button, workflow, route and Python agree; no Dhan; data already built', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I29_ITERATION', '/api/algo/iter29']);
  assert.ok(card.includes('cur.iteration === I29_ITERATION ? undefined'), 'nothing blocks it');
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(readFileSync('scripts/ml_iter29.py', 'utf8'))![1]), I29_ITERATION);
  assert.ok(readFileSync('scripts/ml_iter29.py', 'utf8').includes('CAPS = [2, 4]'));
  const wf = readFileSync('.github/workflows/algo-lab-29.yml', 'utf8');
  for (const s of ['algo-lab-26.yml/runs', 'setups-backtest.yml/runs', 'grid-i26 daily-i26', 'grid-tp2 daily-tp2', 'name: ${{ needs.data.outputs.grid }}', 'scripts/ml_iter29.py ml-data ${{ matrix.shard }}', 'scripts/ml_iter29.py ml-data merge', 'scripts/ml-iter29-upload.ts', 'dataset done'])
    assert.ok(wf.includes(s), s);
  assert.ok(!wf.includes('DHAN') && !wf.includes('ml-iter18-grid') && !wf.includes('ml-swing-data'), 'no Dhan, no dataset build');
  const route = readFileSync('app/api/algo/iter29/route.ts', 'utf8');
  assert.ok(route.includes("'algo-lab-29.yml'") && !route.includes('pendingKey'));
});

test('iter29: the filed result and its Markdown', () => {
  const p: I22P = { n: 300, netR: 0.08, t: 2.6, sumR: 24, rMonth: 1.9, maxDD: 9, pain: 2.7, worstMonth: -5, monthsGreen: 22, months: 36 };
  const row = (o: 'P' | 'L' | 'B', c: number) => ({ id: `${o}${c}`, name: `${c} a day, by ${o}`, dev: p, exam: p, shadow: p, all: p, untouched: p, byMonth: { '2026-07': 2.4 }, draws: { main: 1.9 }, money: { perMonth: 570 }, cap: c, order: o, differs: o === 'P' ? 0 : 0.136 });
  const res: Iter29 = { iteration: 29, changes: ['x'], table: [row('P', 2), row('L', 2), row('B', 2), row('P', 4), row('L', 4), row('B', 4)], control: 'P2', controls: ['P2', 'P4'], draws: ['main'], picks: { '2': null, '4': 'L4' },
    versions: [{ id: 'L4', name: '4 a day, by list rank', checks: [{ label: 'y', ok: true }], pass: true, drawsBeating: 5 }, { id: 'L2', name: '2 a day, by list rank', checks: [{ label: 'z', ok: false }], pass: false, drawsBeating: 2 }],
    verdict: { pick: 'L4', outcome: 'better', message: '4 a day: by list rank beats by prediction.' } };
  const ml = buildIter29({ runId: 'r', createdAt: 0, code: null, iteration: I29_ITERATION, res });
  assert.equal(ml.best, 'L4');
  const md = mlToMarkdown(ml as unknown as ExportMl);
  for (const s of ['# Algo Lab iteration 29', 'by list rank beats by prediction', '13.6%', '| P4 |', '✗ z']) assert.ok(md.includes(s), s);
});
