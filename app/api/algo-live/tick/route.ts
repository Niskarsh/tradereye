import { after, NextResponse } from 'next/server';
import { errorResponse, guard } from '@/lib/live/guard';
import { istNow, listInputOf, loadModelOf, tradedModel, loadSettings, loadState, scoreAt, SHORTLIST_SLOT, slotTime } from '@/lib/algoLive/engine';
import { closeMsOf, decideClose, decidedTick } from '@/lib/algoLive/close';
import { ScalerError } from '@/lib/algoLive/scaler';
import { liveStore } from '@/lib/algoLive/store';
import { saveCloseFacts } from '@/lib/chart/algo';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;  // the wide list is about twice the narrow one

/**
 * One 10-minute close: { slot } (minutes since 09:15: 10 = the 09:25 shortlist, 20..100 = 09:35..10:55).
 * Scores every stock on the day list; at a trading close, if armed and on time, sends the picks to trading-scaler.
 * (8 Dec 2026) The fallback: the live-feed engine (lib/algoLive/runner.ts) normally decides each close within a second;
 * then this just returns its answer. Run by the page only when the engine is not live; slow (it fetches every stock's
 * minutes from Dhan, about a minute for the whole list).
 */
export async function POST(req: Request) {
  const g = guard(req);
  if (!g.ok) return g.res;
  const body = (await req.json().catch(() => ({}))) as { slot?: number };
  const k = Number(body.slot);
  const now = istNow();
  try {
    const settings = await loadSettings(liveStore);
    const model = tradedModel(await loadModelOf(liveStore, settings.version), settings); // TP2: its switched cap and that cap's bar
    const wf = settings.version === 'wide' ? '"Algo Live model (wide)"' : settings.version === 'w' ? '"Algo Live model (TP2)"' : '"Algo Live model"';
    if (!model) return NextResponse.json({ error: 'NO_MODEL', message: `No live model in S3 yet: run the ${wf} workflow on GitHub.` }, { status: 409 });
    const trading = k >= model.rules.firstSlot && k <= model.rules.lastSlot && k % 10 === 0;
    if (!(k === SHORTLIST_SLOT || trading)) return NextResponse.json({ error: 'BAD_SLOT', message: `No decision at slot ${k}.` }, { status: 400 });
    const closeMin = 555 + k;
    if (now.min < closeMin) return NextResponse.json({ error: 'TOO_EARLY', message: `The ${slotTime(k)} candle has not closed yet.` }, { status: 425 });
    if (model.month !== now.date.slice(0, 7)) return NextResponse.json({ error: 'OLD_MODEL', message: `The live model is for ${model.month}; this is ${now.date.slice(0, 7)}. ${settings.version === 'wide' ? 'Run Algo Lab, then' : 'Re-run the backtest and'} the ${wf} workflow.` }, { status: 409 });
    const first = await loadState(liveStore, now.date);
    if (!first.list.length) return NextResponse.json({ error: 'NO_LIST', message: 'Make the day list first.' }, { status: 409 });
    if ((first.version ?? 'narrow') !== settings.version) return NextResponse.json({ error: 'OTHER_LIST', message: `Today's day list was made for the ${first.version ?? 'narrow'} model, and Algo Live is switched to ${settings.version}: make the day list again.` }, { status: 409 });

    // decided already (the live-feed engine does it within a second of the close): its answer, without scoring again
    const done = await decidedTick(now.date, k);
    if (done) return NextResponse.json({ tick: done.tick, orders: done.state.orders, armed: done.state.armed, already: true });

    const res = await scoreAt(g.dhan, liveStore, model, now.date, first.list, k, await listInputOf(liveStore, model, first));
    // for the Charts page's "why": every stock's facts at this close, saved only after this answer has gone out
    // (orders included), so it can never slow or break the tick; a failed save just leaves this close unexplained
    try { after(() => saveCloseFacts(liveStore, now.date, k, res.facts)); } catch { /* outside a request scope: skip the save */ }
    const r = await decideClose({ token: g.token, settings, model, date: now.date, k, res, closeMs: closeMsOf(now.date, k), by: 'page' });
    return NextResponse.json({ tick: r.tick, orders: r.state.orders, armed: r.state.armed, already: r.already });
  } catch (e) {
    if (e instanceof ScalerError) return NextResponse.json({ error: 'SCALER', message: e.message }, { status: 502 });
    return errorResponse(e);
  }
}
