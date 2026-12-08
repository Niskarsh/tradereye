import { NextResponse } from 'next/server';
import { guard, ownerGuard } from '@/lib/live/guard';
import { engineHello, engineInfo, engineLive } from '@/lib/algoLive/runner';

export const dynamic = 'force-dynamic';

/**
 * Algo Live's live-feed engine (lib/algoLive/runner.ts).
 *   POST: the page's hello with the Dhan token (header, as every Dhan route): the engine keeps it in memory and runs
 *         the day's closes itself, within about a second of each. Sent on opening the page and every 30 s.
 *   GET:  what it is doing.
 */
export async function POST(req: Request) {
  const g = guard(req);
  if (!g.ok) return g.res;
  return NextResponse.json({ engine: engineHello(g.token), live: engineLive() });
}

export async function GET(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  return NextResponse.json({ engine: engineInfo(), live: engineLive() });
}
