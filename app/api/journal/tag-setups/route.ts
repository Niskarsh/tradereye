import { NextResponse } from 'next/server';
import { getChunk, putChunk } from '@/lib/book/s3';
import { loadDayMinutes, loadTradeCandles } from '@/lib/candles/store';
import { lookupSecurityId } from '@/lib/dhan';
import { errorResponse, ownerGuard } from '@/lib/live/guard';
import { tagDay, tagSummary } from '@/lib/live/setupTag';
import { getSheetsClient } from '@/lib/sheetsApi';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * POST { date } -> tags that day's untagged journal trades momentum / reversal from their charts and entries
 * (lib/live/setupTag.ts). The journal's button and the 16:00 job (scripts/posts.ts) both use this. No Claude.
 */
export async function POST(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  try {
    const date = String(((await req.json().catch(() => ({}))) as { date?: string }).date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'BAD_REQUEST', message: 'Which day?' }, { status: 400 });
    const deps = { store: { get: getChunk, put: putChunk }, dhan: g.dhan, lookupSecurityId: (s: string) => lookupSecurityId(s) };
    const r = await tagDay({
      sheets: getSheetsClient(),
      candles: async (symbol, d, securityId) => {
        const day = await loadDayMinutes(deps, { symbol, date: d, securityId });
        const { daily } = await loadTradeCandles(deps, { symbol, date: d, securityId, parts: ['daily'] });
        if (!daily) throw new Error('its daily candles are not saved and the server has no Dhan login right now');
        return { day, daily };
      },
    }, date);
    return NextResponse.json({ ...r, summary: tagSummary(r) });
  } catch (e) { return errorResponse(e); }
}
