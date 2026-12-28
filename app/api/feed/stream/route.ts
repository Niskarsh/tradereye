import { NextResponse } from 'next/server';
import { ownerRequired } from '@/lib/auth/owner';
import { FEED_KEY_HEADER, FEED_PORT, feedKey } from '@/lib/feed/hub';

export const dynamic = 'force-dynamic';

/**
 * GET ?kind=depth|feed|chart&items=1:<security id>,... -> live packets from the server job (lib/feed/hub.ts), as
 * server-sent events (the one kind of answer Cloudflare's tunnel never holds back). The owner's Google session only.
 */
export async function GET(req: Request) {
  const denied = ownerRequired(req);
  if (denied) return denied;
  const q = new URL(req.url).searchParams;
  let up: Response;
  try {
    up = await fetch(`http://127.0.0.1:${FEED_PORT}/stream?kind=${encodeURIComponent(q.get('kind') ?? '')}&items=${encodeURIComponent(q.get('items') ?? '')}`, { headers: { [FEED_KEY_HEADER]: feedKey() }, signal: req.signal, cache: 'no-store' });
  } catch {
    return NextResponse.json({ error: 'NO_FEED', message: 'live prices come from the server job, which is not running (it runs 08:40-15:30 IST on weekdays)' }, { status: 503 });
  }
  if (!up.ok || !up.body) return NextResponse.json({ error: 'NO_FEED', ...(await up.json().catch(() => ({}))) }, { status: up.status || 503 });
  return new Response(up.body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' } });
}
