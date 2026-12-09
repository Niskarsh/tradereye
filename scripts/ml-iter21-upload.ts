/**
 * Algo Lab iteration 21, last step: files the result (ml-data/i21.json, scripts/ml_iter21.py merge) in the iteration ledger,
 * where Algo Lab can open it. It is not added to the run index, so it never becomes "the latest backtest" for My Setups or
 * for the monthly Algo Live model.
 */
import { existsSync, readFileSync } from 'node:fs';
import { getChunk, putChunk } from '../lib/book/s3';
import { ML_LEDGER_KEY, getJson, mlIterKey, putJson, type RunStatus } from '../lib/setups/store';
import { ledgerEntry, type LedgerEntry } from '../lib/ml/ledger';
import { I21_ITERATION, I21_STATUS_KEY } from '../lib/ml/iter21Meta';
import { buildIter21 } from '../lib/ml/iter21';

const store = { get: getChunk, put: putChunk };

async function finish(runId: string, state: 'done' | 'failed', message: string) {
  const prev = await getJson<RunStatus>(store, I21_STATUS_KEY).catch(() => undefined);
  await putJson(store, I21_STATUS_KEY, { runId, state, startedAt: prev?.startedAt ?? Date.now(), updatedAt: Date.now(), finishedAt: Date.now(), message } satisfies RunStatus);
  console.log(message);
}

async function main() {
  const runId = process.env.RUN_ID ?? '', dir = process.env.ML_DIR ?? 'ml-data';
  const prev = await getJson<RunStatus>(store, I21_STATUS_KEY);
  if (!prev || prev.runId !== runId) { console.log('this run never started; nothing to add'); return; }
  const f = `${dir}/i21.json`;
  if (!existsSync(f)) {
    const msg = prev.state === 'failed' && prev.message ? prev.message : 'the comparison did not finish';
    await finish(runId, 'failed', `The run did not finish: ${msg} (see the GitHub run log). Nothing was filed.`);
    process.exit(1);
  }
  const ml = buildIter21({ runId, createdAt: Date.now(), code: process.env.GITHUB_SHA ?? null, iteration: I21_ITERATION, res: JSON.parse(readFileSync(f, 'utf8')) });
  await putJson(store, mlIterKey(ml.iteration, runId), ml);
  const ledger = (await getJson<LedgerEntry[]>(store, ML_LEDGER_KEY)) ?? [];
  if (!ledger.some((e) => e.runId === runId)) {
    ledger.push(ledgerEntry(ml));
    await putJson(store, ML_LEDGER_KEY, ledger.sort((a, b) => a.iteration - b.iteration || a.createdAt - b.createdAt));
  }
  await finish(runId, 'done', `Iteration ${ml.iteration}: ${ml.iter21.verdict.message} ${ml.iter21.selection.message}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
