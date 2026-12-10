import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { I26_ITERATION } from '../lib/ml/iter26Meta';
import { buildIter26, type Iter26 } from '../lib/ml/iter26';
import type { I22P } from '../lib/ml/iter22';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';
import type { Candles } from '../lib/dhan';
import { toSessions, type Bar } from '../lib/live/enrich';
import { gridDay, LATE_END, ML_COLS } from '../lib/ml/grid';
import { EXIT_BY, EXIT_SHORTS, slotOf } from '../lib/ml/iter26Exit';
import { dailyBefore } from '../lib/algoLive/features';
import { I26_TARGETS, I26_TARGET_COLS } from '../lib/ml/iter26Meta';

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
  assert.ok(readFileSync('scripts/ml-iter18-grid.ts', 'utf8').includes('targets26: ITER26'));
  const py = readFileSync('scripts/ml_iter26.py', 'utf8');
  for (const c of I26_TARGET_COLS) assert.ok(py.includes(`'${c}'`), c);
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

test('iter26: the 2R / 3R columns are F\'s realistic short with only the target moved, and change nothing else', () => {
  const IST = 19800;
  const sec = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00Z`) / 1000 - IST;
  const date = '2025-04-07';
  const bars = (d: string, base: number, drift: number): Bar[] => Array.from({ length: 375 }, (_, k) => { const c = base - drift * k + Math.sin(k / 11) * 2; return { t: sec(d, '09:15') + k * 60, o: c, h: c + 0.4, l: c - 0.4, c, v: 900 + (k % 5) * 100 }; });
  const hb = Array.from({ length: 20 }, (_, i) => bars(`2025-03-${String(i + 1).padStart(2, '0')}`, 600, 0)).flat();
  const history = toSessions({ t: hb.map((b) => b.t), o: hb.map((b) => b.o), h: hb.map((b) => b.h), l: hb.map((b) => b.l), c: hb.map((b) => b.c), v: hb.map((b) => b.v) });
  const dc: Candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < 700; i++) { dc.t.push(sec('2023-01-02', '09:15') + i * 86400); dc.o.push(600); dc.h.push(606); dc.l.push(594); dc.c.push(600); dc.v.push(2e6); }
  const inp = { date, history, day: bars(date, 600, 0.05), nifty: bars(date, 22000, 0), daily: dailyBefore(dc, date), wide: true };
  const plain = gridDay(inp), half = gridDay({ ...inp, extraTargets: [0.5, ...I26_TARGETS] });
  assert.ok(plain.length > 0 && plain.length === half.length);
  const nbSx = ML_COLS.indexOf('nbSx') - 2; // rows have no sym / date columns
  plain.forEach((r, i) => {
    assert.deepEqual(half[i].slice(0, r.length), r, 'the usual columns are unchanged');
    assert.equal(half[i].length, r.length + 3);
    assert.equal(half[i][r.length], r[nbSx], 'a ½-range target is nbSx itself');
  });
  // the 15:09 re-check's columns: at the usual end they are the run's own columns; out by 15:09 they differ only by the exit
  const ex = gridDay({ ...inp, extraTargets: [...I26_TARGETS], extraShorts: EXIT_SHORTS.map(({ target, end }) => ({ target, end })) });
  ex.forEach((r, i) => {
    const n = plain[i].length, tail = r.slice(n + I26_TARGETS.length);
    assert.equal(tail[0], plain[i][nbSx], '1R at 15:15 = nbSx');
    assert.equal(tail[1], r[n], '2R at 15:15 = nbSx2');
  });
  // a sideways day (no stop or target hit): the trade is still open at the end, so 15:09 and 15:15 exit at different closes
  const flat = gridDay({ ...inp, day: bars(date, 600, 0), extraShorts: EXIT_SHORTS.map(({ target, end }) => ({ target, end })) });
  assert.ok(flat.some((r) => r.at(-2) !== r.at(-4)), 'a trade still open exits at 15:09, not 15:15');
  assert.equal(EXIT_BY, LATE_END - 6);
  assert.equal(slotOf('09:35'), 20);
  // a day that keeps falling: the farther targets make more on the early shorts
  const early = half.find((r) => r[0] === 20)!;
  assert.ok(early[plain[0].length + 2] > early[plain[0].length], `${early.slice(-3)}`);
});

test('data steps: the progress line says where the candles came from', async () => {
  const { dailyPhase } = await import('../lib/ml/swingJob');
  assert.equal(dailyPhase(2400, 50), 'Daily candles of every NSE stock since 2015: 2,400 from S3, 50 topped up from Dhan');
  const job = readFileSync('lib/ml/iter18Job.ts', 'utf8');
  assert.ok(job.includes('if (saved?.complete) { monthsS3++; return saved.c; }') && job.includes('from S3, ${monthsDhan'));
});

test('iter26 15:09 re-check: the route, the workflow and the Run card agree', () => {
  const route = readFileSync('app/api/algo/iter26/route.ts', 'utf8');
  assert.ok(route.includes("const RECHECK = 'algo-lab-26-exit.yml'") && route.includes('if (body.recheck === true) return recheck();'));
  const wf = readFileSync('.github/workflows/algo-lab-26-exit.yml', 'utf8');
  for (const s of ['--workflow algo-lab-26.yml --status success', "-p 'i26-main' -p 'i26-seed*'", 'scripts/ml_iter26_exit.py ml-data trades', 'scripts/ml-iter26-exit.ts', 'scripts/ml_iter26_exit.py ml-data merge', 'scripts/ml-iter26-upload.ts', 'actions: read'])
    assert.ok(wf.includes(s), s);
  assert.ok(!wf.includes('DHAN'), 'no Dhan token');
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  assert.ok(card.includes('onClick={() => start(true)}') && card.includes('onClick={() => start()}'));
  assert.ok(readFileSync('lib/ml/iter26Exit.ts', 'utf8').includes('dataset done'), 'other runs may start alongside it');
});
