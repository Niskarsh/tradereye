/**
 * Algo Lab iteration 18, step 1 (.github/workflows/algo-lab-18.yml): builds the dataset for one price band
 * (lib/ml/iter18Job.ts). The repo is public, so this prints progress only, never the token.
 *
 *   BAND=handoff   reads the Dhan token the Run button left in S3, overwrites it, and leaves one copy for each band's job
 *                  (each overwritten the moment that job has read it)
 *   BAND=narrow    ₹250-340 (iteration 10's universe)
 *   BAND=wide      ₹250-1000 (iteration 12's universe)
 *
 * The two band jobs run side by side, each at 2 Dhan requests a second (Dhan allows 5).
 * Env: RUN_ID, BAND, ML_DIR, OVERRIDE, AWS_*, DHAN_CLIENT_ID (optional: the token must belong to this account)
 */
import { DhanClient, DhanError, clientIdFromToken } from '../lib/dhan';
import { getChunk, putChunk } from '../lib/book/s3';
import { RUN_ID, getJson, pendingKey, putJson, type RunStatus } from '../lib/setups/store';
import { runIter18Grid } from '../lib/ml/iter18Job';
import { I18_STATUS_KEY } from '../lib/ml/iter18Meta';
import { I19_STATUS_KEY } from '../lib/ml/iter19Meta';
import { I20_STATUS_KEY } from '../lib/ml/iter20Meta';
import { I21_STATUS_KEY } from '../lib/ml/iter21Meta';
import { I22_STATUS_KEY } from '../lib/ml/iter22Meta';
import { I23_STATUS_KEY } from '../lib/ml/iter23Meta';
import { I24_STATUS_KEY } from '../lib/ml/iter24Meta';
import { I25_STATUS_KEY } from '../lib/ml/iter25Meta';
import { I26_STATUS_KEY } from '../lib/ml/iter26Meta';
import { TP2_DATA_STATUS_KEY } from '../lib/setups/tp2Data';

/** STATUS=iter19 / iter20 / iter21: the same datasets built for that iteration's intraday part (its progress shows on its card).
 *  iter21 writes entry.bin (the entry moved up) instead of steps.bin, and with BAND=narrow takes the Run button's token itself
 *  (it is the only Dhan job of that run: no handoff). */
const ITER21 = process.env.STATUS === 'iter21';
/** iter22: the dataset only (no steps.bin), token handed over by the swing data job (HANDOFF_BANDS=wide) */
const ITER22 = process.env.STATUS === 'iter22';
/** iter23: the move-first columns appended (lib/ml/iter23.ts), token handed over by the daily data job (HANDOFF_BANDS=wide) */
const ITER23 = process.env.STATUS === 'iter23';
/** iter24: the dataset only, like iter22 (token handed over by the daily data job, HANDOFF_BANDS=wide) */
const ITER24 = process.env.STATUS === 'iter24';
/** iter25: iteration 25's move columns (lib/ml/iter25.ts), token handed over by the daily data job */
const ITER25 = process.env.STATUS === 'iter25';
/** iter26: iter24's dataset plus F's short with a 2R and a 3R target (token handed over by the daily data job, HANDOFF_BANDS=wide) */
const ITER26 = process.env.STATUS === 'iter26';
/** tp2: the same dataset as iter26, built by the backtest run for Algo Live's TP2 model (lib/setups/tp2Data.ts) */
const TP2 = process.env.STATUS === 'tp2';
const STATUS_KEY = process.env.STATUS === 'iter19' ? I19_STATUS_KEY : process.env.STATUS === 'iter20' ? I20_STATUS_KEY : ITER21 ? I21_STATUS_KEY : ITER22 ? I22_STATUS_KEY : ITER23 ? I23_STATUS_KEY : ITER24 ? I24_STATUS_KEY : ITER25 ? I25_STATUS_KEY : ITER26 ? I26_STATUS_KEY : TP2 ? TP2_DATA_STATUS_KEY : I18_STATUS_KEY;

const store = { get: getChunk, put: putChunk };
const BANDS = ['narrow', 'wide'] as const;

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (tradereye backtest)', Accept: 'text/csv,*/*' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${new URL(url).host}`);
  return res.text();
}

async function takeToken(key: string): Promise<string> {
  const pending = await getJson<{ token?: string }>(store, key);
  const token = pending?.token ?? '';
  await putJson(store, key, { used: true, at: Date.now() }); // the token is in S3 only until the job has it
  return token;
}

async function main() {
  const runId = process.env.RUN_ID ?? '', band = process.env.BAND ?? '';
  if (!RUN_ID.test(runId)) throw new Error('RUN_ID is missing or malformed.');
  if (band === 'handoff') {
    const token = await takeToken(pendingKey(runId));
    if (!token) throw new Error('No Dhan token was handed over for this run (press Run again on Algo Lab).');
    console.log(`::add-mask::${token}`);
    const want = process.env.DHAN_CLIENT_ID?.trim();
    if (want && clientIdFromToken(token) !== want) throw new Error('The Dhan token belongs to a different Dhan account than DHAN_CLIENT_ID.');
    for (const b of BANDS) await putJson(store, pendingKey(`${runId}-${b}`), { token, at: Date.now() });
    console.log('token handed to both band jobs');
    return;
  }
  if (!(BANDS as readonly string[]).includes(band)) throw new Error(`BAND must be handoff, narrow or wide (got "${band}").`);
  const token = await takeToken(pendingKey(ITER21 ? runId : `${runId}-${band}`));
  if (!token) throw new Error('No Dhan token was handed over for this band (press Run again on Algo Lab).');
  console.log(`::add-mask::${token}`);
  if (ITER21) {
    const want = process.env.DHAN_CLIENT_ID?.trim();
    if (want && clientIdFromToken(token) !== want) throw new Error('The Dhan token belongs to a different Dhan account than DHAN_CLIENT_ID.');
  }
  const prev = await getJson<RunStatus>(store, STATUS_KEY);
  const startedAt = prev?.runId === runId ? prev.startedAt : Date.now();
  const r = await runIter18Grid(runId, startedAt, {
    store, dhan: new DhanClient({ token }), fetchText, gridDir: process.env.ML_DIR ?? 'ml-data', minGapMs: 500, wide: band === 'wide', statusKey: STATUS_KEY,
    override: process.env.OVERRIDE === 'true', log: (m) => console.log(m), entries: ITER21, plain: ITER22 || ITER24, targets26: ITER26 || TP2, moves: ITER23, moves25: ITER25,
  });
  console.log(`done (${band}): ${r.rows} rows, ${r.stocks} stocks, ${r.stockDays} stock-days, ${r.looks} looks`);
}

main().catch(async (e) => {
  const msg = e instanceof DhanError
    ? (e.isAuth ? 'Dhan rejected the token (expired?). Log in again and press Run.' : e.isNoDataPlan ? 'Dhan refused a data request as "no data plan".' : `Dhan error: ${e.message}`) + ` [Dhan replied HTTP ${e.status}${e.code ? ` ${e.code}` : ''}: ${e.message}]`
    : (e as Error)?.message ?? String(e);
  console.error(`failed: ${msg}`);
  const prev = await getJson<RunStatus>(store, STATUS_KEY).catch(() => undefined);
  const band = process.env.BAND && process.env.BAND !== 'handoff' ? ` (${process.env.BAND === 'wide' ? '₹250–1000' : '₹250–340'} dataset)` : '';
  await putJson(store, STATUS_KEY, { runId: process.env.RUN_ID ?? '', state: 'failed', startedAt: prev?.startedAt ?? Date.now(), updatedAt: Date.now(), finishedAt: Date.now(), message: msg + band } satisfies RunStatus).catch(() => {});
  process.exit(1);
});
