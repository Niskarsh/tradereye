import { DhanClient, DhanError } from '../dhan';
import { decodeJwt } from '../live/time';
import { scaler, type ScalerToken } from '../algoLive/scaler';
import type { Verdict } from '../algoLive/tokenKeeper';

/**
 * (28 Dec 2026) The one Dhan token of the whole app. Trade Assistant makes it (08:45 on market days, or when a signed-in
 * page asks and there is none); the server job, Algo Live's engine and every page use that same one. Signing in with
 * Google is all a page needs: before this, the Dhan login page made a second token, and the two got in each other's way
 * (docs/automation.md, "Two Dhan tokens at once").
 *
 * Node only. Never logged, never written by this app: Trade Assistant keeps it.
 */

/** does Dhan still take this token (its profile: no order, no market data) */
export async function askDhan(token: string): Promise<Verdict> {
  try { await new DhanClient({ token, fetchImpl: (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(5000) }) }).profile(); return 'ok'; }
  catch (e) { return e instanceof DhanError && e.isAuth ? 'bad' : 'unknown'; }
}

export interface DayTokenAnswer { token: string | null; loggingIn?: boolean; message?: string }
interface Deps { get: (login?: boolean, refused?: string) => Promise<ScalerToken>; ask: (t: string) => Promise<Verdict>; now: () => number }

/** many tabs ask at once: one question to Trade Assistant answers them all */
const FRESH_MS = 15_000;
const CHECK_MS = 5 * 60_000;
/** a login that failed is not tried again sooner (Trade Assistant itself tries 3 codes each time) */
const LOGIN_GAP_MS = 5 * 60_000;

export class DayToken {
  private last: { at: number; a: DayTokenAnswer } | null = null;
  private busy: Promise<DayTokenAnswer> | null = null;
  private good = { token: '', at: 0 };
  private login: Promise<void> | null = null;
  private loginAt = -Infinity;
  constructor(private d: Deps) {}

  /** the token as last read, for a request that came with the marker instead of a token (lib/live/guard.ts) */
  get current(): string {
    const t = this.last?.a.token ?? this.kept;
    return t && (decodeJwt(t)?.expMs ?? Infinity) > this.d.now() ? t : '';
  }
  private kept = '';
  /** right after a restart: read once, never a login, so open pages go on without a gap */
  async warm(): Promise<void> { try { const r = await this.d.get(); if (r.token) this.kept ||= r.token; } catch { /* the first page asks again */ } }

  answer(): Promise<DayTokenAnswer> {
    if (this.last && this.d.now() - this.last.at < (this.last.a.token ? FRESH_MS : 2000)) return Promise.resolve(this.last.a);
    this.busy ??= this.read().then((a) => { this.last = { at: this.d.now(), a }; if (a.token) this.kept = a.token; return a; }).finally(() => { this.busy = null; });
    return this.busy;
  }

  private async read(): Promise<DayTokenAnswer> {
    if (this.login) return { token: null, loggingIn: true };
    let r: ScalerToken;
    try { r = await this.d.get(); }
    catch (e) {
      // Trade Assistant not answering for a moment (its own deploy): the token already known goes on
      const known = this.last?.a.token ?? this.kept;
      if (known && (decodeJwt(known)?.expMs ?? Infinity) > this.d.now() + 60_000) return { token: known };
      return { token: null, message: (e as Error).message };
    }
    const t = r.token;
    if (t && (decodeJwt(t)?.expMs ?? Infinity) > this.d.now() + 60_000) {
      if (this.good.token === t && this.d.now() - this.good.at < CHECK_MS) return { token: t };
      const v = await this.d.ask(t);
      if (v === 'ok') this.good = { token: t, at: this.d.now() };
      // no answer proves nothing: the token is used
      if (v !== 'bad') return { token: t };
      this.kept = '';
      return this.logIn(t);
    }
    if (r.configured === false) return { token: null, message: 'Trade Assistant has no DHAN_TOTP_SECRET: it cannot log in by itself.' };
    if (r.autoLogin === false) return { token: null, message: 'Dhan auto-login is switched off (Algo Live, Automation switches).' };
    return this.logIn();
  }

  /** started, not waited for (up to 2 minutes): the page asks again every few seconds */
  private logIn(refused?: string): DayTokenAnswer {
    if (this.d.now() - this.loginAt < LOGIN_GAP_MS) return { token: null, message: 'Trade Assistant could not log in to Dhan: it is tried again within 5 minutes.' };
    this.loginAt = this.d.now();
    this.login = this.d.get(true, refused).then(() => undefined, () => undefined).finally(() => { this.login = null; this.last = null; });
    return { token: null, loggingIn: true };
  }
}

const g = globalThis as unknown as { __teDayToken?: DayToken };
export const dayToken = (): DayToken => (g.__teDayToken ??= new DayToken({ get: (l, r) => scaler.token(l, r), ask: askDhan, now: Date.now }));
