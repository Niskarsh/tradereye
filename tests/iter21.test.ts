import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Candles } from '../lib/dhan';
import { toSessions, type Bar } from '../lib/live/enrich';
import { toSlots } from '../lib/setups/engine';
import { roundTripCharges } from '../lib/setups/costs';
import { gridDay, LATE_END, ML_COLS } from '../lib/ml/grid';
import { F_FIRST, F_LAST } from '../lib/ml/iter17';
import { costTicks, I21_COLS, I21_VARIANTS, iter21Day, offsetTicks, simLimitShort } from '../lib/ml/iter21Sim';
import { I21_ITERATION } from '../lib/ml/iter21Meta';
import { buildIter21, type Iter21 } from '../lib/ml/iter21';

const IST = 19800;
const sec = (date: string) => Date.parse(`${date}T09:15:00Z`) / 1000 - IST;
/** a whole session of flat minutes at `px`, with the given minutes replaced */
function flatDay(px: number, edits: Record<number, Partial<Bar>> = {}) {
  const bars: Bar[] = [];
  for (let k = 0; k < 375; k++) bars.push({ t: sec('2025-01-06') + k * 60, o: px, h: px, l: px, c: px, v: 1000, ...edits[k] });
  return toSlots(bars)!;
}
const F = { slip: 1, through: 1, stopPct: 0.04, fast: 0, outSlip: 1 };

test('iter21: the Run button starts iteration 21 first, and the Python side and workflow are the same iteration', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I21_ITERATION', '/api/algo/iter21']); // the newest iteration is the one Run button
  const wf = readFileSync('.github/workflows/algo-lab-21.yml', 'utf8');
  for (const s of ['STATUS: iter21', 'BAND: narrow', 'scripts/ml_iter21.py ml-data merge', 'scripts/ml-iter21-upload.ts', 'name: entry-i21']) assert.ok(wf.includes(s), s);
  const route = readFileSync('app/api/algo/iter21/route.ts', 'utf8');
  assert.ok(route.includes("'algo-lab-21.yml'") && route.includes('I21_STATUS_KEY'));
  const py = readFileSync('scripts/ml_iter21.py', 'utf8');
  assert.equal(Number(py.match(/^ITERATION = (\d+)/m)?.[1]), I21_ITERATION);
  // the Python names its versions the same way (offset then wait)
  assert.deepEqual(I21_VARIANTS.slice(0, 3), ['C10', 'C20', 'C30']);
  assert.ok(py.includes("WAITS = [10, 20, 30]") && py.includes("'C':") && py.includes("'T4':"));
});

test('iter21: the charges in ticks make the old entry break-even', () => {
  const qty = 60, entry = 300;
  const c = costTicks(qty, entry);
  assert.ok(c >= 1);
  // selling c ticks higher and buying back at the old entry covers the charges, c - 1 ticks would not
  assert.ok((c * 0.05) * qty >= roundTripCharges(qty, entry + c * 0.05, entry, -1) - 0.5);
  assert.ok(((c - 1) * 0.05) * qty < roundTripCharges(qty, entry, entry, -1));
  assert.equal(offsetTicks('C', 7), 7); assert.equal(offsetTicks('H', 7), 4); assert.equal(offsetTicks('H', 1), 1);
  assert.equal(offsetTicks('T2', 9), 2); assert.equal(offsetTicks('T4', 1), 4);
});

test('iter21: a limit that price never trades through never fills', () => {
  const day = flatDay(300, { 25: { h: 300.1 } }); // up to the limit, not through it
  const r = simLimitShort(day, 20, 300.1, 303, 297, 60, 3, F, 30);
  assert.ok(Number.isNaN(r.net)); assert.equal(r.fillS, -1);
});

test('iter21: the target zone first cancels the order (the move went without us)', () => {
  const day = flatDay(300, { 22: { l: 296.9 }, 25: { h: 300.5 } });
  assert.ok(Number.isNaN(simLimitShort(day, 20, 300.1, 303, 297, 60, 3, F, 30).net));
});

test('iter21: filled after the wait is no fill; filled inside it runs to the target with the old risk as R', () => {
  const edits = { 35: { h: 300.2 }, 50: { l: 296.9 } };
  const day = flatDay(300, edits);
  assert.ok(Number.isNaN(simLimitShort(day, 20, 300.1, 303, 297, 60, 3, F, 10).net), 'the 10-min wait has ended by minute 35');
  const r = simLimitShort(day, 20, 300.1, 303, 297, 60, 3, F, 20);
  assert.equal(r.fillS, 35);
  const want = ((300.1 - 297) - roundTripCharges(60, 300.1, 297, -1) / 60) / 3;
  assert.ok(Math.abs(r.net - want) < 0.001, `${r.net} vs ${want}`);
});

test('iter21: in the minute it fills the stop counts and the target does not', () => {
  const stopSame = flatDay(300, { 21: { h: 303.2 } });
  assert.ok(simLimitShort(stopSame, 20, 300.1, 303, 297, 60, 3, F, 10).net < -1, 'stopped in the fill minute');
  const tgtSame = flatDay(300, { 21: { h: 300.2, l: 296.9 } });
  const r = simLimitShort(tgtSame, 20, 300.1, 303, 297, 60, 3, F, 10);
  // the target in the fill minute is ignored: held to 15:15 at 300 (1 tick worse), a small loss after charges
  assert.ok(r.net < 0.1 && r.net > -0.2, `${r.net}`);
  assert.ok(LATE_END < 375);
});

function inputs(seed: number, drift = 0) {
  const tick = (x: number) => Math.round(x * 20) / 20;
  const session = (date: string, px: (k: number) => number, rnd = () => 0.5): Bar[] => {
    const out: Bar[] = [];
    for (let k = 0; k < 375; k++) {
      const c = tick(px(k)), o = k ? tick(px(k - 1)) : c;
      out.push({ t: sec(date) + k * 60, o, h: Math.max(o, c) + Math.round(rnd() * 3) * 0.05, l: Math.min(o, c) - Math.round(rnd() * 3) * 0.05, c, v: 5000 });
    }
    return out;
  };
  const b: Bar[] = [];
  for (let i = 0; i < 20; i++) b.push(...session(`2024-12-${String(i + 1).padStart(2, '0')}`, (k) => 300 + Math.sin(k / 6) * 0.6));
  const history = toSessions({ t: b.map((x) => x.t), o: b.map((x) => x.o), h: b.map((x) => x.h), l: b.map((x) => x.l), c: b.map((x) => x.c), v: b.map((x) => x.v) });
  const daily: Candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < 700; i++) { daily.t.push(i); daily.o.push(300); daily.h.push(303); daily.l.push(297); daily.c.push(300); daily.v.push(4e6); }
  let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  let p = 300; const px: number[] = []; for (let k = 0; k < 375; k++) { p = Math.round((p + (rnd() - 0.5) * 1.2 + drift) * 20) / 20; px.push(p); }
  const date = '2025-01-06';
  return { date, history, day: session(date, (k) => px[k], rnd), nifty: session(date, () => 20000), daily };
}

test('iter21: rows are the normal dataset\'s; the control is exactly iteration 10\'s realistic-fill result (nbSx)', () => {
  let n = 0, filled = 0;
  const nb = ML_COLS.indexOf('nbSx') - 2;
  for (const seed of [1, 2, 3, 4, 5, 6]) for (const drift of [0, -0.02, 0.02]) {
    const inp = inputs(seed, drift);
    const base = gridDay(inp), r = iter21Day(inp);
    assert.deepEqual(r.rows, base);
    const byK = new Map(base.map((row) => [row[0], row]));
    for (const rec of r.recs) {
      assert.equal(rec.length, I21_COLS.length - 2);
      const k = rec[0];
      assert.ok(k >= F_FIRST && k <= F_LAST);
      assert.equal(rec[2], byK.get(k)![nb], `ctrl = nbSx at ${k}`);
      for (const x of rec.slice(3)) { n++; if (Number.isFinite(x)) filled++; }
      // a longer wait never fills less
      for (let o = 0; o < 4; o++) {
        const w10 = rec[3 + o * 3], w30 = rec[5 + o * 3];
        if (Number.isFinite(w10)) assert.ok(Number.isFinite(w30));
      }
    }
  }
  assert.ok(n > 100 && filled > 0 && filled < n, `${filled} of ${n} filled`);
});

test('iter21: the result files with the control as the default pick', () => {
  const p = { signals: 10, fills: 6, fillRate: 0.6, rFill: 0.2, sumR: 1.2, rMonth: 0.4, t: 1, hit: 0.5, maxDD: 1, pain: 1.2, worstMonth: -0.5, monthsGreen: 2, months: 3, filledCtrl: 0.1, missedCtrl: 0.3, missed: 4 };
  const res: Iter21 = {
    table: [{ id: 'N1055', name: 'c', dev: p, exam: p, shadow: p, all: p, untouched: p, byMonth: {}, draws: {}, money: { perMonth300: 120 } }],
    versions: [], verdict: { pick: null, outcome: 'not-better', message: 'no' }, selection: { rows: [], message: 'm' },
    check: { signals: 10, missing: 0, simSame: 10, cTicks: { median: 6, p10: 4, p90: 9 } }, control: 'N1055', draws: ['main'],
  };
  const ml = buildIter21({ runId: 'r', createdAt: 1, code: null, iteration: I21_ITERATION, res });
  assert.equal(ml.best, 'N1055'); assert.equal(ml.iteration, 21); assert.equal(ml.strategies?.[0].overall.n, 6);
});
