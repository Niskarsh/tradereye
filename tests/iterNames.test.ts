import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ITER_NAMES, iterLabel } from '../lib/ml/iterNames';

/** every iteration the Run button can start has a short name, so the pickers never fall back to a bare number */
test('every runnable iteration has a name', () => {
  const src = readFileSync('components/algo/RunIterationCard.tsx', 'utf8');
  const its = [...src.matchAll(/from '@\/lib\/ml\/iter(\d+)Meta'/g)].map((m) => Number(m[1]));
  assert.ok(its.length > 0);
  for (const n of its) assert.ok(ITER_NAMES[n], `iteration ${n} has no name in lib/ml/iterNames.ts`);
  for (let n = 1; n <= Math.max(...its); n++) assert.ok(ITER_NAMES[n], `iteration ${n} has no name`);
});

test('labels', () => {
  assert.equal(iterLabel(29), 'Iteration 29 · Intraday · TP2: which stocks get the free slots');
  assert.equal(iterLabel(26, '2026-12-11-04-44-h65k'), 'Iteration 26 · Intraday · TP2 re-check with the 15:09 exit');
  assert.equal(iterLabel(999), 'Iteration 999');
});
