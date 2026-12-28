import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { DEPTH_URL, disconnectCode, disconnectReason, FEED_URL } from '../book/feed';
import { KINDS, SEG_NAME, split, validItem, type FeedKind } from './packets';

/**
 * (28 Dec 2026) Live prices and order books for every open page, from the server. Runs inside the server job
 * (scripts/worker.ts). Pages used to open their own connections to Dhan; Dhan allows 5 per account and drops the oldest,
 * so a laptop and a phone together could cut Algo Live's own feed. Now only this machine talks to Dhan:
 *
 *  - the Order Book's packets are the recorder's own, passed on as they arrive (no extra connection);
 *  - Charts, and stocks the recorder does not have, share ONE connection per kind, opened only while a page needs it.
 *
 * Trading first: nothing is done here while no page is open; packets go out in small batches (BATCH_MS); and from just
 * before to just after each close Algo Live decides, they wait (holdNow), so passing them on never competes with an order.
 * A page on a slow line gets the newest book, not a growing queue.
 *
 * Only on 127.0.0.1, behind the app's /api/feed/stream (the owner's Google session); the Dhan token never leaves the server.
 */
export const FEED_PORT = 3011;
export const FEED_KEY_HEADER = 'x-feed-key';
/** the job and the app share AUTH_SECRET: nothing new to set up */
export const feedKey = (secret = process.env.AUTH_SECRET ?? '') => createHmac('sha256', secret).update('tradereye-feed-v1').digest('hex');

const BATCH_MS = 50, BEAT_MS = 10_000, IDLE_CLOSE_MS = 30_000;
const MAX_VIEWERS = 16, MAX_ITEMS = 100, MAX_QUEUE = 4 * 1024 * 1024;

/** IST second of the day; Algo Live's closes are 09:25 to 10:55 on the :x5 minutes */
export function holdNow(now = Date.now()): boolean {
  const s = Math.floor(now / 1000 + 19800) % 86400, first = (9 * 60 + 25) * 60, last = (10 * 60 + 55) * 60;
  if (s < first - 1 || s > last + 3) return false;
  const m = (s - first + 600) % 600;
  return m >= 599 || m < 3;
}
export function marketHours(now = Date.now()): boolean {
  const d = new Date(now + 19_800_000), wd = d.getUTCDay(), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return wd > 0 && wd < 6 && m >= 9 * 60 && m < 15 * 60 + 35;
}

interface Viewer { kind: FeedKind; want: Set<string>; res: ServerResponse; latest: Map<string, Uint8Array>; all: Uint8Array[]; bytes: number; blocked: boolean }
interface WS { readyState: number; binaryType: string; send(d: string): void; close(): void; onopen: (() => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: ((e: unknown) => void) | null }
interface Up { ws: WS | null; open: boolean; subs: Set<string>; tries: number; retryAt: number; idleSince: number }

export interface HubDeps {
  /** what the recorder has connections for right now ('1:<id>') */
  recorded: () => Set<string>;
  say: (msg: string) => void;
  now?: () => number;
  hours?: () => boolean;
  hold?: () => boolean;
  socket?: (url: string) => WS;
}

export class FeedHub {
  private viewers = new Set<Viewer>();
  /** what the recorder covers, as of the last sync */
  private rec = new Set<string>();
  private ups = new Map<FeedKind, Up>();
  /** the last packet of each chart price, so a chart shows it before the next trade */
  private lastChart = new Map<string, Uint8Array>();
  private token = ''; private clientId = '';
  private timers: ReturnType<typeof setInterval>[] = [];
  private server: Server | null = null;
  constructor(private d: HubDeps) {}
  private now() { return (this.d.now ?? Date.now)(); }

  setToken(token: string, clientId: string) {
    if (token === this.token) return;
    this.token = token; this.clientId = clientId;
    for (const k of this.ups.keys()) this.drop(k);
    this.sync();
  }

  /** packets from the recorder's own connections. No page open: nothing is done. */
  tap(kind: 'depth' | 'feed', buf: ArrayBuffer) { this.pass(kind, buf); }

  private pass(kind: FeedKind, buf: ArrayBuffer, skip?: Set<string>) {
    let any = false;
    for (const v of this.viewers) if (v.kind === kind) { any = true; break; }
    if (!any) return;
    for (const p of split(kind, buf)) {
      if (skip?.has(p.item)) continue;
      if (kind === 'chart') this.lastChart.set(p.slot, p.bytes);
      for (const v of this.viewers) {
        if (v.kind !== kind || !v.want.has(p.item)) continue;
        // every trade packet counts (the bubbles); of a book or a chart price only the newest matters
        if (kind === 'feed') { v.all.push(p.bytes); v.bytes += p.bytes.length; }
        else v.latest.set(p.slot, p.bytes);
      }
    }
  }

  private flush() {
    if ((this.d.hold ?? holdNow)()) return;
    for (const v of this.viewers) {
      if (v.bytes > MAX_QUEUE) { this.leave(v); continue; } // too far behind to catch up: it reconnects
      if (v.blocked) continue;
      const parts = v.kind === 'feed' ? v.all : [...v.latest.values()];
      if (!parts.length) continue;
      v.all = []; v.latest.clear(); v.bytes = 0;
      this.write(v, `data: ${Buffer.concat(parts).toString('base64')}\n\n`);
    }
  }
  private write(v: Viewer, s: string) {
    if (!v.res.write(s)) { v.blocked = true; v.res.once('drain', () => { v.blocked = false; }); }
  }
  private leave(v: Viewer) { if (this.viewers.delete(v)) { v.res.destroy(); this.sync(); } }

  /** a page's stream; ends when the page goes */
  join(kind: FeedKind, items: string[], res: ServerResponse): boolean {
    if (this.viewers.size >= MAX_VIEWERS) return false;
    const v: Viewer = { kind, want: new Set(items), res, latest: new Map(), all: [], bytes: 0, blocked: false };
    this.viewers.add(v);
    res.on('close', () => { if (this.viewers.delete(v)) this.sync(); });
    if (kind === 'chart') for (const [slot, b] of this.lastChart) if (v.want.has(slot.slice(0, slot.lastIndexOf(':')))) v.latest.set(slot, b);
    this.write(v, ': hello\n\n');
    this.sync();
    return true;
  }

  /** opens, extends or closes the shared connections to match what the open pages need */
  sync() {
    const now = this.now(), rec = this.rec = this.d.recorded();
    for (const kind of KINDS) {
      const need = new Set<string>();
      for (const v of this.viewers) if (v.kind === kind) for (const i of v.want) if (kind === 'chart' || !rec.has(i)) need.add(i);
      let u = this.ups.get(kind);
      if (!need.size || !this.token || !(this.d.hours ?? marketHours)()) {
        if (!u) continue;
        if (!need.size && this.token) { u.idleSince ||= now; if (now - u.idleSince < IDLE_CLOSE_MS) continue; } // a page reloading
        this.drop(kind); this.ups.delete(kind);
        if (kind === 'chart') this.lastChart.clear();
        continue;
      }
      if (!u) this.ups.set(kind, u = { ws: null, open: false, subs: new Set(), tries: 0, retryAt: 0, idleSince: 0 });
      u.idleSince = 0;
      if (!u.ws) { if (now >= u.retryAt) this.connect(kind, u); }
      else if (u.open) this.subscribe(kind, u, [...need].filter((i) => !u.subs.has(i)));
    }
  }

  private connect(kind: FeedKind, u: Up) {
    const qs = `token=${encodeURIComponent(this.token)}&clientId=${encodeURIComponent(this.clientId)}&authType=2`;
    const url = kind === 'depth' ? `${DEPTH_URL}?${qs}` : `${FEED_URL}?version=2&${qs}`;
    const ws = this.d.socket ? this.d.socket(url) : new WebSocket(url) as unknown as WS;
    ws.binaryType = 'arraybuffer';
    u.ws = ws; u.open = false; u.subs.clear();
    ws.onopen = () => { if (u.ws !== ws) return; u.open = true; this.sync(); };
    ws.onmessage = (e) => {
      if (u.ws !== ws || !(e.data instanceof ArrayBuffer)) return;
      const dc = disconnectCode(e.data, kind === 'depth' ? 'depth' : 'feed');
      if (dc !== undefined) { this.d.say(`Pages' ${kind} feed: ${disconnectReason(dc)}`); return; }
      u.tries = 0;
      // a stock the recorder took over meanwhile comes from there: never twice
      this.pass(kind, e.data, kind === 'chart' ? undefined : this.rec);
    };
    ws.onerror = () => { /* onclose follows */ };
    ws.onclose = () => {
      if (u.ws !== ws) return; // dropped on purpose, or replaced
      u.ws = null; u.open = false;
      u.retryAt = this.now() + Math.min(60_000, 2000 * 2 ** u.tries++); // slow to come back: Algo Live's own feed comes first
    };
  }
  private subscribe(kind: FeedKind, u: Up, items: string[]) {
    // Dhan's request codes: 23 depth, 17 quote, 21 full (stocks on Charts: best bid / ask), 15 ticker (an index)
    const groups = new Map<number, string[]>();
    for (const i of items) { const c = kind === 'depth' ? 23 : kind === 'feed' ? 17 : i.startsWith('0:') ? 15 : 21; groups.set(c, [...(groups.get(c) ?? []), i]); u.subs.add(i); }
    for (const [code, all] of groups) for (let k = 0; k < all.length; k += 50) {
      const part = all.slice(k, k + 50).map((i) => { const [seg, id] = i.split(':'); return { ExchangeSegment: SEG_NAME[seg], SecurityId: id }; });
      u.ws?.send(JSON.stringify({ RequestCode: code, InstrumentCount: part.length, InstrumentList: part }));
    }
  }
  private drop(kind: FeedKind) {
    const u = this.ups.get(kind), ws = u?.ws;
    if (!u) return;
    u.ws = null; u.open = false; u.subs.clear(); u.retryAt = 0;
    if (ws) { try { ws.send(JSON.stringify({ RequestCode: 12 })); } catch { /* not open */ } try { ws.close(); } catch { /* gone */ } }
  }

  info() { return { viewers: this.viewers.size, upstream: [...this.ups.values()].filter((u) => u.ws).length }; }

  start(port = FEED_PORT, key = feedKey()): Promise<number> {
    const want = Buffer.from(key);
    this.server = createServer((req, res) => {
      const got = Buffer.from(String(req.headers[FEED_KEY_HEADER] ?? ''));
      const no = (code: number, message: string) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify({ message })); };
      if (got.length !== want.length || !timingSafeEqual(got, want)) return no(401, 'no');
      const u = new URL(req.url ?? '/', 'http://x');
      const kind = u.searchParams.get('kind') as FeedKind, items = [...new Set((u.searchParams.get('items') ?? '').split(',').filter(Boolean))];
      if (u.pathname !== '/stream' || !KINDS.includes(kind) || !items.length || items.length > MAX_ITEMS || !items.every(validItem)) return no(400, 'bad request');
      if (!this.token) return no(503, 'the server has no Dhan token yet');
      if (this.viewers.size >= MAX_VIEWERS) return no(503, 'too many open pages');
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      this.join(kind, items, res);
    });
    this.timers.push(setInterval(() => this.flush(), BATCH_MS), setInterval(() => this.sync(), 2000),
      setInterval(() => { for (const v of this.viewers) if (!v.blocked) this.write(v, ': beat\n\n'); }, BEAT_MS));
    return new Promise((ok, fail) => {
      this.server!.once('error', fail);
      this.server!.listen(port, '127.0.0.1', () => ok((this.server!.address() as { port: number }).port));
    });
  }
  stop() {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    for (const k of [...this.ups.keys()]) { this.drop(k); this.ups.delete(k); }
    for (const v of [...this.viewers]) { this.viewers.delete(v); v.res.destroy(); }
    this.server?.close(); this.server = null;
  }
}
