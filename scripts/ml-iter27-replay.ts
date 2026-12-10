/**
 * Algo Lab iteration 27, middle step (.github/workflows/algo-lab-27.yml). Iteration 26's C and TP2 trades: from
 * ml-data/i26-keep.json (made from that run's files, scripts/ml_iter27.py keep), which is then kept in S3; or, once GitHub
 * has dropped those files, from that S3 copy. Rides them again at each size and writes ml-data/i27-rows.json. S3 only.
 * Env: RUN_ID, ML_DIR, AWS_*
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { getChunk, putChunk } from '../lib/book/s3';
import { getJson, putJson, RUN_ID, type RunStatus } from '../lib/setups/store';
import { runIter27, tradesOfKeep } from '../lib/ml/iter27Job';
import { I26_TRADES_KEY, I27_STATUS_KEY } from '../lib/ml/iter27Meta';

const store = { get: getChunk, put: putChunk };

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (tradereye backtest)', Accept: 'text/csv,*/*' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${new URL(url).host}`);
  return res.text();
}

async function main() {
  const runId = process.env.RUN_ID ?? '', dir = process.env.ML_DIR ?? 'ml-data';
  if (!RUN_ID.test(runId)) throw new Error('RUN_ID is missing or malformed.');
  const f = `${dir}/i26-keep.json`;
  let keep: Parameters<typeof tradesOfKeep>[0];
  if (existsSync(f)) {
    keep = JSON.parse(readFileSync(f, 'utf8'));
    await putJson(store, I26_TRADES_KEY, keep);
    console.log('iteration 26\'s trades: from its run, now kept in S3');
  } else {
    const k = await getJson<typeof keep>(store, I26_TRADES_KEY);
    if (!k) throw new Error('Iteration 26\'s trades are gone: its run\'s files expired before they were kept. Run iteration 26 again first.');
    keep = k;
    writeFileSync(f, JSON.stringify(keep));
    console.log('iteration 26\'s trades: from the S3 copy');
  }
  const prev = await getJson<RunStatus>(store, I27_STATUS_KEY);
  const trades = tradesOfKeep(keep);
  const r = await runIter27(runId, prev?.runId === runId ? prev.startedAt : Date.now(), trades, { store, fetchText, log: (m) => console.log(m) });
  writeFileSync(`${dir}/i27-rows.json`, JSON.stringify(r));
  console.log(`done: ${Object.keys(r.rows).length} of ${trades.length} trades, ${r.missing} not found`);
}

main().catch(async (e) => {
  const msg = (e as Error)?.message ?? String(e);
  console.error(`failed: ${msg}`);
  const prev = await getJson<RunStatus>(store, I27_STATUS_KEY).catch(() => undefined);
  await putJson(store, I27_STATUS_KEY, { runId: process.env.RUN_ID ?? '', state: 'failed', startedAt: prev?.startedAt ?? Date.now(), updatedAt: Date.now(), finishedAt: Date.now(), message: msg } satisfies RunStatus).catch(() => {});
  process.exit(1);
});
