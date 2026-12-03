/**
 * Algo Lab iteration 19, step 3: files the result (ml-data/i19.json, from scripts/ml_swing.py) in the iteration
 * ledger, where Algo Lab can open it. It is not added to the run index, so it never becomes "the latest backtest" for My
 * Setups or for the monthly Algo Live model.
 */
import { existsSync, readFileSync } from 'node:fs';
import { getChunk, putChunk } from '../lib/book/s3';
import { ML_LEDGER_KEY, getJson, mlIterKey, putJson, type RunStatus } from '../lib/setups/store';
import { ledgerEntry, type LedgerEntry, type MlResult } from '../lib/ml/ledger';
import { I19_STATUS_KEY } from '../lib/ml/iter19Meta';

const store = { get: getChunk, put: putChunk };

async function finish(runId: string, state: 'done' | 'failed', message: string) {
  const prev = await getJson<RunStatus>(store, I19_STATUS_KEY).catch(() => undefined);
  await putJson(store, I19_STATUS_KEY, { runId, state, startedAt: prev?.startedAt ?? Date.now(), updatedAt: Date.now(), finishedAt: Date.now(), message } satisfies RunStatus);
  console.log(message);
}

async function main() {
  const runId = process.env.RUN_ID ?? '', dir = process.env.ML_DIR ?? 'ml-data';
  const prev = await getJson<RunStatus>(store, I19_STATUS_KEY);
  if (!prev || prev.runId !== runId) { console.log('this run never started; nothing to add'); return; }
  const file = `${dir}/i19.json`;
  if (!existsSync(file)) {
    const why = prev.state === 'failed' && prev.message ? prev.message : process.env.TEST === 'cancelled' ? 'the test step was cancelled (time limit?)' : process.env.TEST === 'failure' ? 'the test step failed' : 'the data step did not finish';
    await finish(runId, 'failed', `The run did not finish: ${why} (see the GitHub run log). Nothing was filed; candles fetched so far are saved, so pressing Run again carries on.`);
    process.exit(1);
  }
  const ml = JSON.parse(readFileSync(file, 'utf8')) as MlResult & { iter19?: { verdict?: { message?: string }; intraday?: { verdict?: { message?: string } }; intradayMissing?: string } };
  // the Python step does not know the run: add who / when / which code
  Object.assign(ml, { runId, createdAt: Date.now(), code: process.env.GITHUB_SHA ?? null });
  // the intraday part (scripts/ml_iter19_intraday.py merge), when it finished
  const intra = `${dir}/i19i.json`;
  if (ml.iter19) {
    if (existsSync(intra)) ml.iter19.intraday = JSON.parse(readFileSync(intra, 'utf8'));
    else ml.iter19.intradayMissing = process.env.INTRADAY === 'cancelled' ? 'cancelled (time limit?)' : 'did not finish (see the GitHub run log)';
  }
  await putJson(store, mlIterKey(ml.iteration, runId), ml);
  const ledger = (await getJson<LedgerEntry[]>(store, ML_LEDGER_KEY)) ?? [];
  if (!ledger.some((e) => e.runId === runId)) {
    ledger.push(ledgerEntry(ml));
    await putJson(store, ML_LEDGER_KEY, ledger.sort((a, b) => a.iteration - b.iteration || a.createdAt - b.createdAt));
  }
  const intraMsg = ml.iter19?.intraday?.verdict?.message ?? `the intraday part ${ml.iter19?.intradayMissing ?? 'is missing'}`;
  await finish(runId, 'done', `Iteration ${ml.iteration}: swing: ${ml.iter19?.verdict?.message ?? 'filed'} Intraday: ${intraMsg}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
