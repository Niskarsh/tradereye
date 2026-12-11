import { NextResponse } from 'next/server';
import { errorResponse, guard, ownerGuard } from '@/lib/live/guard';
import { getChunk, putChunk } from '@/lib/book/s3';
import { DispatchError, dispatchWorkflow } from '@/lib/setups/github';
import { getJson, isActive, putJson, type RunStatus } from '@/lib/setups/store';
import { istDateTime } from '@/lib/live/time';
import { I28_STATUS_KEY } from '@/lib/ml/iter28Meta';

export const dynamic = 'force-dynamic';

const store = { get: getChunk, put: putChunk };
const WORKFLOW = 'algo-lab-28.yml';

/** GET -> where Algo Lab's iteration 28 run stands */
export async function GET(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  try {
    const status = (await getJson<RunStatus>(store, I28_STATUS_KEY)) ?? null;
    return NextResponse.json({ status, active: isActive(status ?? undefined) });
  } catch (e) { return errorResponse(e); }
}

/**
 * POST -> starts it on GitHub Actions. It uses only data already built (iteration 26's files or the backtest's TP2 dataset): no Dhan
 * token is handed over and Dhan's request limit is not touched, so it may run at any hour and alongside any other run.
 */
export async function POST(req: Request) {
  const g = guard(req);
  if (!g.ok) return g.res;
  try {
    const cur = await getJson<RunStatus>(store, I28_STATUS_KEY);
    if (isActive(cur)) return NextResponse.json({ error: 'RUNNING', message: 'This run is already going.', status: cur }, { status: 409 });
    const runId = `${istDateTime(Date.now()).replace(/[: ]/g, '-').slice(0, 16)}-${Math.random().toString(36).slice(2, 6)}`;
    try { await dispatchWorkflow(WORKFLOW, { run_id: runId }, 'Algo Lab iteration 28'); }
    catch (e) {
      if (e instanceof DispatchError) return NextResponse.json({ error: e.code, message: e.message }, { status: e.code === 'FAILED' ? 502 : 400 });
      throw e;
    }
    const status: RunStatus = { runId, state: 'queued', phase: 'Waiting for GitHub to start the job (S3 only, dataset done)', startedAt: Date.now(), updatedAt: Date.now() };
    await putJson(store, I28_STATUS_KEY, status);
    return NextResponse.json({ status, active: true });
  } catch (e) { return errorResponse(e); }
}
