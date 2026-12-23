import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { tick } from '@/lib/shorts/publish';
import { pullMetrics } from '@/lib/socialAnalysis/collect';
import { startDailyPosts } from '@/lib/worker/startPosts';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * POST (Authorization: Bearer CRON_SECRET) -> the posting timer: prepares and publishes Instagram Reels that are due,
 * and sets each waiting Reel's next wake-up. Called by the Lambda tradereye-social-timer (infra/social-timer) whenever
 * an EventBridge Scheduler wake-up fires. Public path (no sign-in), so the secret is the lock. Answers with counts only.
 * The same Lambda carries the daily Analysis pull: its schedule (infra/terraform/social-timer.tf) sends { job: "metrics" }.
 * (23 Dec 2026) And the 16:00 / 16:30 IST Instagram run, { job: "posts" }: starts scripts/posts.ts and answers at once.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET?.trim() ?? '';
  if (secret.length < 24) return NextResponse.json({ error: 'NOT_CONFIGURED' }, { status: 503 });
  const got = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(got), b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  const { job } = await req.json().catch(() => ({})) as { job?: string };
  try {
    if (job === 'posts') return NextResponse.json(startDailyPosts(), { status: 202 });
    if (job === 'metrics') { const r = await pullMetrics('timer'); return NextResponse.json({ pulled: r.pulled, failed: r.failed }); }
    return NextResponse.json(await tick());
  }
  catch { return NextResponse.json({ error: 'FAILED' }, { status: 500 }); }
}
