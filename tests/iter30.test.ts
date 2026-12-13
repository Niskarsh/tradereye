import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { I30_ITERATION } from '../lib/ml/iter30Meta';
import { buildIter30, type I30Daily } from '../lib/ml/iter30Result';
import { parseMtfLeverage } from '../lib/dhan';
import { runIter19Data } from '../lib/ml/swingJob';
import { mlToMarkdown, type ExportMl } from '../lib/ml/exportMd';

test('iter30: Run button, workflow, route, Python and the data script agree', () => {
  const card = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const first = /export const RUNNABLE = \[\s*\{ iteration: (\w+), route: '([^']+)'/.exec(card)!;
  assert.deepEqual([first[1], first[2]], ['I30_ITERATION', '/api/algo/iter30']);
  assert.ok(card.includes('r.iteration !== I27_ITERATION && r.iteration !== I28_ITERATION'), 'runs that never use Dhan do not block it');
  assert.equal(Number(/^ITERATION = (\d+)/m.exec(readFileSync('scripts/ml_iter30.py', 'utf8'))![1]), I30_ITERATION);
  const wf = readFileSync('.github/workflows/algo-lab-30.yml', 'utf8');
  for (const s of ['STATUS: iter30', 'scripts/ml_iter30.py ml-data', 'scripts/ml-iter30-upload.ts', 'numba', 'name: daily-i30']) assert.ok(wf.includes(s), s);
  assert.ok(!/iter25|i25|HANDOFF_BANDS/.test(wf));
  const route = readFileSync('app/api/algo/iter30/route.ts', 'utf8');
  assert.ok(route.includes("'algo-lab-30.yml'") && route.includes('usesDhan(await getJson<RunStatus>(store, I25_STATUS_KEY))') && route.includes('I26_STATUS_KEY'));
  for (const n of [24, 25, 26]) assert.ok(readFileSync(`app/api/algo/iter${n}/route.ts`, 'utf8').includes('I30_STATUS_KEY'), `iteration ${n} knows 30`);
  const sd = readFileSync('scripts/ml-swing-data.ts', 'utf8');
  assert.ok(sd.includes("'iter30' ? I30_STATUS_KEY") && sd.includes('mtf: true') && /dataset done/.test(sd));
  const py = readFileSync('scripts/ml_iter30.py', 'utf8');
  assert.ok(py.includes('MAX_DROP = 6_000.0') && py.includes("'pass': mm['cash'] and"), 'the rule: drop at most ₹6,000, only cash passes');
});

test('iter30: Dhan\'s MTF list is read by security id and lands in daily.json', async () => {
  const det = 'EXCH_ID,SEGMENT,SECURITY_ID,INSTRUMENT,UNDERLYING_SYMBOL,MTF_LEVERAGE\nNSE,E,11,EQUITY,AAA,4.00\nNSE,E,22,EQUITY,BBB,\nBSE,E,11,EQUITY,AAA,5\nNSE,E,33,EQUITY,CCC,2.5\nNSE,D,44,FUTSTK,AAA,4\n';
  assert.deepEqual([...parseMtfLeverage(det)], [['11', 4], ['33', 2.5]]);
  assert.throws(() => parseMtfLeverage('EXCH_ID,SEGMENT\nNSE,E\n'));
  const files = new Map<string, Uint8Array>();
  const store = { get: async (k: string) => files.get(k), put: async (k: string, b: Uint8Array) => { files.set(k, b); } };
  const csv = 'SEM_EXM_EXCH_ID,SEM_SEGMENT,SEM_SMST_SECURITY_ID,SEM_INSTRUMENT_NAME,SEM_TRADING_SYMBOL,SEM_SERIES\nNSE,E,11,EQUITY,AAA,EQ\nNSE,E,22,EQUITY,BBB,EQ\nNSE,E,33,EQUITY,CCC,EQ\n';
  const daily = async (q: { securityId: string; from: string; to: string }) => {
    const from = Date.parse(`${q.from}T04:00:00Z`) / 1000, to = Date.parse(`${q.to}T04:00:00Z`) / 1000;
    const d = { t: [] as number[], o: [] as number[], h: [] as number[], l: [] as number[], c: [] as number[], v: [] as number[] };
    for (let x = from; x < to; x += 86400) { d.t.push(x); d.o.push(300); d.h.push(303); d.l.push(297); d.c.push(300); d.v.push(4e6); }
    return d;
  };
  const dir = join(mkdtempSync(join(tmpdir(), 'i30-')), 'ml-data');
  let t = Date.parse('2026-12-06T20:00:00+05:30');
  await runIter19Data('r', t, { store, dhan: { daily }, fetchText: async (u: string) => (u.includes('detailed') ? det : csv), dir, now: () => (t += 1), minGapMs: 0, results: false, mtf: true, donePhase: 'x (dataset done)' });
  const head = JSON.parse(readFileSync(join(dir, 'daily.json'), 'utf8'));
  assert.deepEqual(head.mtf, { AAA: 4, CCC: 2.5 });
  assert.deepEqual(head.notes.mtf, { ok: true, stocks: 2 });
  // the list unreadable: the run goes on, "mtf" is null (Python leaves the funded-stocks row out)
  const dir2 = join(mkdtempSync(join(tmpdir(), 'i30-')), 'ml-data');
  await runIter19Data('r', t, { store, dhan: { daily }, fetchText: async (u: string) => { if (u.includes('detailed')) throw new Error('HTTP 403'); return csv; }, dir: dir2, now: () => (t += 1), minGapMs: 0, results: false, mtf: true });
  assert.equal(JSON.parse(readFileSync(join(dir2, 'daily.json'), 'utf8')).mtf, null);
});

test('iter30: the filed result and its Markdown', () => {
  const m = { n: 120, perTrade: 150, t: 2.5, sum: 18000, perMonth: 400, hit: 0.4, maxDD: 3000, worstMonth: -2000, monthsGreen: 20, months: 36 };
  const blk = { pyramid: m, randomPerTrade: 10, vsRandom: { perTrade: 140, t: 2.4 } };
  const periods = { dev: blk, exam: blk, untouched: blk, shadow: blk, all: blk };
  const row = (id: string, mode: string, cash: boolean) => ({ id, version: id.split('·')[0], mode, name: id, periods, draws: { main: 150 }, checks: [{ label: 'worst drop', ok: true }], pass: cash, holdDays: 9.1, worstDrop: 3400, worstDropPct: 17, cash });
  const daily: I30Daily = {
    table: [row('B2-T·cash3', 'cash3', true), row('B2-T·mtfE3', 'mtfE3', false)],
    verdict: { pick: 'B2-T·cash3', outcome: 'better', message: 'Without a loan: B2-T passes.' },
    adding: { 'B2-T·cash3': { dev: { pyramid: 400, fullSize: 380 }, exam: { pyramid: 1, fullSize: 2 }, untouched: { pyramid: 1, fullSize: 1 }, addsNeeded: false } },
    details: { 'B2-T·cash3': [['2026-11-02', 'ABC', 420, 5]] }, modes: { cash3: '₹20,000 cash, three at a time', mtfE3: 'MTF funded' }, versions: { 'B2-T': 'Trail 1.5 units' },
    mtfStocks: 1100, periods: { dev: '2018-01 to 2026-04' }, candidates: 5000,
  };
  const ml = buildIter30({ runId: 'r', createdAt: 0, code: null, iteration: I30_ITERATION, daily });
  assert.equal(ml.best, 'B2-T·cash3');
  const md = mlToMarkdown(ml as unknown as ExportMl);
  for (const s of ['# Algo Lab iteration 30', 'Without a loan: B2-T passes.', '₹3,400 (17%)', 'MTF, comparison', 'Are the adds needed?', 'ABC', '1100']) assert.ok(md.includes(s), s);
  assert.ok(mlToMarkdown(buildIter30({ runId: 'r', createdAt: 0, code: null, iteration: 30, dailyMissing: 'cancelled' }) as unknown as ExportMl).includes('## Result\ncancelled'));
});
