import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { I22_ITERATION } from '../lib/ml/iter22Meta';
import { buildIter22, type I22Intraday, type I22P } from '../lib/ml/iter22';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';

test('iter22: the Run button starts iteration 22 first; workflow, route and Python agree', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I22_ITERATION', '/api/algo/iter22']); // the newest iteration is the one Run button
  const py = readFileSync('scripts/ml_iter22.py', 'utf8');
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(py)![1]), I22_ITERATION);
  const wf = readFileSync('.github/workflows/algo-lab-22.yml', 'utf8');
  for (const s of ['STATUS: iter22', 'HANDOFF_BANDS: wide', 'BAND: wide', 'universe: [narrow, wide]', 'scripts/ml_iter22.py ml-data swing',
    'scripts/ml_iter22.py ml-data merge', 'scripts/ml-iter22-upload.ts', 'pattern: i22-*']) assert.ok(wf.includes(s), s);
  assert.ok(!/iter20|i20[is]?[-.]/.test(wf), 'nothing of iteration 20 left in the workflow');
  const route = readFileSync('app/api/algo/iter22/route.ts', 'utf8');
  assert.ok(route.includes("'algo-lab-22.yml'") && route.includes('I22_STATUS_KEY'));
  for (const n of [17, 18, 19, 20, 21]) assert.ok(readFileSync(`app/api/algo/iter${n}/route.ts`, 'utf8').includes('I22_STATUS_KEY'), `iteration ${n} waits for 22`);
  const grid = readFileSync('scripts/ml-iter18-grid.ts', 'utf8');
  assert.ok(grid.includes('plain: ITER22'));
});

test('iter22: the filed result and its Markdown carry both parts', () => {
  const p: I22P = { n: 300, netR: 0.06, t: 2.4, sumR: 18, rMonth: 1.2, maxDD: 6, pain: 3, worstMonth: -4, monthsGreen: 20, months: 36 };
  const row = (id: string, base: string, universe: string) => ({ id, base, veto: '', universe, name: id, dev: p, exam: p, shadow: p, all: p, untouched: p,
    byMonth: { '2026-07': 3.1 }, draws: { main: { dev: 0.06, exam: 0.05, devRMonth: 1.1 } }, money: { riskInr: 300, perMonth: 360, devPerMonth: 330 } });
  const intra: I22Intraday = {
    table: [row('N1055', 'N1055', 'narrow'), row('W100', 'W100', 'wide')],
    versions: [{ id: 'W100', name: 'W100', checks: [{ label: 'x', ok: true }], pass: true, riskInr: 300 }],
    verdict: { pick: 'W100', size: null, outcome: 'better', message: 'W100 beats Algo Live as now.' }, control: 'N1055', draws: ['main'], stopPct: 1.4,
    period: { from: '2022-01-01', to: '2026-12-10' }, stocks: 1040,
  };
  const ml = buildIter22({ runId: 'r1', createdAt: 0, code: 'abc', iteration: I22_ITERATION, intra, swingMissing: 'The swing part was cancelled.' });
  assert.equal(ml.best, 'W100');
  assert.equal(ml.iter22.swingMissing, 'The swing part was cancelled.');
  const md = mlToMarkdown(ml as unknown as ExportMl);
  for (const s of ['# Algo Lab iteration 22', 'W100 beats Algo Live as now.', '## Intraday: every version', '## Swing\nThe swing part was cancelled.', '2026-07 3.1R']) assert.ok(md.includes(s), s);
});
