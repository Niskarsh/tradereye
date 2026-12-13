/**
 * Algo Lab iteration 29, last step: files ml-data/i29d.json (scripts/ml_iter29.py) in the iteration ledger, where Algo Lab can
 * open it. It is not added to the run index, so it never becomes "the latest backtest" for My Setups or for Algo Live.
 */
import { existsSync, readFileSync } from 'node:fs';
import { getChunk, putChunk } from '../lib/book/s3';
import { ML_LEDGER_KEY, getJson, mlIterKey, putJson, type RunStatus } from '../lib/setups/store';
import { ledgerEntry, type LedgerEntry } from '../lib/ml/ledger';
import { I29_ITERATION, I29_STATUS_KEY } from '../lib/ml/iter29Meta';
import { buildIter29 } from '../lib/ml/iter29Result';

const store = { get: getChunk, put: putChunk };

async function finish(runId: string, state: 'done' | 'failed', message: string) {
  const prev = await getJson<RunStatus>(store, I29_STATUS_KEY).catch(() => undefined);
  await putJson(store, I29_STATUS_KEY, { runId, state, startedAt: prev?.startedAt ?? Date.now(), updatedAt: Date.now(), finishedAt: Date.now(), message } satisfies RunStatus);
  console.log(message);
}

async function main() {
  const runId = process.env.RUN_ID ?? '', dir = process.env.ML_DIR ?? 'ml-data';
  const prev = await getJson<RunStatus>(store, I29_STATUS_KEY);
  if (!prev || prev.runId !== runId) { console.log('this run never started; nothing to add'); return; }
  const f = `${dir}/i29d.json`;
  const daily = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : undefined;
  if (!daily) {
    const msg = prev.state === 'failed' && prev.message ? prev.message : process.env.DAILY === 'cancelled' ? 'the test was cancelled (time limit?)' : 'the test did not finish';
    await finish(runId, 'failed', `The run did not finish: ${msg} (see the GitHub run log). Nothing was filed.`);
    process.exit(1);
  }
  const ml = buildIter29({ runId, createdAt: Date.now(), code: process.env.GITHUB_SHA ?? null, iteration: I29_ITERATION, daily });
  await putJson(store, mlIterKey(ml.iteration, runId), ml);
  const ledger = (await getJson<LedgerEntry[]>(store, ML_LEDGER_KEY)) ?? [];
  if (!ledger.some((e) => e.runId === runId)) {
    ledger.push(ledgerEntry(ml));
    await putJson(store, ML_LEDGER_KEY, ledger.sort((a, b) => a.iteration - b.iteration || a.createdAt - b.createdAt));
  }
  await finish(runId, 'done', `Iteration ${ml.iteration}: ${daily.verdict.message}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
