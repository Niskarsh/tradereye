import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diffList, ist, isWeekday, jobShouldRun, memoFor, mergeList, nextToShed, T } from '../lib/worker/plan';
import { DEFAULTS, normalize, tradingOff } from '../lib/automation/switches';
import { Recorder } from '../lib/book/recorder';

test('IST: from UTC, whatever the machine clock says; the job runs 08:30-15:30 IST on weekdays only', () => {
  // 03:10 UTC Mon 21 Dec 2026 = 08:40 IST: the cron line starts it
  const t = ist(Date.parse('2026-12-21T03:10:00Z'));
  assert.deepEqual([t.date, t.hhmm, t.weekday], ['2026-12-21', '08:40', 1]);
  assert.ok(jobShouldRun(t));
  assert.ok(jobShouldRun(ist(Date.parse('2026-12-21T09:59:00Z'))), '15:29 IST still runs');
  assert.ok(!jobShouldRun(ist(Date.parse('2026-12-21T10:00:00Z'))), '15:30 IST: saves and exits');
  assert.ok(!jobShouldRun(ist(Date.parse('2026-12-21T02:59:00Z'))), '08:29 IST: started by a deploy, exits at once');
  // 18:45 UTC Friday = 00:15 IST Saturday; Saturday 10:00 IST: no market day
  const sat = ist(Date.parse('2026-12-25T18:45:00Z'));
  assert.deepEqual([sat.date, sat.weekday, isWeekday(sat)], ['2026-12-26', 6, false]);
  assert.ok(!jobShouldRun(ist(Date.parse('2026-12-26T04:30:00Z'))));
  // 03:20 UTC = 08:50 IST: the day list window opens; 09:15 recording; 09:25 best 50
  assert.equal(ist(Date.parse('2026-12-21T03:20:00Z')).min, T.listFrom);
  assert.equal(ist(Date.parse('2026-12-21T03:45:00Z')).min, T.bookFrom);
  assert.equal(ist(Date.parse('2026-12-21T03:55:00Z')).min, T.bestFifty);
  assert.ok(T.liveTo <= T.jobTo && T.bookTo <= T.jobTo && T.engineTo <= T.jobTo, 'nothing is due after the job exits');
});

test('the 16:00 and 16:30 IST schedules: Monday to Friday, Asia/Kolkata, job "posts"', () => {
  const tf = readFileSync('infra/terraform/social-timer.tf', 'utf8');
  const block = tf.slice(tf.indexOf('resource "aws_scheduler_schedule" "daily_posts"'));
  assert.match(block, /cron\(0,30 16 \? \* MON-FRI \*\)/);
  assert.match(block, /schedule_expression_timezone = "Asia\/Kolkata"/);
  assert.match(block, /job = "posts"/);
  const sh = readFileSync('scripts/deploy-ec2.sh', 'utf8');
  assert.match(sh, /10 3 \* \* 1-5/, 'cron line at 03:10 UTC = 08:40 IST (the machine is on UTC)');
  assert.match(sh, /--stop-exit-codes 0/, 'a clean 15:30 exit is not restarted');
});

test('Order Book list: traded stocks first and always kept; memory sheds the lowest-ranked untraded', () => {
  const ranked = Array.from({ length: 50 }, (_, i) => `S${i + 1}`);
  const m = mergeList(['bonfig', 'S3'], ranked);
  assert.equal(m.length, 50);
  assert.deepEqual(m.slice(0, 3), ['BONFIG', 'S3', 'S1']);
  assert.ok(!m.includes('S50') && m.includes('S49'), 'rank 50 makes room for the traded stock');
  assert.equal(nextToShed(['A', 'B', 'C'], new Set(['C'])), 'B');
  assert.equal(nextToShed(['C'], new Set(['C'])), null);
  const w = (id: string) => ({ securityId: id, symbol: id });
  assert.deepEqual(diffList([w('1'), w('2')], [w('2'), w('3'), w('4')], new Set(['4'])), { add: [w('3')], remove: [w('1')] });
});

test('the day\'s notes start fresh on a new IST day (logs are cleared once a day, never after a restart)', () => {
  const m = { date: '2026-12-22', logsCleared: true, armed: true };
  assert.equal(memoFor(m, '2026-12-22'), m);
  assert.deepEqual(memoFor(m, '2026-12-23'), { date: '2026-12-23' });
  assert.deepEqual(memoFor(null, '2026-12-23'), { date: '2026-12-23' });
});

test('switches: all on by default; trading off today or until turned on', () => {
  assert.deepEqual(normalize(undefined), DEFAULTS);
  assert.deepEqual(normalize({ orderBook: false, junk: 1, trading: 'no' }), { ...DEFAULTS, orderBook: false });
  assert.equal(tradingOff(DEFAULTS, '2026-12-23'), null);
  assert.match(tradingOff({ ...DEFAULTS, tradingOffOn: '2026-12-23' }, '2026-12-23')!, /for today/);
  assert.equal(tradingOff({ ...DEFAULTS, tradingOffOn: '2026-12-22' }, '2026-12-23'), null, 'yesterday\'s "off today" is over');
  assert.match(tradingOff({ ...DEFAULTS, trading: false }, '2026-12-23')!, /switched off \(/);
});

test('an armed close sends nothing while trading is switched off', () => {
  const src = readFileSync('lib/algoLive/close.ts', 'utf8');
  assert.match(src, /const off = tradingOff\(await loadSwitches\(\), date\);/);
  assert.match(src, /if \(trading && picks\.length && s\.armed && !off && /);
});

test('the Order Book page in view mode writes nothing to S3, and saves everything once it takes over', async () => {
  const calls: string[] = [];
  const api = async (path: string) => { calls.push(path); return new Response('{}'); };
  const r = new Recorder(api, { saves: false });
  const priv = r as unknown as { upload(k: string, b: Uint8Array): Promise<void>; saveIndex(): Promise<void>; saveOutcomes(): Promise<void>; saves: boolean };
  await priv.upload('k', new Uint8Array([1]));
  await priv.saveIndex();
  await priv.saveOutcomes();
  assert.deepEqual(calls.filter((c) => c.includes('/api/book/chunk')), []);
  await r.takeOver();
  assert.equal(priv.saves, true);
  await priv.upload('k', new Uint8Array([1]));
  assert.ok(calls.some((c) => c.includes('/api/book/chunk')), 'saves once it records');
});
