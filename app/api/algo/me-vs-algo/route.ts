import { NextResponse } from 'next/server';
import { lookupSecurityId } from '@/lib/dhan';
import { errorResponse, ownerGuard } from '@/lib/live/guard';
import { getChunk, putChunk } from '@/lib/book/s3';
import { getSheetsClient } from '@/lib/sheetsApi';
import { dayIsOver } from '@/lib/candles/store';
import { liveStore } from '@/lib/algoLive/store';
import { meVsAlgo, setExcluded } from '@/lib/algoLive/meVsAlgo';
import { istDateKey } from '@/lib/live/time';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** GET -> every Algo Live trade: what it proposed, what he did, what the untouched bracket did (read only) */
export async function GET(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  try {
    const now = Date.now();
    return NextResponse.json(await meVsAlgo(liveStore, getSheetsClient(), istDateKey(now),
      { store: { get: getChunk, put: putChunk }, dhan: g.dhan, lookupSecurityId: (s) => lookupSecurityId(s) }, (d) => dayIsOver(d, now)));
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST { key: "date|symbol|time", exclude: boolean, reason? } -> leave a trade out of the totals, or count it again */
export async function POST(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  try {
    const b = await req.json().catch(() => ({})) as { key?: string; exclude?: boolean; reason?: string };
    if (typeof b.key !== 'string') return NextResponse.json({ error: 'BAD_REQUEST', message: 'key is needed' }, { status: 400 });
    await setExcluded(liveStore, b.key, !!b.exclude, typeof b.reason === 'string' ? b.reason : '');
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
