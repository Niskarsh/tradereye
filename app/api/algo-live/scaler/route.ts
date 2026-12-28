import { NextResponse } from 'next/server';
import { errorResponse, guard } from '@/lib/live/guard';
import { fillsFromJournal, istNow, loadState, note, reconcile, saveState } from '@/lib/algoLive/engine';
import { journalOf, journalTrades } from '@/lib/algoLive/fills';
import { monthSheetTitle } from '@/lib/live/time';
import { getSheetsClient } from '@/lib/sheetsApi';
import { killIsOn, scaler, ScalerError } from '@/lib/algoLive/scaler';
import { liveStore } from '@/lib/algoLive/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 90;

/** { action: 'ping' | 'danger' | 'status' | 'squareoff' | 'killstatus' | 'killswitch' }: trading-scaler's view of Dhan, close every bot position now, or Dhan's kill switch */
export async function POST(req: Request) {
  const g = guard(req);
  if (!g.ok) return g.res;
  const { action, check, dismiss } = (await req.json().catch(() => ({}))) as { action?: string; check?: boolean; dismiss?: string };
  try {
    if (action === 'ping') return NextResponse.json(await scaler.ping(g.token));
    // asked every 2 s by the page: no Dhan call, nothing saved
    if (action === 'danger') return NextResponse.json(dismiss ? await scaler.dismiss(g.token, String(dismiss)) : await scaler.danger(g.token, !!check));
    if (action === 'killstatus') return NextResponse.json({ on: killIsOn((await scaler.killStatus(g.token)).status) });
    if (action === 'killswitch') {
      // disarmed first and saved: whatever Dhan answers next, Algo Live sends nothing more
      const s = await loadState(liveStore, istNow().date);
      s.armed = false;
      note(s, 'disarmed: picks are only shown');
      await saveState(liveStore, s);
      let on = false, why = '';
      try { const r = await scaler.killSwitch(g.token); on = killIsOn(r.status); why = r.error ?? ''; }
      catch (e) { if (!(e instanceof ScalerError)) throw e; why = e.message; }
      const after = await loadState(liveStore, istNow().date);
      note(after, on ? 'kill switch ON at Dhan: no orders on the account today' : `kill switch NOT on${why ? `: ${why}` : ''}`);
      await saveState(liveStore, after);
      return NextResponse.json({ on, why, armed: false });
    }
    if (action === 'status' || action === 'squareoff') {
      const s = await loadState(liveStore, istNow().date);
      let done: { done: string[]; errors: string[] } | undefined;
      if (action === 'squareoff') { done = await scaler.squareOff(g.token); note(s, `square-off: ${done.done.join(', ') || 'nothing open'}${done.errors.length ? ` · errors: ${done.errors.join('; ')}` : ''}`); }
      // the executions too: how many shares each entry really filled (a failed read leaves what is known)
      let tradesError = '';
      const [st, trades] = await Promise.all([scaler.status(g.token), g.dhan.trades().catch((e) => { tradesError = (e as Error).message; return undefined; })]);
      reconcile(s, st, trades);
      // entries the trade list had nothing on: the journal's own fills
      let journalNote = '';
      if (s.orders.some((o) => o.status === 'TRADED' && !o.fromTrades)) {
        try {
          const { headers, rows } = await getSheetsClient().readAll(monthSheetTitle(s.date));
          const journal = journalTrades(headers, rows);
          const fixed = fillsFromJournal(s, (o) => journalOf(s.date, o, journal)?.peakQty);
          journalNote = fixed.length ? `, corrected from the journal: ${fixed.join(', ')}` : ', checked against the journal';
        } catch (e) { journalNote = `, journal not read (${(e as Error).message})`; }
      }
      const fills = `fills: ${trades ? `${trades.length} in Dhan's trade list, ${s.orders.filter((o) => o.fromTrades).length} of ${s.orders.filter((o) => o.status === 'TRADED').length} orders confirmed` : `Dhan's trade list not read (${tradesError})`}${journalNote}`;
      await saveState(liveStore, s);
      return NextResponse.json({ status: st, orders: s.orders, squareOff: done, fills });
    }
    return NextResponse.json({ error: 'BAD_REQUEST' }, { status: 400 });
  } catch (e) {
    if (e instanceof ScalerError) return NextResponse.json({ error: 'SCALER', message: e.message }, { status: 502 });
    return errorResponse(e);
  }
}
