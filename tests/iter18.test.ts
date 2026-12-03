import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candles } from '../lib/dhan';
import { toSessions, type Bar } from '../lib/live/enrich';
import { toSlots } from '../lib/setups/engine';
import { onTick, TICK } from '../lib/study/mine';
import { roundTripCharges } from '../lib/setups/costs';
import { FAST_STOP_FRAC, gridDay, liqBand, ML_COLS, NEAR_TARGET_ADR, OPEN_SLIP_TICKS, WIDE_STOP_ADR, LATE_END } from '../lib/ml/grid';
import { F_FIRST, F_LAST, simShort } from '../lib/ml/iter17';
import { I18_FACT_KEYS, I18_STEP_COLS, I18_VP_KEYS, iter18Day, simFrom } from '../lib/ml/iter18';

const IST = 19800;
const sec = (date: string) => Date.parse(`${date}T09:15:00Z`) / 1000 - IST;
const tick = (x: number) => Math.round(x * 20) / 20;
function session(date: string, px: (k: number) => number, rnd = () => 0.5, vol: (k: number) => number = () => 5000): Bar[] {
  const out: Bar[] = [];
  for (let k = 0; k < 375; k++) {
    const c = tick(px(k)), o = k ? tick(px(k - 1)) : c;
    out.push({ t: sec(date) + k * 60, o, h: Math.max(o, c) + Math.round(rnd() * 3) * 0.05, l: Math.min(o, c) - Math.round(rnd() * 3) * 0.05, c, v: vol(k) });
  }
  return out;
}
function inputs(vol: number, seed: number, drift = 0) {
  const b: Bar[] = [];
  for (let i = 0; i < 20; i++) b.push(...session(`2024-12-${String(i + 1).padStart(2, '0')}`, (k) => 300 + Math.sin(k / 6) * 0.6));
  const history = toSessions({ t: b.map((x) => x.t), o: b.map((x) => x.o), h: b.map((x) => x.h), l: b.map((x) => x.l), c: b.map((x) => x.c), v: b.map((x) => x.v) });
  const daily: Candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < 700; i++) { daily.t.push(i); daily.o.push(300); daily.h.push(303); daily.l.push(297); daily.c.push(300); daily.v.push(vol); }
  let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  let p = 300; const px: number[] = []; for (let k = 0; k < 375; k++) { p = Math.round((p + (rnd() - 0.5) * 1.2 + drift) * 20) / 20; px.push(p); }
  const vs: number[] = []; for (let k = 0; k < 375; k++) vs.push(Math.round(2000 + rnd() * 8000));
  const date = '2025-01-06';
  return { date, history, day: session(date, (k) => px[k], rnd, (k) => vs[k]), nifty: session(date, () => 20000), daily };
}
const col = (c: string) => ML_COLS.indexOf(c) - 2;
const at = (rec: number[], c: string) => rec[I18_STEP_COLS.indexOf(c) - 1];
const fOf = (k: number, vol: number) => {
  const band = liqBand(vol);
  return { slip: Math.max(k < 20 ? OPEN_SLIP_TICKS : 1, band.ticks), through: band.ticks, stopPct: band.stopPct, fast: FAST_STOP_FRAC, outSlip: band.ticks };
};

test('iter18: the rows are the normal dataset\'s rows, and every look belongs to one of F\'s moments, in order', () => {
  let looks = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) for (const drift of [0, -0.02, 0.02]) {
    const inp = inputs(4e6, seed, drift);
    const r = iter18Day(inp);
    assert.deepEqual(r.rows, gridDay(inp));
    assert.equal(r.steps.length, r.stepRow.length);
    let prev = -1, prevJ = 0;
    r.steps.forEach((rec, i) => {
      assert.equal(rec.length, I18_STEP_COLS.length - 1);
      const row = r.rows[r.stepRow[i]], k = row[0];
      assert.ok(k >= F_FIRST && k <= F_LAST && k % 10 === 0, 'looks only for F\'s moments');
      const j = at(rec, 'j');
      if (r.stepRow[i] === prev) assert.equal(j, prevJ + 1, 'looks are consecutive'); else assert.equal(j, 1, 'the first look is candle 1');
      prev = r.stepRow[i]; prevJ = j;
      assert.equal(at(rec, 'net0'), row[col('nbSx')], 'no action = F as live on realistic fills (nbSx)');
      assert.equal(at(rec, 'mins'), 10 * j);
      assert.ok(k - 1 + 10 * j < LATE_END - 1);
      assert.equal(Number.isNaN(at(rec, 'be')), at(rec, 'beOk') === 0, 'break-even only when price is past it');
      for (const key of I18_FACT_KEYS) assert.ok(!Number.isNaN(at(rec, key)) || ['dryUp', 'rvol', 'resPerVol', 'prog'].includes(key), `${key} is set`);
      looks++;
    });
  }
  assert.ok(looks > 300, `${looks} looks`);
  assert.ok(I18_VP_KEYS.length >= 10 && I18_VP_KEYS.every((k) => (I18_FACT_KEYS as readonly string[]).includes(k)));
});

test('iter18: on the wide universe (₹250-1000) the no-action result is still nbSx, and the rows stop at 10:55', () => {
  let n = 0;
  for (const seed of [31, 32, 33]) for (const vol of [6e5, 3e6]) {
    const inp = inputs(vol, seed, -0.01);
    // a ₹900 stock: every price scaled by 3
    const up = (b: Bar) => ({ ...b, o: tick(b.o * 3), h: tick(b.h * 3), l: tick(b.l * 3), c: tick(b.c * 3) });
    const daily = { ...inp.daily, o: inp.daily.o.map((x) => x * 3), h: inp.daily.h.map((x) => x * 3), l: inp.daily.l.map((x) => x * 3), c: inp.daily.c.map((x) => x * 3) };
    const w = { ...inp, day: inp.day.map(up), history: inp.history.map((s) => ({ ...s, bars: s.bars.map(up) })), daily, wide: true };
    const r = iter18Day(w);
    assert.deepEqual(r.rows, gridDay(w));
    assert.ok(r.rows.every((row) => row[0] <= 100));
    r.steps.forEach((rec, i) => { assert.equal(at(rec, 'net0'), r.rows[r.stepRow[i]][col('nbSx')]); n++; });
  }
  assert.ok(n > 50, `${n} looks`);
});

test('iter18: simFrom from the entry with the first stop is F\'s own trade; exit now is the close at market after charges', () => {
  let n = 0;
  for (const seed of [11, 12, 13, 14, 15]) for (const vol of [1e6, 4e6, 1.2e7]) {
    const inp = inputs(vol, seed, -0.01);
    const day = toSlots(inp.day)!;
    const adr = 6;
    for (let k = 20; k <= 100; k += 10) {
      const price = day.c[k - 1], f = fOf(k, vol);
      const stop = onTick(price + WIDE_STOP_ADR * adr, 1), tgt = onTick(price - NEAR_TARGET_ADR * adr, -1);
      const v0 = simShort(day, k, price, stop, tgt, 300, f)!;
      const s = simFrom(day, k, v0.entry, v0.dist, v0.qty, stop, tgt, f);
      assert.equal(s.net, v0.net); assert.equal(s.exitS, v0.exitS); assert.equal(s.kind, v0.kind);
      n++;
    }
  }
  assert.ok(n > 50);
  // exit now, by hand, on the first look of a real record
  const inp = inputs(4e6, 3, 0);
  const r = iter18Day(inp), day = toSlots(inp.day)!;
  const i = r.steps.findIndex((rec) => at(rec, 'j') === 2);
  const k = r.rows[r.stepRow[i]][0], price = day.c[k - 1], f = fOf(k, 4e6);
  const adr = 6, stop = onTick(price + WIDE_STOP_ADR * adr, 1), tgt = onTick(price - NEAR_TARGET_ADR * adr, -1);
  const v0 = simShort(day, k, price, stop, tgt, 300, f)!;
  const cj = k - 1 + 20, px = day.c[cj] + TICK * f.outSlip;
  const x = (v0.entry - px) / v0.dist - roundTripCharges(v0.qty, v0.entry, px, -1) / (v0.qty * v0.dist);
  assert.ok(Math.abs(at(r.steps[i], 'x') - x) < 0.001);
  assert.ok(Math.abs(at(r.steps[i], 'cl') - (v0.entry - day.c[cj]) / v0.dist) < 0.001);
});

test('iter18: the trailing stop only ever comes down, and a stop at the entry candle\'s high is never looser than the first', () => {
  for (const seed of [21, 22, 23, 24]) {
    const inp = inputs(4e6, seed, 0.01);
    const day = toSlots(inp.day)!;
    const k = 40, price = day.c[k - 1], f = fOf(k, 4e6);
    const stop = onTick(price + 3, 1), tgt = onTick(price - 3, -1);
    const v0 = simShort(day, k, price, stop, tgt, 300, f)!;
    // a trail that starts at the first stop: whatever it does, it exits no later than the plain trade
    const t = simFrom(day, k, v0.entry, v0.dist, v0.qty, stop, tgt, f, k);
    assert.ok(t.exitS <= v0.exitS);
    if (t.kind === -1) assert.ok(t.net > -1.5, `a trailed stop is never above the first one: ${t.net}R`);
  }
});

test('iter18: no look-ahead: a look\'s facts do not change when the minutes after it change', () => {
  const inp = inputs(4e6, 7, -0.005);
  const a = iter18Day(inp);
  const cut = 200; // minutes after 12:35 replaced
  const day2 = inp.day.map((b, m) => (m <= cut ? b : { ...b, h: b.h + 3, c: b.c + 2, o: b.o + 2, l: b.l + 1, v: b.v * 3 }));
  const b = iter18Day({ ...inp, day: day2 });
  const key = (rows: number[][], rowIx: number, rec: number[]) => `${rows[rowIx][0]}|${at(rec, 'j')}`;
  const later = new Map(b.steps.map((rec, i) => [key(b.rows, b.stepRow[i], rec), rec]));
  let same = 0;
  a.steps.forEach((rec, i) => {
    const k = a.rows[a.stepRow[i]][0], cj = k - 1 + 10 * at(rec, 'j');
    if (cj > cut) return;
    const other = later.get(key(a.rows, a.stepRow[i], rec));
    if (!other) return; // F's trade itself ended differently (its stop / target lie after the cut)
    for (const f of I18_FACT_KEYS) assert.ok(Object.is(at(rec, f), at(other, f)), `${f} at slot ${k} look ${at(rec, 'j')}`);
    same++;
  });
  assert.ok(same > 20, `${same} looks compared`);
});

test('iter18: the Run button starts the iteration the scripts report', async () => {
  const { readFileSync } = await import('node:fs');
  const { I18_ITERATION } = await import('../lib/ml/iter18Meta');
  for (const f of ['../scripts/ml_iter18.py']) {
    const py = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.equal(Number(/^ITERATION = (\d+)/m.exec(py)![1]), I18_ITERATION);
  }
});

test('iter18: the downloaded Markdown carries the verdict, every version, the rule, what the exits did and what they leaned on', async () => {
  const { mlToMarkdown } = await import('../lib/ml/exportMd');
  const p = { n: 100, netR: 0.05, t: 2.1, monthsGreen: 20, monthsTraded: 30, pass: true };
  const row = (id: string, kind: string) => ({ id, arm: 'A', kind, name: id, dev: p, exam: p, untouched: p, gain: kind === 'S' ? 0 : 0.04, pairedT: 2.5, examSumR: 3, perMonthR: 1.2, draws: { main: { n: 100, netR: 0.05, t: 2 } } });
  const md = mlToMarkdown({
    iteration: 18, runId: 'r1', createdAt: 0, strategies: [],
    iter18: {
      table: [row('A_S', 'S'), row('A_X', 'X'), row('A_X0', 'X0'), row('A_R', 'R')],
      verdict: { message: 'No exit version passes', outcome: 'not-better', pick: null, versions: [{ id: 'A_X', name: 'A + dynamic exits', gain: 0.04, checks: [{ label: 'paired t 2.0+', ok: true }], pass: false }], volumePrice: { A: { gap: 0.01, credit: false } } },
      exits: { A_X: { trades: 100, acted: 30, byAction: [{ action: 'x', name: 'Exit at market', n: 20, sumR: 2, saved: 5, savedN: 12, cut: -3, cutN: 8, wouldWin: 9, wouldLose: 11 }], byLook: [{ look: '10 min', n: 5, sumR: 1 }], byHalf: [{ half: '2024 H1', trades: 50, acted: 10, gain: 0.02, right: 6, wrong: 4 }] } },
      missingBands: ['₹250–1000'],
      lean: { X: { vpShare: 0.4, top: [{ f: 'volBias', label: 'Volume on down minutes vs up minutes', share: 0.2, vp: true }] }, X0: null },
      bars: { A_X: [{ month: '2024-01', bar: 0.1 }, { month: '2024-02', bar: null }] },
      settings: { trainMonths: 24, minTrainMonths: 6, barMonths: 6, bars: [0, 0.1], maxLooks: 300000 },
    },
  });
  for (const s of ['## Verdict', 'No exit version passes', '## Every version', '| A_X |', '## The rule, version by version', 'Volume-price on A', '## What the exits did: A_X', 'Exit at market', 'Volume on down minutes', '2024-02 never', '## Settings', '2024 H1', 'Did not finish: ₹250–1000']) assert.ok(md.includes(s), s);
});
