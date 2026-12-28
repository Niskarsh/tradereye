import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createSession, SESSION_COOKIE } from '../auth/session';

/**
 * (23 Dec 2026) How the server job (scripts/worker.ts) and the 16:00 posting (scripts/posts.ts) talk to the app on this
 * machine: signed in as the owner with their own session cookie (made from AUTH_SECRET, like a Google sign-in), the Dhan
 * token in a header when there is one. Node only.
 */
export const BASE = (process.env.WORKER_APP_URL ?? 'http://127.0.0.1:3000').replace(/\/+$/, '');
export const STATE_DIR = process.env.WORKER_STATE_DIR ?? join(homedir(), '.tradereye-worker');

export class AppClient {
  cookie = '';
  token = '';
  async signIn() {
    const email = process.env.OWNER_EMAIL?.trim(), sub = process.env.OWNER_GOOGLE_ID?.trim();
    if (!email || !sub || !process.env.AUTH_SECRET) throw new Error('OWNER_EMAIL, OWNER_GOOGLE_ID and AUTH_SECRET must be in .env.local');
    this.cookie = await createSession({ email, sub, name: 'tradereye server job' });
  }
  /** fetch on the app (keeps `this`: safe to pass around, e.g. to the Recorder) */
  fetch = (path: string, init: RequestInit = {}): Promise<Response> => {
    const headers: Record<string, string> = { ...(init.headers as Record<string, string> ?? {}), cookie: `${SESSION_COOKIE}=${this.cookie}` };
    if (this.token) headers['x-dhan-token'] = this.token;
    return fetch(`${BASE}${path}`, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(60_000) });
  };
  async json<T>(path: string, body?: unknown): Promise<T> {
    const r = await this.fetch(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((j as { message?: string }).message ?? `HTTP ${r.status}`) as Error & { code?: string }; e.code = (j as { error?: string }).error; throw e; }
    return j as T;
  }
}

/** a small JSON file in STATE_DIR (mode 600) */
export function readState<T>(name: string): T | null { try { return JSON.parse(readFileSync(join(STATE_DIR, name), 'utf8')) as T; } catch { return null; } }
export function writeState(name: string, value: unknown) { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(join(STATE_DIR, name), JSON.stringify(value), { mode: 0o600 }); }

/** the day's Instagram run (scripts/posts.ts writes it; Algo Live shows it) */
export interface PostsMemo { date: string; done: boolean; tries: number; note: string; at: number }
export const POSTS_FILE = 'posts.json';
/** the day's momentum / reversal tagging (scripts/posts.ts writes it; Algo Live shows it): the same shape */
export const TAGS_FILE = 'tags.json';
