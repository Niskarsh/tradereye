import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { I27_ITERATION, I27_PER_RISK, I27_RISKS } from '../lib/ml/iter27Meta';
import { I27_SHORTS, tradesOfKeep } from '../lib/ml/iter27Job';
import { EXIT_BY } from '../lib/ml/iter26Exit';
import { buildIter27, type Iter27 } from '../lib/ml/iter27';
import type { I22P } from '../lib/ml/iter22';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';
import { toSessions, type Bar } from '../lib/live/enrich';
import type { Candles } from '../lib/dhan';
import { gridDay } from '../lib/ml/grid';
import { dailyBefore } from '../lib/algoLive/features';

test('iter27: Run button, workflow, route and Python agree; S3 only', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I27_ITERATION', '/api/algo/iter27']);
  assert.ok(card.includes('cur.iteration === I27_ITERATION ? undefined'), 'nothing blocks it');
  const py = readFileSync('scripts/ml_iter27.py', 'utf8');
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(py)![1]), I27_ITERATION);
  assert.ok(py.includes(`RISKS = [${I27_RISKS.join(', ')}]`) && py.includes(`PER_RISK = [${I27_PER_RISK.map((k) => `'${k}'`).join(', ')}]`));
  const wf = readFileSync('.github/workflows/algo-lab-27.yml', 'utf8');
  for (const s of ['--workflow algo-lab-26.yml --status success', 'scripts/ml_iter27.py ml-data keep', 'scripts/ml-iter27-replay.ts', 'scripts/ml_iter27.py ml-data merge', 'scripts/ml-iter27-upload.ts', 'actions: read', 'continue-on-error: true'])
    assert.ok(wf.includes(s), s);
  assert.ok(!wf.includes('DHAN') && !wf.includes('pendingKey'), 'no Dhan token');
  const route = readFileSync('app/api/algo/iter27/route.ts', 'utf8');
  assert.ok(route.includes("'algo-lab-27.yml'") && !route.includes('pendingKey') && !route.includes('inLiveWindow'));
  assert.ok(readFileSync('scripts/ml-iter27-replay.ts', 'utf8').includes('I26_TRADES_KEY'), 'iteration 26\'s trades kept in S3');
});

test('iter27: the columns per size, and which trades are ridden', () => {
  assert.equal(I27_SHORTS.length, I27_RISKS.length * I27_PER_RISK.length);
  I27_SHORTS.forEach((x, i) => {
    const k = I27_PER_RISK[i % I27_PER_RISK.length];
    assert.equal(x.risk, I27_RISKS[Math.floor(i / I27_PER_RISK.length)]);
    assert.equal(x.target, k.startsWith('tp2') ? 1 : 0.5);
    assert.equal(x.out, k.endsWith('Pos') ? 'position' : 'net');
    assert.equal(x.end, EXIT_BY);
  });
  const t = (day: string, sym: string, time: string) => [day, sym, time, -1, 0.2, 0.5];
  const keep = { main: { strategies: [{ id: 'C', trades: [t('2025-01-02', 'A', '09:35')] }, { id: 'TP2', trades: [t('2025-01-02', 'A', '09:35'), t('2025-01-03', 'B', '09:45')] }, { id: 'W', trades: [t('2025-01-04', 'Z', '09:35')] }], untouched: [{ id: 'TP2', trades: [t('2023-01-02', 'U', '10:05')] }] },
    seed2: { strategies: [{ id: 'C', trades: [t('2025-02-02', 'S', '09:55')] }] } };
  assert.deepEqual(tradesOfKeep(keep).map((x) => `${x.sym}|${x.day}|${x.time}`), ['U|2023-01-02|10:05', 'A|2025-01-02|09:35', 'B|2025-01-03|09:45', 'S|2025-02-02|09:55']);
});

test('iter27: a bigger size is the same trade with more shares: position grows with risk, result moves only by charges', () => {
  const IST = 19800;
  const sec = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00Z`) / 1000 - IST;
  const date = '2025-04-07';
  const bars = (d: string, base: number): Bar[] => Array.from({ length: 375 }, (_, k) => { const c = base + Math.sin(k / 11) * 2; return { t: sec(d, '09:15') + k * 60, o: c, h: c + 0.4, l: c - 0.4, c, v: 900 + (k % 5) * 100 }; });
  const hb = Array.from({ length: 20 }, (_, i) => bars(`2025-03-${String(i + 1).padStart(2, '0')}`, 600)).flat();
  const history = toSessions({ t: hb.map((b) => b.t), o: hb.map((b) => b.o), h: hb.map((b) => b.h), l: hb.map((b) => b.l), c: hb.map((b) => b.c), v: hb.map((b) => b.v) });
  const dc: Candles = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < 700; i++) { dc.t.push(sec('2023-01-02', '09:15') + i * 86400); dc.o.push(600); dc.h.push(606); dc.l.push(594); dc.c.push(600); dc.v.push(2e6); }
  const rows = gridDay({ date, history, day: bars(date, 600), nifty: bars(date, 22000), daily: dailyBefore(dc, date), wide: true, extraShorts: I27_SHORTS });
  assert.ok(rows.length);
  const r = rows.find((x) => x[0] === 20)!, tail = r.slice(r.length - I27_SHORTS.length), at = (risk: number, k: string) => tail[I27_RISKS.indexOf(risk) * I27_PER_RISK.length + I27_PER_RISK.indexOf(k as never)];
  assert.ok(at(50000, 'tp2Pos') > at(300, 'tp2Pos') * 100, `${at(300, 'tp2Pos')} -> ${at(50000, 'tp2Pos')}`);
  assert.ok(Math.abs(at(50000, 'tp2') - at(300, 'tp2')) < 0.2, 'same trade, only the charges differ');
});

test('iter27: the filed result and its Markdown', () => {
  const p: I22P = { n: 300, netR: 0.08, t: 2.6, sumR: 24, rMonth: 1.9, maxDD: 9, pain: 2.7, worstMonth: -5, monthsGreen: 22, months: 36 };
  const row = (risk: number, version: 'C' | 'TP2') => ({ id: `${version}-${risk}`, name: `${version} at ₹${risk}`, dev: p, exam: p, shadow: p, all: p, untouched: p, byMonth: { '2026-07': 2.4 }, draws: { main: 1.9 }, money: { perMonth: Math.round(1.9 * risk) }, risk, version, capital: { max: 90000, p95: 60000 }, orderShare: { median: 0.0004, max: 0.01 } });
  const res: Iter27 = { iteration: 27, changes: ['x'], risks: [300, 10000], draws: ['main'], table: [row(300, 'TP2'), row(300, 'C'), row(10000, 'TP2'), row(10000, 'C')],
    versions: [{ id: 'TP2-10000', name: 'TP2 at ₹10000', checks: [{ label: 'y', ok: true }], pass: true, drawsBeating: 5 }],
    verdict: { pick: 'TP2-10000', outcome: 'scales', message: 'TP2 scales up to ₹10,000 risk a trade.', fitsToday: 1000 } };
  const ml = buildIter27({ runId: 'r', createdAt: 0, code: null, iteration: I27_ITERATION, res });
  assert.equal(ml.best, 'TP2-10000');
  const md = mlToMarkdown(ml as unknown as ExportMl);
  for (const s of ['# Algo Lab iteration 27', 'TP2 scales up to ₹10,000', '₹90,000', '0.040% / 1.000%', '2026-07 2.4R']) assert.ok(md.includes(s), s);
});
