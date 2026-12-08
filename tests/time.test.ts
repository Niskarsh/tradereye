import test from 'node:test';
import assert from 'node:assert/strict';
import { IST_OFFSET_MS, istParts } from '../lib/live/time';

/** what istParts gave before 8 Dec 2026 (one Date per call): the fast path must give exactly this */
function reference(ms: number) {
  const t = new Date(ms + IST_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = t.getUTCFullYear(), mo = t.getUTCMonth() + 1, d = t.getUTCDate(), hh = t.getUTCHours(), mm = t.getUTCMinutes(), ss = t.getUTCSeconds();
  return { y, mo, d, hh, mm, ss, dateKey: `${y}-${pad(mo)}-${pad(d)}`, minuteOfDay: hh * 60 + mm, weekday: t.getUTCDay() };
}

test('istParts (fast path) = the Date-based answer, everywhere', () => {
  let s = 7;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const cases = [0, 1, 999, 1000, 59_999, 60_000, Date.parse('2026-12-08T03:59:59.999Z'), Date.parse('2026-12-08T04:05:00Z'), Date.parse('2026-12-31T18:29:59.999Z'), Date.parse('2026-12-31T18:30:00Z'),
    Date.parse('2024-02-28T18:30:00Z'), Date.parse('2024-02-29T18:29:59Z'), 1765166100_000.5, NaN, -1, Infinity];
  for (let i = 0; i < 20_000; i++) cases.push(Math.floor(rnd() * 2_000_000_000_000) + (i % 3 ? 0 : rnd()));
  for (const ms of cases) assert.deepEqual(istParts(ms), reference(ms), `at ${ms}`);
});
