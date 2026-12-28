import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Candles } from '../lib/dhan';
import { judgeSetup, tagDay, tagSummary, usualRange } from '../lib/live/setupTag';
import { monthSheetTitle } from '../lib/live/time';
import { DEFAULTS, normalize } from '../lib/automation/switches';

const D = '2026-12-28', sec = (t: string, d = D) => Date.parse(`${d}T${t}:00+05:30`) / 1000;
/** [time, open, high, low, close] */
const day = (rows: [string, number, number, number, number][]): Candles => ({ t: rows.map((r) => sec(r[0])), o: rows.map((r) => r[1]), h: rows.map((r) => r[2]), l: rows.map((r) => r[3]), c: rows.map((r) => r[4]), v: rows.map(() => 1) });
const daily = (range: number, today = 999): Candles => { const n = Array.from({ length: 12 }, (_, i) => i); return { t: n.map((i) => sec('00:00') - (12 - i) * 86400).concat(sec('00:00')), o: n.map(() => 100).concat(0), h: n.map(() => 100 + range).concat(today), l: n.map(() => 100).concat(0), c: n.map(() => 100).concat(0), v: n.map(() => 1).concat(1) }; };
const at = (t: string) => Date.parse(`${D}T${t}+05:30`);
const judge = (direction: 'LONG' | 'SHORT', entry: number, rows: [string, number, number, number, number][], t = '09:36:54') => judgeSetup({ direction, entryMs: at(t), entry, day: day(rows), adr: 10 }).tag;

test('with today\'s move is momentum, against it reversal, for both sides', () => {
  const down: [string, number, number, number, number][] = [['09:15', 100, 100, 97, 97], ['09:35', 97, 97, 95, 95]];
  assert.deepEqual([judge('SHORT', 95, down), judge('LONG', 95, down)], ['momentum', 'reversal']);
  const up: [string, number, number, number, number][] = [['09:15', 100, 104, 100, 104]];
  assert.deepEqual([judge('SHORT', 104, up), judge('LONG', 104, up)], ['reversal', 'momentum']);
});

test('flat at the entry: a failed pop shorted near the open is a reversal; no clear swing is left to him', () => {
  assert.equal(judge('SHORT', 100.2, [['09:15', 100, 105, 99.8, 104], ['09:30', 104, 104, 100, 100.2]]), 'reversal');
  assert.equal(judge('LONG', 100.2, [['09:15', 100, 105, 99.8, 104], ['09:30', 104, 104, 100, 100.2]]), 'momentum');
  assert.equal(judge('SHORT', 100.2, [['09:15', 100, 101, 99, 100]]), null);
  assert.equal(judge('SHORT', 100, [['09:15', 100, 104, 96.5, 100]]), null, 'swung both ways about the same');
});

test('nothing after the entry counts: neither the entry\'s own minute nor the day\'s range', () => {
  assert.equal(judge('SHORT', 100, [['09:15', 100, 100.5, 99.8, 100], ['09:36', 100, 130, 60, 60], ['10:00', 60, 60, 50, 50]]), null);
  assert.equal(usualRange(daily(4), D), 4);
  assert.equal(usualRange({ ...daily(4), t: daily(4).t.map((t) => t + 9 * 86400) }, D), 0, 'too few days before it');
  assert.match(judgeSetup({ direction: 'SHORT', entryMs: at('09:15:20'), entry: 1, day: day([['09:15', 1, 1, 1, 1]]), adr: 1 }).why, /no closed candle/);
});

test('a day: untagged trades are tagged on every row, his own tags kept and compared, other days untouched', async () => {
  const H = ['TradeGroupId', 'Date (IST)', 'Time (IST)', 'Symbol', 'OrderType', 'Price', 'Setup'];
  const cells = [
    ['a', D, '13:21:39', 'AAA', 'BUY', '93', ''], ['a', D, '9:36:54', 'AAA', 'SELL', '95', ''],
    ['b', D, '09:40:00', 'BBB', 'BUY', '95', 'momentum'], ['c', D, '09:40:00', 'CCC', 'SELL', '95', ''], ['z', '2026-12-24', '09:40:00', 'AAA', 'SELL', '95', ''],
  ];
  const wrote: { range: string; values: unknown[][] }[] = [];
  const sheets = { listTabs: async () => [{ title: monthSheetTitle(D) }], ensureTab: async () => ({ headers: H }), readAll: async () => ({ headers: H, rows: cells.map((c, i) => ({ rowNumber: i + 2, cells: c })) }), updateRanges: async (u: typeof wrote) => { wrote.push(...u); } };
  const r = await tagDay({ sheets: sheets as never, candles: async (s) => { if (s === 'CCC') throw new Error('Dhan did not answer'); return { day: day([['09:15', 100, 100, 97, 97]]), daily: daily(10) }; } }, D);
  assert.deepEqual(wrote, [{ range: `'${monthSheetTitle(D)}'!G2`, values: [['momentum']] }, { range: `'${monthSheetTitle(D)}'!G3`, values: [['momentum']] }], 'direction from the first fill, not the first row');
  assert.deepEqual(r.kept.map((x) => [x.symbol, x.tag, x.app]), [['BBB', 'momentum', 'reversal']]);
  const s = tagSummary(r);
  for (const w of ['tagged AAA momentum', '1 already tagged, left as it is', 'the chart reads differently on BBB (reversal)', 'not tagged: CCC (Dhan did not answer)']) assert.ok(s.includes(w), s);
});

test('16:00: on by default with its own switch, before the posting and never in its way', () => {
  assert.equal(DEFAULTS.setupTags, true);
  assert.equal(normalize({ trading: true }).setupTags, true, 'on for settings saved before it existed');
  const src = readFileSync('scripts/posts.ts', 'utf8');
  assert.ok(src.includes('await tagSetups(); await run();'));
});
