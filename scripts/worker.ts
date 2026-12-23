/**
 * (23 Dec 2026) tradereye's server job: the market-day steps that needed a browser tab, done on the tradereye machine by
 * themselves. Runs next to the app as its own pm2 process (scripts/deploy-ec2.sh starts it):
 *   node_modules/.bin/tsx --env-file=.env.local scripts/worker.ts
 *
 * Every weekday, IST (lib/worker/plan.ts has the times; the machine's clock stays UTC):
 *   08:46        the day's Dhan token from Trade Assistant (it logs in at 08:45 with the TOTP secret). None by 08:52:
 *                ask it to log in now; none by 09:02: phone alert.
 *   08:46-15:35  hands the token to Algo Live's engine every 30 s (as the open page did)
 *   08:50-09:10  makes Algo Live's day list (as "Make the day list")
 *   09:12        arms Algo Live, once a day, if trading is on (Automation switches); disarm by hand and it stays disarmed
 *   09:13-15:35  Live recording: yesterday's logs cleared (once a day, never again after a restart), your trades into the sheet
 *   09:15-15:30  records the Order Book (the saved list; at 09:25 TP2's best 50; any stock you trade is added and kept;
 *                too much memory: the lowest-ranked stock not traded stops being recorded)
 *   16:00        on a day with trades: the Instagram post and every slide as a story (the Posts page, in headless Chromium)
 * Each step has a switch on Algo Live (lib/automation/switches.ts). The open pages show what this does (/api/automation).
 *
 * It signs in to the app as the owner with its own session cookie (made from AUTH_SECRET, like a Google sign-in), and
 * talks to the app on this machine only (http://127.0.0.1:3000). The Dhan token is kept in memory, never written or logged.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createSession, SESSION_COOKIE } from '../lib/auth/session';
import { scaler } from '../lib/algoLive/scaler';
import { clientIdFromToken } from '../lib/dhan';
import { Recorder } from '../lib/book/recorder';
import type { WatchItem } from '../lib/book/sheet';
import { openOrderSocket } from '../lib/live/orderSocket';
import type { Switches, WorkerBeat } from '../lib/automation/switches';
import { diffList, ist, memoFor, mergeList, nextToShed, T, within, type DayMemo } from '../lib/worker/plan';

const BASE = (process.env.WORKER_APP_URL ?? 'http://127.0.0.1:3000').replace(/\/+$/, '');
const MAX_RSS_MB = Number(process.env.WORKER_MAX_RSS_MB ?? 700);
const STATE_DIR = process.env.WORKER_STATE_DIR ?? join(homedir(), '.tradereye-worker');
const MEMO_FILE = join(STATE_DIR, 'day.json');

// ---------------------------------------------------------------------------------------------------------- basics
let cookie = '';
let token = '';
let tokenExp = 0;
let switches: Switches | null = null;
const log: { at: number; msg: string }[] = [];
function say(msg: string) {
  const t = ist();
  console.log(`${t.date} ${t.hhmm} IST  ${msg}`);
  log.push({ at: Date.now(), msg });
  if (log.length > 200) log.splice(0, log.length - 200);
}
async function alert(title: string, message: string, urgent = false) {
  say(`ALERT ${title}: ${message}`);
  try { await scaler.notify(title, message, urgent); } catch (e) { say(`phone alert not sent: ${(e as Error).message}`); }
}

function readMemo(): DayMemo | null { try { return JSON.parse(readFileSync(MEMO_FILE, 'utf8')); } catch { return null; } }
let memo: DayMemo = memoFor(readMemo(), ist().date);
function saveMemo() { try { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(MEMO_FILE, JSON.stringify(memo), { mode: 0o600 }); } catch (e) { say(`could not save the day's notes: ${(e as Error).message}`); } }

async function signIn() {
  const email = process.env.OWNER_EMAIL?.trim(), sub = process.env.OWNER_GOOGLE_ID?.trim();
  if (!email || !sub || !process.env.AUTH_SECRET) throw new Error('OWNER_EMAIL, OWNER_GOOGLE_ID and AUTH_SECRET must be in .env.local');
  cookie = await createSession({ email, sub, name: 'tradereye server job' });
}

/** the app on this machine, signed in as the owner, with the Dhan token when there is one */
function app(path: string, init: RequestInit = {}): Promise<Response> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> ?? {}), cookie: `${SESSION_COOKIE}=${cookie}` };
  if (token) headers['x-dhan-token'] = token;
  return fetch(`${BASE}${path}`, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(60_000) });
}
async function appJson<T>(path: string, body?: unknown): Promise<T> {
  const r = await app(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j as { message?: string }).message ?? `HTTP ${r.status}`) as Error & { code?: string }; e.code = (j as { error?: string }).error; throw e; }
  return j as T;
}

// ------------------------------------------------------------------------------------------------------ Dhan token
let tokenAsked = 0, loginAsked = 0;
async function ensureToken(t = ist()) {
  if (token && Date.now() < tokenExp - 60_000) return;
  if (!within(t, T.tokenFrom, T.engineTo) && !within(t, T.postsFrom, T.postsTo)) return;
  if (Date.now() - tokenAsked < 60_000) return;
  tokenAsked = Date.now();
  const force = t.min >= T.forceLogin && Date.now() - loginAsked > 5 * 60_000 && t.min < T.engineTo;
  if (force) loginAsked = Date.now();
  try {
    const r = await scaler.token(force);
    if (r.token) { token = r.token; tokenExp = r.expMs ?? Date.now() + 12 * 3600_000; say(`Dhan token from Trade Assistant (made ${r.at ? ist(r.at).hhmm : '?'} IST)`); return; }
    if (force) say(`Trade Assistant has no Dhan token (auto-login ${r.autoLogin ? 'on' : 'off'}${r.configured ? '' : ', DHAN_TOTP_SECRET not set'})`);
  } catch (e) { say(`could not ask Trade Assistant for the token: ${(e as Error).message}`); }
  if (!token && t.min >= T.tokenAlarm && t.min < T.engineTo && !memo.tokenAlarm) {
    memo.tokenAlarm = true; saveMemo();
    await alert('No Dhan token', 'Nothing automatic can run (Algo Live, Order Book, Live recording). Log in on the Dhan login tab and open Algo Live.', true);
  }
}
// --------------------------------------------------------------------------------------------------- Algo Live
let engineAt = 0, algoNote = '';
async function algoLive(t = ist()) {
  if (!token || !within(t, T.tokenFrom, T.engineTo)) return;
  if (Date.now() - engineAt >= 30_000) { engineAt = Date.now(); await appJson('/api/algo-live/engine', {}).catch((e) => say(`engine hello failed: ${(e as Error).message}`)); }
  type Snap = { date: string; state?: { list: unknown[]; armed: boolean; dayList?: { symbol: string; inList?: boolean; rank: number | null }[] }; settings?: { version?: string } };
  if (within(t, T.listFrom, T.listTo) && !memo.listMade) {
    const s = await appJson<Snap>('/api/algo-live/state').catch(() => null);
    if (s?.date === t.date && s.state?.list.length) { memo.listMade = true; saveMemo(); }
    else if (s) {
      say('making the day list');
      try {
        const a = await appJson<{ candidates: number }>('/api/algo-live/list', { phase: 'scan' });
        for (let from = 0; ;) { const r = await appJson<{ next: number; done: boolean }>('/api/algo-live/list', { phase: 'screen', from, n: 25 }); from = r.next; if (r.done) break; }
        memo.listMade = true; saveMemo();
        algoNote = `day list made from ${a.candidates} candidates`; say(algoNote);
      } catch (e) { algoNote = `day list failed (tries again in a minute): ${(e as Error).message}`; say(algoNote); }
    }
  }
  if (within(t, T.armFrom, T.armTo) && !memo.armed) {
    const s = await appJson<Snap>('/api/algo-live/state').catch(() => null);
    if (!s?.state) return;
    const off = (await appJson<{ tradingOff: string | null }>('/api/automation').catch(() => ({ tradingOff: 'switches unreadable' }))).tradingOff;
    memo.armed = true; saveMemo(); // once a day, whatever happens: disarmed by hand stays disarmed
    if (off) { algoNote = `not armed: ${off}`; say(algoNote); return; }
    if (!s.state.list.length) { algoNote = 'not armed: there is no day list'; await alert('Algo Live not armed', 'The day list was not made: open Algo Live.', true); return; }
    if (s.state.armed) { algoNote = 'already armed'; return; }
    try { await appJson('/api/algo-live/control', { armed: true }); algoNote = 'armed at 09:12 (trading on)'; say(algoNote); }
    catch (e) { algoNote = `arming failed: ${(e as Error).message}`; await alert('Algo Live not armed', algoNote, true); }
  }
}

// ---------------------------------------------------------------------------------------------- Live recording
type Group = { symbol: string; status: string };
const live = {
  on: false, status: 'off', note: '', clientId: '', sock: null as { close(): void } | null, queue: [] as unknown[],
  timer: null as NodeJS.Timeout | null, flushTimer: null as NodeJS.Timeout | null, busy: false, lastSync: 0, lastRecent: 0,
  groups: [] as Group[],
};
async function liveSync(force = false) {
  if (!live.on || live.busy) return;
  if (!force && Date.now() - live.lastSync < 4000) return;
  live.busy = true; live.lastSync = Date.now();
  const includeRecent = force || Date.now() - live.lastRecent >= 30_000;
  let next = 20_000;
  try {
    const r = await appJson<{ groups: Group[]; totals: { openCount: number; closedCount: number }; warnings: string[] }>('/api/live/sync', { includeRecent });
    if (includeRecent) live.lastRecent = Date.now();
    live.groups = r.groups;
    live.note = `${r.totals.closedCount} closed, ${r.totals.openCount} open${r.warnings[0] ? ` · ${r.warnings[0]}` : ''}`;
    next = r.totals.openCount > 0 ? 8000 : 20_000;
  } catch (e) {
    const err = e as Error & { code?: string };
    live.note = err.message;
    if (err.code === 'TOKEN_EXPIRED' || err.code === 'TOKEN_MISSING') { token = ''; stopLive('Dhan token expired'); return; }
    if (err.code === 'RATE_LIMITED') next = 30_000;
  } finally { live.busy = false; }
  if (live.on) { if (live.timer) clearTimeout(live.timer); live.timer = setTimeout(() => void liveSync(), next); }
}
async function startLive() {
  if (live.on) return;
  try {
    if (!memo.logsCleared) { await appJson('/api/live/clear-logs', {}); memo.logsCleared = true; saveMemo(); say('Live: yesterday\'s logs cleared'); }
    const p = await appJson<{ clientId: string }>('/api/live/profile', {});
    live.on = true; live.status = 'running'; live.clientId = p.clientId;
    live.sock = openOrderSocket({
      token, clientId: p.clientId,
      onState: (s, d) => { if (s === 'failed') live.note = `order feed: ${d ?? 'failed'}`; },
      onMessage: (m) => {
        live.queue.push(m);
        if (!live.flushTimer) live.flushTimer = setTimeout(async () => {
          live.flushTimer = null;
          const batch = live.queue.splice(0, 50);
          if (batch.length) await appJson('/api/live/event', { messages: batch }).catch(() => undefined);
          void liveSync();
        }, 2500);
      },
    });
    say('Live recording started');
    await liveSync(true);
  } catch (e) { live.status = 'error'; live.note = (e as Error).message; say(`Live recording did not start (tries again in a minute): ${live.note}`); }
}
function stopLive(why: string) {
  if (!live.on) return;
  live.on = false; live.status = 'stopped'; live.note = why;
  live.sock?.close(); live.sock = null;
  if (live.timer) clearTimeout(live.timer);
  say(`Live recording stopped: ${why}`);
}
const tradedToday = () => [...new Set(live.groups.map((g) => g.symbol.toUpperCase()))];

// ------------------------------------------------------------------------------------------------- Order Book
const book = { rec: null as Recorder | null, note: '', shed: new Set<string>(), followAt: 0, memAt: 0 };
async function savedList(): Promise<WatchItem[]> { const j = await appJson<{ list?: WatchItem[] }>('/api/book/watchlist'); return Array.isArray(j.list) ? j.list : []; }
async function saveList(symbols: string[]): Promise<WatchItem[]> { return (await appJson<{ list: WatchItem[] }>('/api/book/watchlist', { symbols })).list; }
async function orderBook(t = ist()) {
  const want = !!switches?.orderBook && within(t, T.bookFrom, T.bookTo) && !!token;
  if (!want) {
    if (book.rec && book.rec.info.status === 'recording') { await book.rec.stop(); book.note = within(t, T.bookFrom, T.bookTo) ? 'switched off' : 'market closed: saved and stopped'; say(`Order Book: ${book.note}`); }
    return;
  }
  // 09:25: TP2's best 50 (+ traded) become the list, once a day
  if (switches?.bestFifty && t.min >= T.bestFifty && !memo.bestFifty) {
    const s = await appJson<{ state?: { dayList?: { symbol: string; inList?: boolean; rank: number | null }[] }; settings?: { version?: string } }>('/api/algo-live/state').catch(() => null);
    if (s && s.settings?.version !== 'w') { memo.bestFifty = 'not TP2'; saveMemo(); }
    const best = s?.state?.dayList?.filter((x) => x.inList && x.rank !== null).sort((a, b) => a.rank! - b.rank!).map((x) => x.symbol) ?? [];
    if (best.length) {
      try { await saveList(mergeList(tradedToday(), best)); memo.bestFifty = best.slice(0, 3).join(','); saveMemo(); book.shed.clear(); say(`Order Book: list is now TP2's best ${best.length}${tradedToday().length ? ' + traded' : ''}`); }
      catch (e) { say(`Order Book: best 50 not saved: ${(e as Error).message}`); }
    }
  }
  const rec = book.rec ??= new Recorder(app);
  if (rec.info.status !== 'recording' && rec.info.status !== 'loading') {
    const list = await savedList().catch(() => []);
    if (!list.length) { book.note = 'the saved list is empty'; return; }
    say(`Order Book: recording ${list.length} stocks`);
    await rec.start(list, token, clientIdFromToken(token) ?? '');
    book.followAt = Date.now();
    return;
  }
  // every minute: follow the saved list (changed on the page, or by the best 50), keep traded stocks on it
  if (Date.now() - book.followAt >= 60_000) {
    book.followAt = Date.now();
    try {
      let saved = await savedList();
      const traded = tradedToday(), on = new Set(saved.map((w) => w.symbol));
      const missing = traded.filter((s) => !on.has(s));
      if (missing.length) { saved = await saveList(mergeList(traded, saved.map((w) => w.symbol))); say(`Order Book: added what you traded: ${missing.join(', ')}`); }
      const skip = new Set(saved.filter((w) => book.shed.has(w.symbol)).map((w) => w.securityId));
      const { add, remove } = diffList(rec.list, saved, skip);
      for (const w of remove) await rec.remove(w.securityId);
      if (add.length) await rec.add(add);
      if (add.length || remove.length) say(`Order Book: list followed (+${add.length} −${remove.length})`);
    } catch (e) { book.note = `could not read the saved list: ${(e as Error).message}`; }
  }
  // memory: the lowest-ranked stock not traded stops being recorded (stays on the saved list)
  if (Date.now() - book.memAt >= 30_000) {
    book.memAt = Date.now();
    const mb = Math.round(process.memoryUsage().rss / 1048576);
    if (mb > MAX_RSS_MB) {
      const drop = nextToShed(rec.list.map((w) => w.symbol), new Set(tradedToday()));
      const w = rec.list.find((x) => x.symbol === drop);
      if (w) { book.shed.add(w.symbol); await rec.remove(w.securityId); book.note = `memory ${mb} MB: stopped recording ${w.symbol} (${book.shed.size} dropped today)`; say(`Order Book: ${book.note}`); }
    }
  }
}

// ---------------------------------------------------------------------------------------------- 16:00 posts
let postsBusy = false;
async function posts(t = ist()) {
  if (postsBusy || !within(t, T.postsFrom, T.postsTo)) return;
  if (memo.posts?.done) return;
  if (!switches?.instaPost && !switches?.instaStories) { memo.posts = { done: true, tries: 0, note: 'post and stories are switched off' }; saveMemo(); return; }
  if ((memo.posts?.tries ?? 0) >= 2) return;
  postsBusy = true;
  try {
    // traded today? (from the journal capture; asks Dhan once more in case Live recording was off)
    let traded = tradedToday().length > 0;
    if (!traded && token) traded = ((await appJson<{ groups: Group[] }>('/api/live/sync', { includeRecent: false }).catch(() => ({ groups: [] }))).groups.length > 0);
    if (!traded) { memo.posts = { done: true, tries: 0, note: 'no trades today: nothing posted' }; saveMemo(); say(`Instagram: ${memo.posts.note}`); return; }
    memo.posts = { done: false, tries: (memo.posts?.tries ?? 0) + 1, note: 'posting…' }; saveMemo();
    say('Instagram: opening the Posts page');
    const r = await runPostsPage();
    const note = r.skipped ?? `${r.posted ? 'posted' : 'post not sent (already up or off)'}; stories: ${r.stories?.length ? r.stories.join(', ') : 'none sent'}${r.errors.length ? ` · ${r.errors.join(' · ')}` : ''}`;
    const failedHard = r.errors.some((e) => !e.startsWith('Claude did not write'));
    memo.posts = { done: !failedHard || memo.posts.tries >= 2, tries: memo.posts.tries, note };
    saveMemo(); say(`Instagram: ${note}`);
    if (failedHard && memo.posts.done) await alert('Instagram not fully posted', `${note}. Open Socials → Posts: it sends only what is missing.`);
  } catch (e) {
    memo.posts = { done: (memo.posts?.tries ?? 1) >= 2, tries: memo.posts?.tries ?? 1, note: `failed: ${(e as Error).message}` }; saveMemo();
    say(`Instagram: ${memo.posts.note}`);
    if (memo.posts.done) await alert('Instagram not posted', `${memo.posts.note}. Post from Socials → Posts.`);
  } finally { postsBusy = false; }
}
async function runPostsPage(): Promise<{ skipped?: string; posted?: boolean; stories?: string[]; errors: string[] }> {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
    await ctx.addCookies([{ name: SESSION_COOKIE, value: cookie, url: BASE }]);
    await ctx.addInitScript((tk: string) => { try { localStorage.setItem('dhanToken', tk); } catch { /* none */ } }, token);
    const page = await ctx.newPage();
    const q = `auto=1&post=${switches?.instaPost ? 1 : 0}&stories=${switches?.instaStories ? 1 : 0}`;
    await page.goto(`${BASE}/socials/posts?${q}`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForFunction(() => (window as unknown as { __autoPosts?: { done: boolean } }).__autoPosts?.done, null, { timeout: 20 * 60_000, polling: 2000 });
    return await page.evaluate(() => (window as unknown as { __autoPosts: { skipped?: string; posted?: boolean; stories?: string[]; errors: string[] } }).__autoPosts);
  } finally { await browser.close().catch(() => undefined); }
}

// ------------------------------------------------------------------------------------------------------ the loop
async function beat() {
  const b: WorkerBeat = {
    at: Date.now(), token: !!token,
    recorder: { status: book.rec?.info.status ?? 'idle', stocks: book.rec?.info.status === 'recording' ? book.rec.list.length : 0, rssMb: Math.round(process.memoryUsage().rss / 1048576), note: book.note || undefined },
    live: { status: live.status, note: live.note || undefined },
    algo: { note: algoNote || undefined },
    posts: memo.posts ? { date: memo.date, note: memo.posts.note } : undefined,
    log: log.filter((l) => ist(l.at).date === ist().date).slice(-60),
  };
  try { const j = await appJson<{ switches: Switches }>('/api/automation', { beat: b }); switches = j.switches; }
  catch (e) { if ((e as { code?: string }).code === 'LOGIN_REQUIRED') await signIn().catch(() => undefined); }
}

let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const t = ist();
    if (memo.date !== t.date) { memo = memoFor(null, t.date); saveMemo(); token = ''; tokenExp = 0; algoNote = ''; book.shed.clear(); book.note = ''; book.rec = null; live.groups = []; log.length = 0; }
    await beat();
    if (!switches) return; // the app is not answering yet
    await ensureToken(t);
    await algoLive(t).catch((e) => say(`Algo Live step failed: ${(e as Error).message}`));
    if (switches.liveRecording && token && within(t, T.liveFrom, T.liveTo)) await startLive();
    else if (live.on) stopLive(within(t, T.liveFrom, T.liveTo) ? 'switched off' : 'market closed');
    await orderBook(t).catch((e) => say(`Order Book step failed: ${(e as Error).message}`));
    void posts(t); // can take minutes: runs beside the loop
  } finally { ticking = false; }
}

async function main() {
  await signIn();
  say(`server job started (app ${BASE}, memory cap ${MAX_RSS_MB} MB)`);
  await tick();
  setInterval(() => void tick(), 15_000);
  const bye = async (sig: string) => {
    say(`stopping (${sig})`);
    stopLive('server job stopped');
    if (book.rec?.info.status === 'recording') await book.rec.stop().catch(() => undefined); // saves the last minutes
    process.exit(0);
  };
  process.on('SIGINT', () => void bye('SIGINT'));
  process.on('SIGTERM', () => void bye('SIGTERM'));
}
main().catch((e) => { console.error(e); process.exit(1); });
