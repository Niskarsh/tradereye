import { NextResponse } from 'next/server';
import { ownerGuard } from '@/lib/live/guard';
import { getBeat, loadSwitches, saveSwitches, setBeat, tradingOff, workerAlive, type Switches, type WorkerBeat } from '@/lib/automation/switches';
import { scaler } from '@/lib/algoLive/scaler';
import { POSTS_FILE, readState, TAGS_FILE, type PostsMemo } from '@/lib/worker/app';

export const dynamic = 'force-dynamic';

/**
 * (23 Dec 2026) The Automation switches and the server jobs' status.
 *   GET  -> { switches, tradingOff, worker, posts } (posts: the latest 16:00 Instagram run, scripts/posts.ts)
 *   POST { switches: { orderBook: false, ... , tradingToday: false } } -> saves them; autoLogin is passed to Trade Assistant
 *   POST { beat } -> the server job's status (scripts/worker.ts, every 15 s)
 */
export async function GET(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  const s = await loadSwitches(true);
  return NextResponse.json({ switches: s, tradingOff: tradingOff(s), worker: getBeat(), workerAlive: workerAlive(), posts: readState<PostsMemo>(POSTS_FILE), tags: readState<PostsMemo>(TAGS_FILE) });
}

export async function POST(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  const b = (await req.json().catch(() => ({}))) as { switches?: Partial<Switches> & { tradingToday?: boolean }; beat?: WorkerBeat };
  if (b.beat) { setBeat(b.beat); return NextResponse.json({ switches: await loadSwitches() }); }
  if (!b.switches) return NextResponse.json({ error: 'BAD_REQUEST', message: 'Nothing to change.' }, { status: 400 });
  const s = await saveSwitches(b.switches);
  let note = '';
  if (typeof b.switches.autoLogin === 'boolean') {
    try { await scaler.automation(b.switches.autoLogin); }
    catch (e) { note = `Saved, but Trade Assistant did not take the auto-login switch: ${(e as Error).message}`; }
  }
  return NextResponse.json({ switches: s, tradingOff: tradingOff(s), note });
}
