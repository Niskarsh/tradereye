import { NextResponse } from 'next/server';
import { DhanClient, DhanError, clientIdFromToken } from '../dhan';
import { SheetsApiError } from '../sheetsApi';
import { ownerRequired } from '../auth/owner';
import { dayToken } from '../auth/dayToken';
import { SERVER_TOKEN } from '../auth/serverToken';

/** Reads the Dhan token from the request. It is sent in a header, never in a URL, and never logged. */
export function tokenFrom(req: Request): string {
  const h = req.headers.get('x-dhan-token') ?? req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const t = h.trim();
  // a signed-in page has no Dhan token: it asks for the server's own. Every caller checks the owner's session first.
  return t === SERVER_TOKEN ? dayToken().current : t;
}

export type Guarded = { ok: true; token: string; clientId?: string; dhan: DhanClient } | { ok: false; res: NextResponse };

/** Signed in as the owner; the Dhan client only when a (matching) token came with the request. */
export type OwnerGuarded = { ok: true; token?: string; clientId?: string; dhan?: DhanClient } | { ok: false; res: NextResponse };

/**
 * For routes that do NOT need Dhan (saved order books, charts already in S3, the sheet, Claude): the owner's Google
 * session is the lock. A Dhan token is still used when one is sent (e.g. to fetch a chart that is not saved yet).
 */
export function ownerGuard(req: Request): OwnerGuarded {
  const denied = ownerRequired(req);
  if (denied) return { ok: false, res: denied };
  const token = tokenFrom(req);
  if (!token) return { ok: true };
  const clientId = clientIdFromToken(token);
  const allowed = process.env.ALLOWED_DHAN_CLIENT_ID?.trim();
  if (allowed && clientId !== allowed) {
    return { ok: false, res: NextResponse.json({ error: 'FORBIDDEN', message: 'This token belongs to a different Dhan account.' }, { status: 403 }) };
  }
  return { ok: true, token, clientId, dhan: new DhanClient({ token }) };
}

/** The answer for a step that needs fresh data from Dhan when no Dhan token was sent. */
export function dhanTokenRequired(what = 'This'): NextResponse {
  return NextResponse.json({ error: 'TOKEN_MISSING', message: `${what} needs fresh data from Dhan: log in on the Dhan login tab first.` }, { status: 401 });
}

/**
 * Routes that need Dhan right now (live data, orders, backfill) go through this. These routes can write to your sheet, so when
 * ALLOWED_DHAN_CLIENT_ID is set only a token issued for that Dhan account is accepted.
 * (Dhan itself still validates the token on every call; this is an extra lock, not a replacement.)
 */
export function guard(req: Request): Guarded {
  // the owner's Google session first (second lock behind proxy.ts): no session, no Dhan, sheet or AI access
  const denied = ownerRequired(req);
  if (denied) return { ok: false, res: denied };
  const token = tokenFrom(req);
  if (!token) return { ok: false, res: NextResponse.json({ error: 'TOKEN_MISSING', message: 'The server has no Dhan login right now. It is asked again within a minute.' }, { status: 401 }) };
  const clientId = clientIdFromToken(token);
  const allowed = process.env.ALLOWED_DHAN_CLIENT_ID?.trim();
  if (allowed && clientId !== allowed) {
    return { ok: false, res: NextResponse.json({ error: 'FORBIDDEN', message: 'This token belongs to a different Dhan account.' }, { status: 403 }) };
  }
  return { ok: true, token, clientId, dhan: new DhanClient({ token }) };
}

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof DhanError) {
    if (e.isAuth) return NextResponse.json({ error: 'TOKEN_EXPIRED', message: 'Dhan rejected the token (expired or invalid). Generate a new one and paste it.' }, { status: 401 });
    if (e.isNoDataPlan) return NextResponse.json({ error: 'NO_DATA_PLAN', message: 'Market data needs the Dhan Data API plan, which is not active on this account.' }, { status: 402 });
    if (e.isRateLimited) return NextResponse.json({ error: 'RATE_LIMITED', message: 'Dhan is rate limiting. Try again in a few seconds.' }, { status: 429 });
    return NextResponse.json({ error: 'DHAN_ERROR', message: e.message }, { status: 502 });
  }
  if (e instanceof SheetsApiError) {
    if (e.status === 429) return NextResponse.json({ error: 'RATE_LIMITED', source: 'sheets', retryAfterSec: e.retryAfterSec ?? 30, message: 'Google Sheets is rate limiting. Slowing down for a moment; nothing is lost.' }, { status: 429 });
    return NextResponse.json({ error: 'SHEETS_ERROR', message: e.message }, { status: 502 });
  }
  return NextResponse.json({ error: 'SERVER_ERROR', message: (e as Error)?.message ?? 'Unexpected error' }, { status: 500 });
}
