import { NextResponse } from 'next/server';
import { ownerGuard } from '@/lib/live/guard';
import { istNow, loadModelOf, loadSettings, loadState, recordList, tradedModel } from '@/lib/algoLive/engine';
import { liveStore } from '@/lib/algoLive/store';
import { activeOf } from '@/lib/algoLive/active';
import { protectLevels } from '@/lib/algoLive/levels';
import { filledOf } from '@/lib/algoLive/outcome';
import { engineInfo, engineLive } from '@/lib/algoLive/runner';

export const dynamic = 'force-dynamic';

/**
 * The day so far (list, vetoes, closes scored, orders, log), the model in use (without its trees or gate history), and a
 * line on each model (narrow, wide, TP2) so the page can show what a switch would trade.
 */
export async function GET(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  const { date } = istNow();
  const fresh = new URL(req.url).searchParams.has('fresh');
  let state, model, settings, narrow, wide, w;
  try {
    [state, settings, narrow, wide, w] = await Promise.all([loadState(liveStore, date), loadSettings(liveStore), loadModelOf(liveStore, 'narrow', fresh), loadModelOf(liveStore, 'wide', fresh), loadModelOf(liveStore, 'w', fresh)]);
    model = tradedModel(settings.version === 'wide' ? wide : settings.version === 'w' ? w : narrow, settings);
  }
  catch (e) { return NextResponse.json({ error: 'S3', message: `Could not read Algo Live's files in S3: ${(e as Error).message}` }, { status: 502 }); }
  const m = model ? (({ models, parity, gate, list, ...rest }) => ({ ...rest, trees: models.reduce((a, x) => a + x.trees.length, 0), parityWorst: parity?.worst ?? null, active: activeOf(rest), gated: !!gate, listTop: list?.top ?? null }))(model) : null;
  const line = (x: typeof narrow) => (x ? { month: x.month, iteration: activeOf(x).iteration, name: activeOf(x).name, standAside: x.standAside, threshold: x.threshold, valTrades: x.valTrades, valR: x.valR } : null);
  const levels = Object.fromEntries(state.orders.map((o) => [o.correlationId, protectLevels({ ...o, qty: filledOf(o) }, state.list.find((x) => x.symbol === o.symbol)?.avgVol)]));
  return NextResponse.json({ now: Date.now(), date, state, levels, record: recordList(state.list), model: m, settings, versions: { narrow: line(narrow), wide: line(wide), w: line(w) }, scaler: !!(process.env.TRADING_SCALER_URL && process.env.TE_SHARED_SECRET), engine: { ...engineInfo(), live: engineLive() } });
}
