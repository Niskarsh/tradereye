import { NextResponse } from 'next/server';
import { ownerRequired } from '@/lib/auth/owner';
import { dayToken } from '@/lib/auth/dayToken';
import { decodeJwt } from '@/lib/live/time';

export const dynamic = 'force-dynamic';

/**
 * GET -> is the server logged in to Dhan (the signed-in owner only): { connected, clientId?, expiresAtMs?, loggingIn?, message? }.
 * Never the token: pages ask the server for everything (lib/auth/serverToken.ts).
 */
export async function GET(req: Request) {
  const denied = ownerRequired(req);
  if (denied) return denied;
  const { token, ...rest } = await dayToken().answer();
  const info = token ? decodeJwt(token) : null;
  return NextResponse.json({ connected: !!token, clientId: info?.dhanClientId, expiresAtMs: info?.expMs, ...rest }, { headers: { 'cache-control': 'no-store, private' } });
}
