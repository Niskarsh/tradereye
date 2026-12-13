import { NextResponse } from 'next/server';
import { errorResponse, guard, ownerGuard } from '@/lib/live/guard';
import { getChunk, putChunk } from '@/lib/book/s3';
import { DispatchError, dispatchWorkflow } from '@/lib/setups/github';
import { STATUS_KEY, getJson, isActive, pendingKey, putJson, type RunStatus } from '@/lib/setups/store';
import { istDateTime } from '@/lib/live/time';
import { WIDE_STATUS_KEY } from '@/lib/ml/wideJob';
import { I19_STATUS_KEY } from '@/lib/ml/iter19Meta';
import { I20_STATUS_KEY } from '@/lib/ml/iter20Meta';
import { I21_STATUS_KEY } from '@/lib/ml/iter21Meta';
import { I22_STATUS_KEY } from '@/lib/ml/iter22Meta';
import { I23_STATUS_KEY } from '@/lib/ml/iter23Meta';
import { I24_STATUS_KEY } from '@/lib/ml/iter24Meta';
import { I25_STATUS_KEY } from '@/lib/ml/iter25Meta';
import { I26_STATUS_KEY } from '@/lib/ml/iter26Meta';
import { I18_STATUS_KEY } from '@/lib/ml/iter18Meta';
import { I17_STATUS_KEY } from '@/lib/ml/iter17Meta';
import { I29_STATUS_KEY } from '@/lib/ml/iter29Meta';
import { inLiveWindow } from '@/lib/ml/wide';

export const dynamic = 'force-dynamic';

const store = { get: getChunk, put: putChunk };
const WORKFLOW = 'algo-lab-26.yml';
/** the 15:09 re-check of iteration 26's last finished run (S3 only, no Dhan token, no models) */
const RECHECK = 'algo-lab-26-exit.yml';

/** another Algo Lab run still downloading from Dhan (its dataset not done yet): the two would share Dhan's request limit.
 *  Once its dataset is built the rest (training, the rule) runs on GitHub alone, so this one may start alongside it. */
function usesDhan(st: RunStatus | undefined): boolean {
  return isActive(st) && !/dataset done/i.test(st?.phase ?? '');
}

/** the 15:09 re-check: needs no Dhan token and no request limit, only that iteration 26 itself is not running */
async function recheck() {
  const cur = await getJson<RunStatus>(store, I26_STATUS_KEY);
  if (isActive(cur)) return NextResponse.json({ error: 'RUNNING', message: 'Iteration 26 is already running.', status: cur }, { status: 409 });
  const runId = `${istDateTime(Date.now()).replace(/[: ]/g, '-').slice(0, 16)}-${Math.random().toString(36).slice(2, 6)}`;
  try { await dispatchWorkflow(RECHECK, { run_id: runId }, 'Algo Lab iteration 26 (15:09 re-check)'); }
  catch (e) {
    if (e instanceof DispatchError) return NextResponse.json({ error: e.code, message: e.message }, { status: e.code === 'FAILED' ? 502 : 400 });
    throw e;
  }
  const status: RunStatus = { runId, state: 'queued', phase: '15:09 re-check (S3 only, dataset done): waiting for GitHub to start the job', startedAt: Date.now(), updatedAt: Date.now() };
  await putJson(store, I26_STATUS_KEY, status);
  return NextResponse.json({ status, active: true });
}

/** GET -> where Algo Lab's iteration 26 run stands */
export async function GET(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  try {
    const status = (await getJson<RunStatus>(store, I26_STATUS_KEY)) ?? null;
    return NextResponse.json({ status, active: isActive(status ?? undefined) });
  } catch (e) { return errorResponse(e); }
}

/**
 * POST (Dhan token in the header) -> starts it on GitHub Actions. The token waits in S3 under the run id for the job, which
 * overwrites it on reading. Refused while Algo Live needs Dhan's request limit, while a backtest is running, and while another
 * Algo Lab run is still downloading from Dhan (they share that limit); another run that is only training does not block it.
 */
export async function POST(req: Request) {
  const g = guard(req);
  if (!g.ok) return g.res;
  try {
    const body = (await req.json().catch(() => ({}))) as { override?: unknown; recheck?: unknown };
    const override = body.override === true;
    if (body.recheck === true) return recheck();
    if (inLiveWindow(Date.now()) && !override) return NextResponse.json({ error: 'LIVE_WINDOW', message: 'Between 08:40 and 11:15 on a weekday Algo Live needs Dhan\'s request limit. Tick "Run during market hours" to start anyway.' }, { status: 409 });
    const [cur, bt, wide, other, other18, other19, other20, other21, other22, other23, other24] = await Promise.all([getJson<RunStatus>(store, I26_STATUS_KEY), getJson<RunStatus>(store, STATUS_KEY), getJson<RunStatus>(store, WIDE_STATUS_KEY), getJson<RunStatus>(store, I17_STATUS_KEY), getJson<RunStatus>(store, I18_STATUS_KEY), getJson<RunStatus>(store, I19_STATUS_KEY), getJson<RunStatus>(store, I20_STATUS_KEY), getJson<RunStatus>(store, I21_STATUS_KEY), getJson<RunStatus>(store, I22_STATUS_KEY), getJson<RunStatus>(store, I23_STATUS_KEY), getJson<RunStatus>(store, I24_STATUS_KEY)]);
    if (isActive(cur)) return NextResponse.json({ error: 'RUNNING', message: 'This run is already going.', status: cur }, { status: 409 });
    if (isActive(wide)) return NextResponse.json({ error: 'WIDE_RUNNING', message: 'The wide-universe run is going and shares Dhan\'s request limit: start this once it is done.' }, { status: 409 });
    if (usesDhan(other)) return NextResponse.json({ error: 'OTHER_RUNNING', message: 'Iteration 17\'s run is still downloading from Dhan and shares its request limit: start this once its dataset is done.' }, { status: 409 });
    if (usesDhan(other18)) return NextResponse.json({ error: 'OTHER_RUNNING', message: 'Iteration 18\'s run is still downloading from Dhan and shares its request limit: start this once its dataset is done.' }, { status: 409 });
    if (usesDhan(other19)) return NextResponse.json({ error: 'OTHER_RUNNING', message: 'Iteration 19\'s run is still downloading from Dhan and shares its request limit: start this once its dataset is done.' }, { status: 409 });
    if (usesDhan(other21)) return NextResponse.json({ error: 'OTHER_RUNNING', message: 'Iteration 21\'s run is still downloading from Dhan and shares its request limit: start this once its dataset is done.' }, { status: 409 });
    if (usesDhan(other20)) return NextResponse.json({ error: 'OTHER_RUNNING', message: 'Iteration 20\'s run is still downloading from Dhan and shares its request limit: start this once its dataset is done.' }, { status: 409 });
    if (usesDhan(other22)) return NextResponse.json({ error: 'OTHER_RUNNING', message: 'Iteration 22\'s run is still downloading from Dhan and shares its request limit: start this once its dataset is done (its models can still be training).' }, { status: 409 });
    if (usesDhan(other23)) return NextResponse.json({ error: 'OTHER_RUNNING', message: 'Iteration 23\'s run is still downloading from Dhan and shares its request limit: start this once its dataset is done (its models can still be training).' }, { status: 409 });
    if (usesDhan(other24)) return NextResponse.json({ error: 'OTHER_RUNNING', message: 'Iteration 24\'s run is still downloading from Dhan and shares its request limit: start this once its dataset is done (its models can still be training).' }, { status: 409 });
    if (usesDhan(await getJson<RunStatus>(store, I25_STATUS_KEY))) return NextResponse.json({ error: 'OTHER_RUNNING', message: 'Iteration 25\'s run is still downloading from Dhan and shares its request limit: start this once its dataset is done (its models can still be training).' }, { status: 409 });
    if (usesDhan(await getJson<RunStatus>(store, I29_STATUS_KEY))) return NextResponse.json({ error: 'OTHER_RUNNING', message: 'Iteration 29\'s run is still downloading from Dhan and shares its request limit: start this once its daily candles are done.' }, { status: 409 });
    if (isActive(bt)) return NextResponse.json({ error: 'BACKTEST_RUNNING', message: 'The backtest is running and shares Dhan\'s request limit: start this once it is done.' }, { status: 409 });
    const runId = `${istDateTime(Date.now()).replace(/[: ]/g, '-').slice(0, 16)}-${Math.random().toString(36).slice(2, 6)}`;
    await putJson(store, pendingKey(runId), { token: g.token, at: Date.now() });
    try { await dispatchWorkflow(WORKFLOW, { run_id: runId, override: override ? 'true' : 'false' }, 'Algo Lab iteration 26'); }
    catch (e) {
      await putJson(store, pendingKey(runId), { used: true, at: Date.now() }).catch(() => {});
      if (e instanceof DispatchError) return NextResponse.json({ error: e.code, message: e.message }, { status: e.code === 'FAILED' ? 502 : 400 });
      throw e;
    }
    const status: RunStatus = { runId, state: 'queued', phase: 'Waiting for GitHub to start the job', startedAt: Date.now(), updatedAt: Date.now() };
    await putJson(store, I26_STATUS_KEY, status);
    return NextResponse.json({ status, active: true });
  } catch (e) { return errorResponse(e); }
}
