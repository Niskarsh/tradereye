import { NextResponse } from 'next/server';
import { ownerGuard } from '@/lib/live/guard';
import { DispatchError, dispatchWorkflow, latestWorkflowRun } from '@/lib/setups/github';
import { getChunk, putChunk } from '@/lib/book/s3';
import { STATUS_KEY, getJson, type RunStatus } from '@/lib/setups/store';
import { WIDE_STATUS_KEY } from '@/lib/ml/wideJob';
import { I26_STATUS_KEY } from '@/lib/ml/iter26Meta';
import { loadSettings } from '@/lib/algoLive/engine';
import { liveStore } from '@/lib/algoLive/store';
import { modelMonths } from '@/lib/algoLive/modelMonth';

export const dynamic = 'force-dynamic';

/** the GitHub workflows that train this month's Algo Live model: narrow (algo-live-model.yml), wide (algo-live-model-wide.yml) and TP2 (algo-live-model-w.yml) */
const WORKFLOW = { narrow: 'algo-live-model.yml', wide: 'algo-live-model-wide.yml', w: 'algo-live-model-w.yml' } as const;

const fail = (e: unknown) => NextResponse.json({ error: e instanceof DispatchError ? e.code : 'FAILED', message: (e as Error).message }, { status: 502 });

/** GET -> the newest model run of the model the page is switched to (status, conclusion, link), or null. */
export async function GET(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  try { const { version } = await loadSettings(liveStore); return NextResponse.json({ run: await latestWorkflowRun(WORKFLOW[version]), version }); }
  catch (e) { return fail(e); }
}

/**
 * POST { month?: "YYYY-MM" } -> starts the model workflow of the model the page is switched to, for this month (default) or
 * next month (only once this month's last session is over: lib/algoLive/modelMonth.ts), from the latest dataset still kept
 * (the backtest's for narrow, Algo Lab's for wide, Algo Lab iteration 26's for TP2). Refused while a run is
 * already queued or running, or while the dataset it needs is still being built.
 */
export async function POST(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  try {
    const { version } = await loadSettings(liveStore);
    const body = await req.json().catch(() => ({})) as { month?: string };
    const mm = modelMonths(Date.now());
    const month = typeof body.month === 'string' && body.month ? body.month : mm.current;
    if (month !== mm.current && month !== mm.next) return NextResponse.json({ error: 'BAD_MONTH', message: `Only ${mm.current} or ${mm.next} can be made now.` }, { status: 400 });
    if (month === mm.next && !mm.nextAllowed) return NextResponse.json({ error: 'TOO_EARLY', message: `${mm.next}'s model can be made once this month's last session is over (after 15:30 on its last weekday).` }, { status: 409 });
    if (version === 'wide') {
      // the wide model learns from the newest Algo Lab dataset: the model jobs may still run, the dataset must be done
      const lab = await getJson<RunStatus>({ get: getChunk, put: putChunk }, WIDE_STATUS_KEY).catch(() => undefined);
      if (lab && lab.state !== 'done' && lab.state !== 'failed' && !/^Training the models/.test(lab.phase ?? '')) return NextResponse.json({ error: 'LAB_RUNNING', message: 'Algo Lab is still building its dataset: make the model once that is done.' }, { status: 409 });
    } else if (version === 'w') {
      // the TP2 model learns from the newest Algo Lab iteration 26 dataset: it must be built
      const lab = await getJson<RunStatus>({ get: getChunk, put: putChunk }, I26_STATUS_KEY).catch(() => undefined);
      if (lab && lab.state !== 'done' && lab.state !== 'failed' && !/dataset done/i.test(lab.phase ?? '')) return NextResponse.json({ error: 'LAB_RUNNING', message: 'Algo Lab iteration 26 is still building its dataset: make the model once that is done.' }, { status: 409 });
    } else {
      // the model learns from the newest finished backtest: one still running would leave it the older dataset
      const bt = await getJson<RunStatus>({ get: getChunk, put: putChunk }, STATUS_KEY).catch(() => undefined);
      if (bt && bt.state !== 'done' && bt.state !== 'failed') return NextResponse.json({ error: 'BACKTEST_RUNNING', message: 'The backtest is still running: make the model once it is done.' }, { status: 409 });
    }
    const last = await latestWorkflowRun(WORKFLOW[version]);
    if (last && last.status !== 'completed') return NextResponse.json({ error: 'BUSY', message: 'A model run is already going: wait for it to finish.', run: last }, { status: 409 });
    await dispatchWorkflow(WORKFLOW[version], { month }, version === 'wide' ? 'the Algo Live model (wide) workflow' : version === 'w' ? 'the Algo Live model (TP2) workflow' : 'the Algo Live model workflow');
    return NextResponse.json({ ok: true, startedAt: Date.now(), month });
  } catch (e) { return fail(e); }
}
