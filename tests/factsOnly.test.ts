import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candles } from '../lib/dhan';
import { toSessions, type Bar } from '../lib/live/enrich';
import { gridDay, ML_KEYS } from '../lib/ml/grid';
import { factsAt, padDay } from '../lib/algoLive/features';

/**
 * 8 Dec 2026: Algo Live asks gridDay for one slot's facts only (onlySlot), with the past-sessions part kept between
 * closes. These must be the very numbers the full gridDay (the backtest's) gives, at every slot, on every call.
 */

const IST = 19800;
const sec = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00Z`) / 1000 - IST;
function walk(seed: number, base = 300) {
  let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  let p = base; const px: number[] = []; for (let k = 0; k < 375; k++) { p = Math.round((p + (rnd() - 0.5) * 0.9) * 20) / 20; px.push(p); }
  return { px, rnd };
}
function session(date: string, seed: number, base = 300): Bar[] {
  const { px, rnd } = walk(seed, base), out: Bar[] = [];
  for (let k = 0; k < 375; k++) { const c = px[k], o = k ? px[k - 1] : c; out.push({ t: sec(date, '09:15') + k * 60, o, h: Math.max(o, c) + Math.round(rnd() * 3) * 0.05, l: Math.min(o, c) - Math.round(rnd() * 3) * 0.05, c, v: 500 + Math.floor(rnd() * 1500) }); }
  return out;
}
const histOf = (seed: number) => {
  const b: Bar[] = [];
  for (let i = 0; i < 22; i++) b.push(...session(`2025-03-${String(i + 1).padStart(2, '0')}`, seed * 100 + i));
  return toSessions({ t: b.map((x) => x.t), o: b.map((x) => x.o), h: b.map((x) => x.h), l: b.map((x) => x.l), c: b.map((x) => x.c), v: b.map((x) => x.v) });
};
const dailyOf = (seed: number): Candles => {
  const c: Candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < 900; i++) { c.t.push(sec('2022-06-01', '09:15') + i * 86400); c.o.push(300 + Math.sin((i + seed) / 9) * 4); c.h.push(305 + Math.sin((i + seed) / 9) * 4); c.l.push(296 + Math.sin((i + seed) / 9) * 4); c.c.push(301 + Math.sin((i + seed) / 7) * 4); c.v.push(6e5 + (i % 7) * 1e4); }
  return c;
};
const same = (a: number, b: number) => (Number.isNaN(a) && Number.isNaN(b)) || a === b;

test('facts-only = the full gridDay facts, at every trading slot, on repeated calls (cache) too', () => {
  const date = '2025-04-01';
  for (const seed of [1, 2, 3]) {
    const history = histOf(seed), daily = dailyOf(seed), today = session(date, 900 + seed), nifty = session(date, 77, 22000);
    for (const k of [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]) {
      // the backtest's way: the whole day, padded as live pads it, every row
      const full = gridDay({ date, history, day: padDay(today, k), nifty: padDay(nifty, k), daily }).find((r) => r[0] === k);
      for (let rep = 0; rep < 2; rep++) {
        const live = factsAt({ date, history, today, nifty, daily }, k);
        assert.equal(!!live, !!full, `seed ${seed} slot ${k}`);
        if (!full || !live) continue;
        ML_KEYS.forEach((f, i) => assert.ok(same(live[f], full[1 + i]), `seed ${seed} slot ${k} ${f}: ${live[f]} vs ${full[1 + i]}`));
      }
    }
  }
});

test('facts-only leaves the labels unknown and never reads past its slot', () => {
  const date = '2025-04-01', history = histOf(5), daily = dailyOf(5), today = session(date, 905), nifty = session(date, 78, 22000);
  const rows = gridDay({ date, history, day: padDay(today, 40), nifty: padDay(nifty, 40), daily, onlySlot: 40 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0][0], 40);
  assert.ok(rows[0].slice(1 + ML_KEYS.length).every((x) => Number.isNaN(x)));
  // the minutes after the slot do not matter
  const other = today.map((b, i) => (i >= 40 ? { ...b, c: b.c + 5, h: b.h + 5 } : b));
  const a = factsAt({ date, history, today, nifty, daily }, 40)!, b = factsAt({ date, history, today: other, nifty, daily }, 40)!;
  for (const f of ML_KEYS) assert.ok(same(a[f], b[f]), f);
});
