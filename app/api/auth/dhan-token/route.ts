import { NextResponse } from 'next/server';
import { ownerRequired } from '@/lib/auth/owner';
import { dayToken } from '@/lib/auth/dayToken';

export const dynamic = 'force-dynamic';

/** GET -> the app's one Dhan token (lib/auth/dayToken.ts), for the signed-in owner only: { token | null, loggingIn?, message? } */
export async function GET(req: Request) {
  const denied = ownerRequired(req);
  if (denied) return denied;
  return NextResponse.json(await dayToken().answer(), { headers: { 'cache-control': 'no-store, private' } });
}
