import test from 'node:test';
import assert from 'node:assert/strict';
import { modelMonths } from '../lib/algoLive/modelMonth';

const at = (s: string) => Date.parse(`${s}+05:30`);

test('next month only once this month\'s last session is over', () => {
  assert.deepEqual(modelMonths(at('2026-11-30T11:30:00')), { current: '2026-11', next: '2026-12', nextAllowed: false });
  assert.equal(modelMonths(at('2026-11-30T15:31:00')).nextAllowed, true);
  assert.equal(modelMonths(at('2026-11-27T16:00:00')).nextAllowed, false); // a Friday with Monday 30th still to come
  assert.equal(modelMonths(at('2026-10-31T10:00:00')).nextAllowed, true); // Saturday after the last weekday
  assert.deepEqual(modelMonths(at('2026-12-31T16:00:00')), { current: '2026-12', next: '2027-01', nextAllowed: true });
});
