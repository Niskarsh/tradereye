/**
 * Iteration 26's 15:09 re-check, middle step (.github/workflows/algo-lab-26-exit.yml): rides the trades listed in
 * ml-data/exit-trades.json (scripts/ml_iter26_exit.py trades) again from S3 with the 15:15 and the 15:09 last exit, and writes
 * ml-data/exit-nets.json. S3 only: no Dhan token.
 * Env: RUN_ID, ML_DIR, AWS_*
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { getChunk, putChunk } from '../lib/book/s3';
import { getJson, putJson, RUN_ID, type RunStatus } from '../lib/setups/store';
import { runIter26Exit, type ExitTrade } from '../lib/ml/iter26Exit';
import { I26_STATUS_KEY } from '../lib/ml/iter26Meta';

const store = { get: getChunk, put: putChunk };

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (tradereye backtest)', Accept: 'text/csv,*/*' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${new URL(url).host}`);
  return res.text();
}

async function main() {
  const runId = process.env.RUN_ID ?? '', dir = process.env.ML_DIR ?? 'ml-data';
  if (!RUN_ID.test(runId)) throw new Error('RUN_ID is missing or malformed.');
  const prev = await getJson<RunStatus>(store, I26_STATUS_KEY);
  const trades = JSON.parse(readFileSync(`${dir}/exit-trades.json`, 'utf8')) as ExitTrade[];
  const r = await runIter26Exit(runId, prev?.runId === runId ? prev.startedAt : Date.now(), trades, { store, fetchText, log: (m) => console.log(m) });
  writeFileSync(`${dir}/exit-nets.json`, JSON.stringify(r));
  console.log(`done: ${Object.keys(r.nets).length} trades, ${r.missing} not found`);
}

main().catch(async (e) => {
  const msg = (e as Error)?.message ?? String(e);
  console.error(`failed: ${msg}`);
  const prev = await getJson<RunStatus>(store, I26_STATUS_KEY).catch(() => undefined);
  await putJson(store, I26_STATUS_KEY, { runId: process.env.RUN_ID ?? '', state: 'failed', startedAt: prev?.startedAt ?? Date.now(), updatedAt: Date.now(), finishedAt: Date.now(), message: msg } satisfies RunStatus).catch(() => {});
  process.exit(1);
});
