import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { I25_ITERATION } from '../lib/ml/iter25Meta';
import { buildIter25, type I25Daily } from '../lib/ml/iter25Result';
import { I25_COLS } from '../lib/ml/iter25';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';

test('iter25: Run button, workflow, route, Python and the data scripts agree', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I25_ITERATION', '/api/algo/iter25']);
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(readFileSync('scripts/ml_iter25.py', 'utf8'))![1]), I25_ITERATION);
  const wf = readFileSync('.github/workflows/algo-lab-25.yml', 'utf8');
  for (const s of ['STATUS: iter25', 'scripts/ml_iter25.py ml-data daily', 'scripts/ml_iter25.py ml-data intra ${{ matrix.shard }}', 'scripts/ml-iter25-upload.ts', 'numba'])
    assert.ok(wf.includes(s), s);
  assert.ok(!/iter23|i23/.test(wf));
  const route = readFileSync('app/api/algo/iter25/route.ts', 'utf8');
  assert.ok(route.includes("'algo-lab-25.yml'"));
  for (const n of [17, 18, 19, 20, 21, 22, 23, 24]) assert.ok(readFileSync(`app/api/algo/iter${n}/route.ts`, 'utf8').includes('I25_STATUS_KEY'), `iteration ${n} knows 25`);
  assert.ok(readFileSync('scripts/ml-iter18-grid.ts', 'utf8').includes('moves25: ITER25'));
  assert.ok(readFileSync('scripts/ml-swing-data.ts', 'utf8').includes('I25_STATUS_KEY'));
  assert.equal(I25_COLS.length, 10);
});

test('iter25: the filed result and its Markdown carry both parts', () => {
  const m = { n: 120, perTrade: 150, t: 2.5, sum: 18000, perMonth: 1800, hit: 0.4, maxDD: 6000, worstMonth: -2000, monthsGreen: 20, months: 36 };
  const blk = { pyramid: m, onePiece: { ...m, perMonth: 900 }, fullSize: { ...m, perMonth: 1200 }, candleTrail: m, randomPerTrade: 10, vsRandom: { perTrade: 140, t: 2.4 } };
  const periods = { dev: blk, exam: blk, untouched: blk, shadow: blk, all: blk };
  const daily: I25Daily = {
    table: [{ id: 'DB2-D-mtf2', version: 'B2-D', mode: 'mtf2', name: 'x', periods, draws: { main: 150 }, checks: [{ label: 'above random', ok: true }], pass: true, holdDays: 6.2 }],
    verdict: { pick: 'DB2-D-mtf2', outcome: 'better', message: 'B with adds of ½ and ¼ passes.' },
    adding: { mtf2: { dev: { pyramid: 1800, onePiece: 900, fullSize: 1200 }, exam: { pyramid: 1, onePiece: 1, fullSize: 1 }, untouched: { pyramid: 1, onePiece: 1, fullSize: 1 }, works: true } },
    details: { 'DB2-D-mtf2': [['2026-11-02', 'ABC', 420, 5]] }, modes: { mtf2: 'MTF 4×, two at a time' }, versions: { 'B2-D': 'Adds of ½ and ¼' },
    periods: { dev: '2021–2024' }, candidates: 5000,
  };
  const intra = { table: [{ id: 'HD', name: 'Decreasing adds', dev: blk, exam: blk, shadow: blk, all: blk, untouched: m, draws: { main: 150 }, checks: [{ label: 'x', ok: false }], pass: false, addingWorks: false, trailBetter: false, byMonth: {} }],
    verdict: { pick: null, outcome: 'no', message: 'No intraday version passes.' }, gate: 1.8, draws: ['main'] };
  const ml = buildIter25({ runId: 'r', createdAt: 0, code: null, iteration: I25_ITERATION, intra, daily });
  assert.equal(ml.best, 'DB2-D-mtf2');
  const md = mlToMarkdown(ml as unknown as ExportMl);
  for (const s of ['# Algo Lab iteration 25', 'passes.', 'MTF 4×, two at a time', 'Adds of ½ and ¼', 'No intraday version passes.', 'ABC', 'Busy-stock bar']) assert.ok(md.includes(s), s);
  const md2 = mlToMarkdown(buildIter25({ runId: 'r', createdAt: 0, code: null, iteration: 25, daily, intradayMissing: 'cancelled' }) as unknown as ExportMl);
  assert.ok(md2.includes('## Intraday\ncancelled'));
});
