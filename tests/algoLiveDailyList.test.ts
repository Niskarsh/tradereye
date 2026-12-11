import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Candles } from '../lib/dhan';
import { dailyFacts, rankList, type DailyContext } from '../lib/algoLive/dailyList';
import { dailyBefore } from '../lib/algoLive/features';
import type { LiveModel } from '../lib/algoLive/model';

/**
 * Algo Live's TP2 day list: the daily facts the live engine works out (lib/algoLive/dailyList.ts) equal Python's
 * (scripts/ml_iter24.py daily_facts) on a made-up daily.bin with gaps, a split, a late listing, missing Nifty closes and
 * results meetings (tests/fixtures/daily-facts.json, from tests/py/make_daily_facts_fixture.py).
 */
const fx = JSON.parse(readFileSync('tests/fixtures/daily-facts.json', 'utf8')) as {
  dates: string[]; nifty: (number | null)[]; results: Record<string, string[]>; symbols: string[];
  candles: Record<string, [string, number, number, number, number, number][]>; features: string[];
  rows: { day: string; sym: string; facts: (number | null)[] }[];
};
const candles = (sym: string): Candles => {
  const c: Candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (const [d, o, h, l, cl, v] of fx.candles[sym]) { c.t.push(Date.parse(`${d}T09:15:00+05:30`) / 1000); c.o.push(o); c.h.push(h); c.l.push(l); c.c.push(cl); c.v.push(v); }
  return c;
};
const ctx: DailyContext = { dates: fx.dates, nifty: fx.nifty, results: fx.results };

test('day list: every daily fact equals Python\'s (gaps, a split, a late listing, missing Nifty closes, results)', () => {
  const off: string[] = [];
  for (const r of fx.rows) {
    const c = candles(r.sym), k = fx.candles[r.sym].findIndex((x) => x[0] === r.day);
    const f = dailyFacts(dailyBefore(c, r.day), k >= 0 ? c.o[k] : NaN, r.day, ctx, r.sym);
    fx.features.forEach((name, j) => {
      const want = r.facts[j], got = f[name];
      const ok = want === null ? !Number.isFinite(got) : Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want));
      // Python evens out splits with the whole history, so before a later split its logPrice is the adjusted price: the
      // live engine cannot know a split that has not happened (the only fact that differs; scripts/ml-live-check.ts allows it)
      const later = r.sym === 'BONUS' && r.day < fx.dates[fx.dates.length - 3];
      if (!ok && !(later && name === 'logPrice')) off.push(`${r.sym} ${r.day} ${name}: ${got} vs ${want}`);
    });
  }
  assert.equal(off.length, 0, off.slice(0, 12).join('\n'));
  assert.ok(fx.rows.some((r) => r.facts[fx.features.indexOf('resultsToday')] === 1), 'a results day is in the fixture');
  const bonusDay = fx.rows.find((r) => r.sym === 'BONUS' && r.day === fx.dates[fx.dates.length - 3])!;
  assert.ok(Math.abs(bonusDay.facts[fx.features.indexOf('gapU')]!) < 3, 'the day opening on a bonus: its gap is evened out, not a 66% drop');
  assert.ok(fx.rows.some((r) => r.sym === 'BBB' && fx.candles.BBB.every((x) => x[0] !== r.day)), 'a session the stock did not trade is in the fixture');
});

test('day list: ranked best first, the best `top` in, a stock without its open left out', () => {
  // a one-leaf "model" per fact: the score is ret5 (so the ranking is checkable)
  const feat = 'ret5';
  const model = { list: { top: 2, features: [feat], train: null, parity: { rows: [], pred: [], days: [], syms: [], worst: 0 },
    models: [{ baseline: 0, trees: [{ value: [0, 0, 1], feature: [0, 0, 0], threshold: [0, 0, 0], missingLeft: [0, 0, 0], left: [1, 0, 0], right: [2, 0, 0], leaf: [0, 1, 1] }] }] } } as unknown as LiveModel;
  const day = fx.rows.at(-1)!.day;
  const stocks = fx.symbols.map((s) => { const c = candles(s), k = fx.candles[s].findIndex((x) => x[0] === day); return { symbol: s, daily: dailyBefore(c, day), open: s === 'NEWL' ? NaN : k >= 0 ? c.o[k] : NaN }; });
  const r = rankList(model, stocks, day, ctx);
  const newl = r.find((x) => x.symbol === 'NEWL')!;
  assert.equal(newl.rank, null);
  assert.equal(newl.inList, false);
  const ranked = r.filter((x) => x.rank !== null).sort((a, b) => a.rank! - b.rank!);
  assert.equal(ranked.filter((x) => x.inList).length, 2);
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].score! >= ranked[i].score!);
});

test('TP2 model: its dataset comes from the backtest run (My Setups → Re-run), as iteration 10\'s', () => {
  const bt = readFileSync('.github/workflows/setups-backtest.yml', 'utf8');
  for (const s of ['tp2-daily:', 'tp2-dataset:', 'RUN_ID: ${{ inputs.run_id }}-tp2', 'STATUS: tp2', 'name: daily-tp2', 'name: grid-tp2', 'needs: [backtest, models, tp2-dataset]'])
    assert.ok(bt.includes(s), s);
  assert.ok(readFileSync('app/api/setups/run/route.ts', 'utf8').includes('pendingKey(`${runId}${TP2_RUN_SUFFIX}`)'), 'the Re-run leaves the TP2 jobs their token copy');
  assert.ok(readFileSync('scripts/ml-iter18-grid.ts', 'utf8').includes('targets26: ITER26 || TP2'));
  const wf = readFileSync('.github/workflows/algo-live-model-w.yml', 'utf8');
  assert.ok(wf.indexOf('setups-backtest.yml/runs') < wf.indexOf('algo-lab-26.yml/runs'), 'the backtest\'s dataset first');
  assert.ok(wf.includes('name: ${{ steps.src.outputs.grid }}') && wf.includes('name: ${{ steps.src.outputs.daily }}'));
  assert.ok(!readFileSync('app/api/algo-live/model/route.ts', 'utf8').includes("} else if (version === 'w')"), 'TP2 waits for the backtest like iteration 10');
});

test('TP2 2 or 4 a day: the same trees, each cap its own bar; other models untouched', async () => {
  const { applyCap } = await import('../lib/algoLive/model');
  const { tradedModel } = await import('../lib/algoLive/engine');
  const m = { rules: { cap: 2, firstSlot: 20, lastSlot: 100, stopAdr: 0.5, targetAdr: 1, exitSlot: 354, riskInr: 300 }, threshold: 0.06, standAside: false, valTrades: 116, valR: 0.09,
    caps: { '2': { threshold: 0.06, standAside: false, valTrades: 116, valR: 0.09 }, '4': { threshold: 0.04, standAside: false, valTrades: 210, valR: 0.08 } } } as unknown as LiveModel;
  const four = applyCap(m, 4);
  assert.equal(four.rules.cap, 4); assert.equal(four.threshold, 0.04); assert.equal(four.valTrades, 210);
  assert.equal(m.rules.cap, 2, 'the model itself is not changed');
  assert.equal(applyCap(m, 3), m, 'no bar for that cap: as it is');
  const old = { ...m, caps: undefined } as LiveModel;
  assert.equal(applyCap(old, 4), old, 'a TP2 model made before: as it is (2 a day)');
  assert.equal(tradedModel(m, { version: 'w', tp2Cap: 4 })!.rules.cap, 4);
  assert.equal(tradedModel(m, { version: 'narrow', tp2Cap: 4 }), m, 'narrow and wide never take the TP2 switch');
  const ctl = readFileSync('app/api/algo-live/control/route.ts', 'utf8');
  assert.ok(ctl.includes("switch TP2\\'s trades a day after today"), 'not once a trade was sent today');
  for (const f of ['lib/algoLive/runner.ts', 'app/api/algo-live/tick/route.ts', 'app/api/algo-live/state/route.ts'])
    assert.ok(readFileSync(f, 'utf8').includes('tradedModel('), `${f} trades the switched cap`);
});
