/**
 * Algo Lab iteration 19, step 1 (.github/workflows/algo-lab-19.yml): daily candles for the swing test (lib/ml/swingJob.ts). The repo is
 * public, so this prints progress only, never the token.
 * Env: RUN_ID, ML_DIR, OVERRIDE, AWS_*, DHAN_CLIENT_ID (optional: the token must belong to this account), STATUS (iter20 / iter22 / iter23 / iter24 / iter25 / iter26 / iter30 / tp2: the backtest's TP2 dataset for Algo Live),
 * HANDOFF_BANDS ('true' = a token copy for both intraday band jobs, 'narrow' / 'wide' = for that job only)
 */
import { DhanClient, DhanError, clientIdFromToken } from '../lib/dhan';
import { getChunk, putChunk } from '../lib/book/s3';
import { RUN_ID, getJson, pendingKey, putJson, type RunStatus } from '../lib/setups/store';
import { runIter19Data } from '../lib/ml/swingJob';
import { I19_STATUS_KEY } from '../lib/ml/iter19Meta';
import { I20_STATUS_KEY } from '../lib/ml/iter20Meta';
import { I22_STATUS_KEY } from '../lib/ml/iter22Meta';
import { I23_STATUS_KEY } from '../lib/ml/iter23Meta';
import { I24_STATUS_KEY } from '../lib/ml/iter24Meta';
import { I25_STATUS_KEY } from '../lib/ml/iter25Meta';
import { I26_STATUS_KEY } from '../lib/ml/iter26Meta';
import { I30_STATUS_KEY } from '../lib/ml/iter30Meta';
import { TP2_DATA_STATUS_KEY } from '../lib/setups/tp2Data';

/** STATUS=iter20: the same step for iteration 20 (its progress shows on iteration 20's card) */
const STATUS_KEY = process.env.STATUS === 'iter20' ? I20_STATUS_KEY : process.env.STATUS === 'iter22' ? I22_STATUS_KEY : process.env.STATUS === 'iter23' ? I23_STATUS_KEY : process.env.STATUS === 'iter24' ? I24_STATUS_KEY : process.env.STATUS === 'iter25' ? I25_STATUS_KEY : process.env.STATUS === 'iter26' ? I26_STATUS_KEY : process.env.STATUS === 'iter30' ? I30_STATUS_KEY : process.env.STATUS === 'tp2' ? TP2_DATA_STATUS_KEY : I19_STATUS_KEY;

const store = { get: getChunk, put: putChunk };

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (tradereye backtest)', Accept: 'text/csv,*/*' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${new URL(url).host}`);
  return res.text();
}

async function main() {
  const runId = process.env.RUN_ID ?? '';
  if (!RUN_ID.test(runId)) throw new Error('RUN_ID is missing or malformed.');
  const pending = await getJson<{ token?: string }>(store, pendingKey(runId));
  const token = pending?.token ?? '';
  await putJson(store, pendingKey(runId), { used: true, at: Date.now() }); // the token is in S3 only until the job has it
  if (!token) throw new Error('No Dhan token was handed over for this run (press Run again on Algo Lab).');
  console.log(`::add-mask::${token}`);
  const want = process.env.DHAN_CLIENT_ID?.trim();
  if (want && clientIdFromToken(token) !== want) throw new Error('The Dhan token belongs to a different Dhan account than DHAN_CLIENT_ID.');
  // the intraday part's two dataset jobs (scripts/ml-iter18-grid.ts) each read their own copy, and overwrite it on reading
  const hand = process.env.HANDOFF_BANDS === 'true' ? ['narrow', 'wide'] : process.env.HANDOFF_BANDS === 'narrow' ? ['narrow'] : process.env.HANDOFF_BANDS === 'wide' ? ['wide'] : [];
  for (const b of hand) await putJson(store, pendingKey(`${runId}-${b}`), { token, at: Date.now() });
  const prev = await getJson<RunStatus>(store, STATUS_KEY);
  const startedAt = prev?.runId === runId ? prev.startedAt : Date.now();
  const r = await runIter19Data(runId, startedAt, {
    store, dhan: new DhanClient({ token }), fetchText, fetchImpl: fetch, dir: process.env.ML_DIR ?? 'ml-data',
    override: process.env.OVERRIDE === 'true', log: (m) => console.log(m), statusKey: STATUS_KEY,
    ...(process.env.STATUS === 'iter30' ? { mtf: true, donePhase: 'Daily candles done (dataset done): testing B at ₹20,000, cash and MTF (about 1 hour)' } : {}),
  });
  console.log(`done: ${r.stocks} stocks, ${r.days} sessions, ${r.rows} stock-days`);
}

main().catch(async (e) => {
  const msg = e instanceof DhanError
    ? (e.isAuth ? 'Dhan rejected the token (expired?). Log in again and press Run.' : e.isNoDataPlan ? 'Dhan refused a data request as "no data plan".' : `Dhan error: ${e.message}`) + ` [Dhan replied HTTP ${e.status}${e.code ? ` ${e.code}` : ''}: ${e.message}]`
    : (e as Error)?.message ?? String(e);
  console.error(`failed: ${msg}`);
  const prev = await getJson<RunStatus>(store, STATUS_KEY).catch(() => undefined);
  await putJson(store, STATUS_KEY, { runId: process.env.RUN_ID ?? '', state: 'failed', startedAt: prev?.startedAt ?? Date.now(), updatedAt: Date.now(), finishedAt: Date.now(), message: msg } satisfies RunStatus).catch(() => {});
  process.exit(1);
});
