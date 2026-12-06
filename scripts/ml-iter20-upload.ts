/**
 * Algo Lab iteration 20, last step: files the result in the iteration ledger, where Algo Lab can open it. Two parts, each
 * filed if it finished: the intraday selectivity test (ml-data/i20i.json, scripts/ml_iter20.py merge) and the swing re-run
 * (ml-data/i20s.json, scripts/ml_iter20.py swing). It is not added to the run index, so it never becomes "the latest
 * backtest" for My Setups or for the monthly Algo Live model.
 */
import { existsSync, readFileSync } from 'node:fs';
import { getChunk, putChunk } from '../lib/book/s3';
import { ML_LEDGER_KEY, getJson, mlIterKey, putJson, type RunStatus } from '../lib/setups/store';
import { ledgerEntry, type LedgerEntry } from '../lib/ml/ledger';
import { I20_ITERATION, I20_STATUS_KEY } from '../lib/ml/iter20Meta';
import { buildIter20 } from '../lib/ml/iter20';

const store = { get: getChunk, put: putChunk };

async function finish(runId: string, state: 'done' | 'failed', message: string) {
  const prev = await getJson<RunStatus>(store, I20_STATUS_KEY).catch(() => undefined);
  await putJson(store, I20_STATUS_KEY, { runId, state, startedAt: prev?.startedAt ?? Date.now(), updatedAt: Date.now(), finishedAt: Date.now(), message } satisfies RunStatus);
  console.log(message);
}

const read = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : undefined);
const why = (r: string | undefined) => (r === 'cancelled' ? 'was cancelled (time limit?)' : 'did not finish (see the GitHub run log)');

async function main() {
  const runId = process.env.RUN_ID ?? '', dir = process.env.ML_DIR ?? 'ml-data';
  const prev = await getJson<RunStatus>(store, I20_STATUS_KEY);
  if (!prev || prev.runId !== runId) { console.log('this run never started; nothing to add'); return; }
  const intra = read(`${dir}/i20i.json`), swing = read(`${dir}/i20s.json`);
  if (!intra && !swing) {
    const msg = prev.state === 'failed' && prev.message ? prev.message : 'neither part finished';
    await finish(runId, 'failed', `The run did not finish: ${msg} (see the GitHub run log). Nothing was filed.`);
    process.exit(1);
  }
  const ml = buildIter20({ runId, createdAt: Date.now(), code: process.env.GITHUB_SHA ?? null, iteration: I20_ITERATION, intra, swing,
    intradayMissing: intra ? undefined : `The intraday part ${why(process.env.INTRADAY)}.`, swingMissing: swing ? undefined : `The swing part ${why(process.env.SWING)}.` });
  await putJson(store, mlIterKey(ml.iteration, runId), ml);
  const ledger = (await getJson<LedgerEntry[]>(store, ML_LEDGER_KEY)) ?? [];
  if (!ledger.some((e) => e.runId === runId)) {
    ledger.push(ledgerEntry(ml));
    await putJson(store, ML_LEDGER_KEY, ledger.sort((a, b) => a.iteration - b.iteration || a.createdAt - b.createdAt));
  }
  const i = ml.iter20.intraday?.verdict?.message ?? ml.iter20.intradayMissing;
  const s = ml.iter20.swing?.verdict?.message ?? ml.iter20.swingMissing;
  await finish(runId, 'done', `Iteration ${ml.iteration}: intraday: ${i} Swing (fixed data): ${s}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
