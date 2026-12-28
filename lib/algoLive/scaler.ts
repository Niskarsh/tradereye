import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * The bridge to trading-scaler (the app on the EC2 server whose fixed IP Dhan allows to place orders).
 *
 * Every call is sealed with AES-256-GCM under a key both apps derive from TE_SHARED_SECRET: nobody without the secret can
 * read it (it carries the Dhan token) or forge it, even over plain HTTP. Each call carries the time and a random nonce;
 * trading-scaler refuses anything older than a minute or seen before. (The same code lives in trading-scaler's
 * src/lib/te.ts.)
 */

const AAD = Buffer.from('tradereye-scaler-v1');

export interface Sealed { v: 1; iv: string; tag: string; data: string }

const keyOf = (secret: string) => createHash('sha256').update(secret, 'utf8').digest();

export function seal(secret: string, payload: Record<string, unknown>, now = Date.now()): Sealed {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  c.setAAD(AAD);
  const data = Buffer.concat([c.update(JSON.stringify({ ...payload, ts: now, nonce: randomBytes(12).toString('hex') }), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

/** opens a sealed message; throws when the key is wrong or anything was changed */
export function open<T = Record<string, unknown>>(secret: string, s: Sealed): T & { ts: number; nonce: string } {
  const d = createDecipheriv('aes-256-gcm', keyOf(secret), Buffer.from(s.iv, 'base64'));
  d.setAAD(AAD);
  d.setAuthTag(Buffer.from(s.tag, 'base64'));
  const text = Buffer.concat([d.update(Buffer.from(s.data, 'base64')), d.final()]).toString('utf8');
  return JSON.parse(text);
}

/** (23 Dec 2026) Trade Assistant's replies that carry the Dhan token are sealed under their own AAD */
const REPLY_AAD = Buffer.from('tradereye-scaler-reply-v1');
export function openReply<T>(secret: string, s: Sealed): T {
  const d = createDecipheriv('aes-256-gcm', keyOf(secret), Buffer.from(s.iv, 'base64'));
  d.setAAD(REPLY_AAD);
  d.setAuthTag(Buffer.from(s.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(s.data, 'base64')), d.final()]).toString('utf8'));
}
export interface ScalerToken { token: string | null; expMs?: number; at?: number; autoLogin?: boolean; configured?: boolean }

export interface ScalerOrder {
  symbol: string; securityId: string; qty: number; targetPrice: number; stopLossPrice: number; correlationId: string;
  /** (8 Dec 2026) the entry's worst price (a LIMIT, immediate-or-cancel) and the usual daily range (sizes the stop's gap) */
  limitPrice?: number; adr?: number;
  /** (16 Dec 2026) the stock's tick, only when coarser than 0.05 */
  tick?: number;
}
export interface ScalerPlaced { symbol: string; correlationId: string; orderId?: string; orderStatus?: string; error?: string }
export interface ScalerLeg { legName: string; orderStatus: string; price: number }
export interface ScalerSuper { orderId: string; correlationId: string; symbol: string; orderStatus: string; qty: number; filledQty: number; avgPrice: number; legs: ScalerLeg[]; error?: string }
export interface ScalerStatus { orders: ScalerSuper[]; positions: { symbol: string; securityId: string; netQty: number; realized: number; unrealized: number }[]; squaredOffAt?: number | null; maxPerDay: number;
  /** (16 Dec 2026) today's rejected stops / targets and what was done about them (an older trading-scaler sends none) */
  alerts?: { at: number; msg: string }[] }

/** (21 Dec 2026) what only he can fix now (trading-scaler src/lib/danger.ts) */
export interface ScalerDanger { securityId: string; symbol: string; kind: 'stop' | 'target' | 'leftover'; price?: number; correlationId?: string; reason: string; at: number }

/** one stock's position and working orders (trading-scaler src/lib/symbolOrders.ts) */
export interface ScalerWorking { id: string; role: 'stop' | 'target' | 'entry' | 'limit'; side: 'BUY' | 'SELL'; qty: number; price: number; status: string; byBot: boolean }
export interface ScalerBook { securityId: string; position: { netQty: number; avgPrice: number; productType: string; realized: number; unrealized: number } | null; working: ScalerWorking[] }

export class ScalerError extends Error {}

/** Dhan reports the switch as ACTIVATE or DEACTIVATE: only its own "on" counts as on */
export const killIsOn = (status?: string) => /^activ/i.test(String(status ?? '').trim());


function config() {
  const url = process.env.TRADING_SCALER_URL?.replace(/\/+$/, '');
  const secret = process.env.TE_SHARED_SECRET;
  if (!url || !secret) throw new ScalerError('trading-scaler is not set up: TRADING_SCALER_URL and TE_SHARED_SECRET are missing on Vercel.');
  return { url, secret };
}

async function call<T>(action: string, token: string, body: Record<string, unknown> = {}, timeoutMs = 20_000): Promise<T> {
  const { url, secret } = config();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`${url}/api/te`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(seal(secret, { action, token, ...body })), signal: ctl.signal, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new ScalerError(String((j as { error?: string }).error ?? `trading-scaler answered HTTP ${r.status}`));
    return j as T;
  } catch (e) {
    if (e instanceof ScalerError) throw e;
    throw new ScalerError(`trading-scaler could not be reached: ${(e as Error).name === 'AbortError' ? 'timed out' : (e as Error).message}`);
  } finally { clearTimeout(timer); }
}

export const scaler = {
  ping: (token: string) => call<{ ok: true; now: number; ip?: string; maxPerDay: number }>('ping', token),
  place: (token: string, orders: ScalerOrder[]) => call<{ placed: ScalerPlaced[] }>('place', token, { orders }, 30_000),
  status: (token: string) => call<ScalerStatus>('status', token),
  /** from trading-scaler's memory (no Dhan call); check: it reads Dhan first */
  danger: (token: string, check = false) => call<{ danger: ScalerDanger[] }>('danger', token, { check }, check ? 20_000 : 5000),
  /** (23 Dec 2026) "I added it myself": that warning is not shown or sent to his phone again today */
  dismiss: (token: string, key: string) => call<{ danger: ScalerDanger[] }>('danger', token, { dismiss: key }, 5000),
  /** (23 Dec 2026) no Dhan token needed: today's token from Trade Assistant's 08:45 auto-login (login: log in now if none) */
  /** `refused`: a token Dhan no longer takes: Trade Assistant checks it itself and logs in again if that is so (28 Dec 2026) */
  token: async (login = false, refused = ''): Promise<ScalerToken> => openReply<ScalerToken>(config().secret, (await call<{ sealed: Sealed }>('token', '', { login, ...(refused ? { refused } : {}) }, login || refused ? 120_000 : 10_000)).sealed),
  automation: (autoLogin: boolean) => call<{ autoLogin: boolean }>('automation', '', { autoLogin }, 10_000),
  notify: (title: string, message: string, urgent = false) => call<{ ok: true }>('notify', '', { title, message, urgent }, 10_000),
  squareOff: (token: string) => call<{ done: string[]; errors: string[] }>('squareoff', token, {}, 60_000),
  killStatus: (token: string) => call<{ status: string }>('killstatus', token),
  killSwitch: (token: string) => call<{ status: string; error?: string }>('killswitch', token),
  // one stock, from the Charts page (every order of that stock, hand-placed ones included)
  book: (token: string, securityId: string) => call<ScalerBook>('book', token, { securityId }),
  clearAll: (token: string, securityId: string) => call<{ errors: string[]; book: ScalerBook }>('clearall', token, { securityId }, 40_000),
  flatten: (token: string, securityId: string) => call<{ done: string[]; errors: string[]; book: ScalerBook }>('flatten', token, { securityId }, 60_000),
  move: (token: string, securityId: string, id: string, price: number, tick?: number) => call<{ book: ScalerBook }>('move', token, { securityId, id, price, tick }, 30_000),
  cancel: (token: string, securityId: string, id: string) => call<{ book: ScalerBook }>('cancel', token, { securityId, id }, 30_000),
  /** the open position's stop (stop-limit) and / or target (limit), paired with what is there when it has no stop, cancelling each other (trading-scaler) */
  addStop: (token: string, securityId: string, stop?: number, target?: number, tick?: number) => call<{ done: string[]; errors: string[]; book: ScalerBook }>('addstop', token, { securityId, stop, target, tick }, 30_000),
};
