import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { I31_ITERATION } from '../lib/ml/iter31Meta';
import { buildIter31, type Iter31 } from '../lib/ml/iter31';
import type { I22P } from '../lib/ml/iter22';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';

test('iter31: newest on the Run button; workflow, route and Python agree; no Dhan; never above the max risk', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I31_ITERATION', '/api/algo/iter31']);
  assert.ok(card.includes('cur.iteration === I31_ITERATION ? undefined'), 'nothing blocks it');
  const py = readFileSync('scripts/ml_iter31.py', 'utf8');
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(py)![1]), I31_ITERATION);
  assert.ok(py.includes('CAP = 4') && py.includes('FLOOR, 1.0)'));
  const wf = readFileSync('.github/workflows/algo-lab-31.yml', 'utf8');
  for (const s of ['grid-i26 daily-i26', 'grid-tp2 daily-tp2', 'scripts/ml_iter31.py ml-data ${{ matrix.shard }}', 'scripts/ml_iter31.py ml-data merge', 'scripts/ml-iter31-upload.ts', 'ml-iter31-status.ts', 'dataset done', 'i31-*', 'algo-iter-31-'])
    assert.ok(wf.includes(s), s);
  assert.ok(!wf.includes('DHAN') && !/iter29|i29/.test(wf));
  assert.ok(readFileSync('app/api/algo/iter31/route.ts', 'utf8').includes("'algo-lab-31.yml'"));
  for (const f of ['scripts/ml-iter31-upload.ts', 'scripts/ml-iter31-status.ts', 'app/api/algo/iter31/route.ts']) assert.ok(!/29/.test(readFileSync(f, 'utf8')), f);
});

test('iter31: the filed result and its Markdown', () => {
  const p: I22P = { n: 300, netR: 0.08, t: 2.6, sumR: 24, rMonth: 4.1, maxDD: 16, pain: 1.5, worstMonth: -5, monthsGreen: 22, months: 36 };
  const row = (id: string) => ({ id, name: `size ${id}`, dev: p, exam: p, shadow: p, all: p, untouched: p, byMonth: { '2026-07': 2.4 }, draws: { main: 0.091 }, money: { perMonth: 570 }, size: { mean: 0.71, max: 1, half: 0.6 },
    perRisked: { dev: 0.091, exam: 0.05, all: 0.08, untouched: 0.1 }, twins: id === 'FULL' ? null : 0.97, atSameDrop: 4.9 });
  const res: Iter31 = { iteration: 31, changes: ['x'], table: [row('FULL'), row('PR')], control: 'FULL', draws: ['main'],
    score: { rows: [1, 2, 3, 4, 5].map((fifth) => ({ fifth, n: 90, netR: fifth / 100, win: 0.4 })), corr: 0.05, t: 1.1, knows: false, message: 'A higher score does not reliably mean a better trade.' },
    versions: [{ id: 'PR', name: 'By the odds', checks: [{ label: 'z', ok: false }], pass: false, drawsBeating: 2 }], verdict: { pick: null, outcome: 'not-better', message: 'Full size stays.' } };
  const ml = buildIter31({ runId: 'r', createdAt: 0, code: null, iteration: I31_ITERATION, res });
  assert.equal(ml.best, 'FULL');
  const md = mlToMarkdown(ml as unknown as ExportMl);
  for (const s of ['# Algo Lab iteration 31', 'Full size stays.', 'not reliably', '97%', '0.71×', '✗ z', '| PR |']) assert.ok(md.includes(s), s);
});
