import { BookModel } from './model';
import { DEPTH_URL, FEED_URL, disconnectCode, disconnectReason, parseDepth, parseFeed } from './feed';
import {
  applyEvent, chunkKey, dayFolder, decodeLines, depthEvent, encodeLines, gunzip, gzip, istDate, keyframe, quoteEvent, replayChunk,
  slotOf, slotStart, slotsUpTo, type Event,
} from './record';
import type { WatchItem } from './sheet';
import { ReversalWatch, type ReversalAlert } from './reversal';
import { FeedProbe, diagKey, type Snapshot } from './probe';
import { buildFeedReport, type FeedReport } from './feedreport';
import { detectExtreme } from './extreme';
import type { DayContext } from './context';
import { OutcomeLog, alertLogKey } from './outcomes';

/**
 * Records the order book of every stock on the list while the Order Book tab is open (browser only: the Dhan feed
 * needs an open page). One depth connection and one quote connection carry up to 50 stocks.
 *
 * Storage: each stock's events go into the current 10-minute chunk; the chunk is saved to S3 every 2 minutes (so a
 * closed tab loses at most ~2 minutes) and once more when the 10 minutes end. Failed saves are retried. On start it
 * first loads today's chunks from S3, so the morning is back after a refresh, and keeps appending to the current one.
 * Only one tab records at a time (a lock in localStorage); other tabs just view.
 *
 * (23 Dec 2026) Also runs on the server (scripts/worker.ts), which records every market day by itself. Then the Order
 * Book page runs this with saves: false ("view only"): its own Dhan feed for the live screen, but nothing written to
 * S3, so the two never overwrite each other's chunks. If the server stops recording mid-day, the page can take over
 * (takeOver()). Browser-only calls (localStorage, window) are skipped where they do not exist.
 */

export type RecStatus = 'idle' | 'loading' | 'recording' | 'stopping' | 'other-tab' | 'stopped';
/** What a long step is doing right now (shown as a progress bar): done / total, total 0 = size not known yet. */
export interface RecProgress { label: string; done: number; total: number }
export interface RecInfo { status: RecStatus; stocks: number; lastSave?: number; pending: number; error?: string; bytesToday: number; progress?: RecProgress }

interface Buf { symbol: string; securityId: string; date: string; slot: string; key: ReturnType<typeof keyframe>; events: Event[]; dirty: boolean; lastDepth: Record<string, string>; lastSeen: Record<string, number> }

const SAVE_EVERY_MS = 120_000;
const LOCK = 'tradereye-orderbook-recorder';
const tabId = Math.random().toString(36).slice(2);

export class Recorder {
  models = new Map<string, BookModel>(); // by securityId
  list: WatchItem[] = [];
  info: RecInfo = { status: 'idle', stocks: 0, pending: 0, bytesToday: 0 };
  onChange?: () => void;
  /** a reversal setup on a recorded stock (live events only, never the morning replayed from S3) */
  onAlert?: (a: ReversalAlert) => void;
  private watch = new ReversalWatch((a) => this.alert(a));
  /** per stock: the day's context from 1-minute candles (refreshed every 5 min), and the live day high / low */
  ctx = new Map<string, DayContext>();
  private hl = new Map<string, { high: number; low: number }>();
  private lastExtremeCheck = new Map<string, number>();
  private firedExtreme = new Map<string, { at: number; push: number }>();
  private ctxBusy = false;
  outcomes = new OutcomeLog();
  /** what Dhan actually sends; a stock with trades but no book gets a saved diagnostic snapshot */
  probe = new FeedProbe();
  /** frozen books (Dhan resending one stock's same snapshot): per stock, since when, and how often we reconnected */
  stale = new Map<string, { since: number; tries: number; gaveUp: boolean }>();
  private lastDepthReconnect = 0;
  /** when each feed last sent anything, and when the watchdog last restarted it */
  private lastMsg = { depth: 0, feed: 0 };
  private lastKick = { depth: 0, feed: 0 };
  private lastFeedSilentSnap = 0;
  private bufs = new Map<string, Buf>();
  private queue = new Map<string, Uint8Array>(); // failed saves, by key
  private sockets: WebSocket[] = [];
  private timers: ReturnType<typeof setInterval>[] = [];
  private running = false;
  private token = ''; private clientId = '';
  /** which set of connections is the current one: anything of an older set never comes back */
  private gen = 0;

  /** false: view only (the server records): nothing is written to S3 */
  saves: boolean;
  /** every packet from Dhan as it came, before it is read here (the server passes them on to the open pages) */
  onRaw?: (kind: 'depth' | 'feed', buf: ArrayBuffer) => void;
  /** pages: the feed borrowed from the server (lib/feed/relaySocket.ts); the server job: straight from Dhan */
  private socket?: (kind: 'depth' | 'feed') => WebSocket;
  constructor(private api: (path: string, init?: RequestInit) => Promise<Response>, opts: { saves?: boolean; socket?: (kind: 'depth' | 'feed') => WebSocket } = {}) {
    this.saves = opts.saves !== false;
    this.socket = opts.socket;
    this.probe.onSnapshot = (snap) => { this.set({}); void this.saveSnapshot(snap); };
    this.outcomes.onFinish = () => { void this.saveOutcomes(); };
  }

  /** Every alert: shown, and followed for 30 minutes to log what happened next. */
  private alert(a: ReversalAlert) {
    const c = this.ctx.get(a.securityId);
    this.outcomes.start({ id: a.id, kind: a.kind ?? 'WALL', symbol: a.symbol, securityId: a.securityId, side: a.side, at: a.at, entry: a.plan?.entry ?? a.ltp, stop: a.plan?.stop, target: a.plan?.target, atr: c?.atr10m });
    this.onAlert?.(a);
  }

  private async saveOutcomes() {
    if (!this.saves) return;
    const date = istDate(Date.now());
    try {
      const bytes = await gzip(JSON.stringify({ v: 1, date, alerts: this.outcomes.rows().filter((x) => istDate(x.at) === date) }));
      await this.api(`/api/book/chunk?key=${encodeURIComponent(alertLogKey(date))}`, { method: 'POST', body: bytes as BodyInit, headers: { 'Content-Type': 'application/gzip' } });
    } catch { /* next finished alert saves again */ }
  }

  /** One stock's context at a time, the stalest first, each at most every 5 minutes (3 Dhan requests per refresh). */
  private async refreshContext() {
    if (this.ctxBusy || !this.running) return;
    const now = Date.now();
    const due = this.list.filter((w) => now - (this.ctx.get(w.securityId)?.at ?? 0) >= 5 * 60_000)
      .sort((a, b) => (this.ctx.get(a.securityId)?.at ?? 0) - (this.ctx.get(b.securityId)?.at ?? 0))[0];
    if (!due) return;
    this.ctxBusy = true;
    try {
      const r = await this.api('/api/book/context', { method: 'POST', body: JSON.stringify({ symbol: due.symbol, securityId: due.securityId }), headers: { 'Content-Type': 'application/json' } });
      if (r.ok) this.ctx.set(due.securityId, await r.json());
      else this.ctx.set(due.securityId, { ...(this.ctx.get(due.securityId) ?? { symbol: due.symbol, securityId: due.securityId, date: '', live: false, riskInr: 300 }), at: now - 4 * 60_000 }); // retry in ~1 min
    } catch { /* retried on the next round */ } finally { this.ctxBusy = false; }
  }

  /** Day-extreme reversal: checked every 3 s per stock; once per side per push sequence, and 20 min apart. */
  private checkExtreme(w: WatchItem, m: BookModel, t: number) {
    const c = this.ctx.get(w.securityId);
    if (!c?.atr10m || t - (this.lastExtremeCheck.get(w.securityId) ?? 0) < 3_000) return;
    this.lastExtremeCheck.set(w.securityId, t);
    const r = detectExtreme(m, c, this.hl.get(w.securityId) ?? {}, t);
    if (!r) return;
    const key = `${w.securityId}:EXTREME:${r.side}`;
    const last = r.pushes[r.pushes.length - 1].t;
    const prev = this.firedExtreme.get(key);
    if (prev && (prev.push === last || t - prev.at < 20 * 60_000)) return;
    this.firedExtreme.set(key, { at: t, push: last });
    this.alert({
      id: `${key}:${t}`, securityId: w.securityId, symbol: w.symbol, kind: 'EXTREME', side: r.side,
      wallPrice: r.wall.price, wallSide: r.wall.side, wallQty: r.wall.qty, times: r.wall.times, traded: r.wall.traded, refills: r.wall.refills,
      ltp: r.ltp, at: t, why: r.why, plan: r.plan, zone: r.zone,
    });
  }

  /** The whole session's feed log right now (the Feed log button): downloadable, and saved to S3 as well. */
  feedLog() {
    const snap = this.probe.snapshotAll('saved by hand (Feed log button)', this.list, this.lastMsg);
    void this.saveSnapshot(snap);
    return snap;
  }

  /** One stock's last 5 minutes of raw packets + computed facts (the chart's Copy / Check feed). Saved to S3 too. */
  feedReport(securityId: string, symbol: string, windowMs = 5 * 60_000): FeedReport {
    const m = this.models.get(securityId);
    const r = buildFeedReport(this.probe, symbol, securityId, Date.now(), windowMs, (m?.tick ?? 5) / 100);
    void (async () => {
      try {
        const bytes = await gzip(JSON.stringify(r));
        await this.api(`/api/book/chunk?key=${encodeURIComponent(diagKey(`${symbol}-FEED`, r.builtAt))}`, { method: 'POST', body: bytes as BodyInit, headers: { 'Content-Type': 'application/gzip' } });
      } catch { /* the copy in hand still has it */ }
    })();
    return r;
  }

  /** The probe's snapshot goes to S3 (a few KB, gzip'd JSON), so it can be studied after the session. */
  private async saveSnapshot(snap: Snapshot) {
    if (!this.saves) return;
    try {
      const bytes = await gzip(JSON.stringify(snap));
      await this.api(`/api/book/chunk?key=${encodeURIComponent(diagKey(snap.symbol, snap.takenAt))}`, { method: 'POST', body: bytes as BodyInit, headers: { 'Content-Type': 'application/gzip' } });
    } catch { /* the download on the chart still has it */ }
  }

  /** Model for a stock (created on demand, so a chart can show it before recording starts). */
  model(securityId: string) { let m = this.models.get(securityId); if (!m) { m = new BookModel(); this.models.set(securityId, m); } return m; }

  private set(p: Partial<RecInfo>) { this.info = { ...this.info, ...p, stocks: this.list.length, pending: this.queue.size }; this.onChange?.(); }

  /* ---- the single-tab lock ---- */
  private lockHeld(): boolean {
    if (!this.saves || typeof localStorage === 'undefined') return false;
    try {
      const v = JSON.parse(localStorage.getItem(LOCK) ?? 'null') as { id: string; at: number } | null;
      return !!v && v.id !== tabId && Date.now() - v.at < 15_000;
    } catch { return false; }
  }
  private beat() { if (!this.saves) return; try { localStorage.setItem(LOCK, JSON.stringify({ id: tabId, at: Date.now() })); } catch { /* private mode */ } }
  private release() { try { const v = JSON.parse(localStorage.getItem(LOCK) ?? 'null'); if (v?.id === tabId) localStorage.removeItem(LOCK); } catch { /* ignore */ } }

  async start(list: WatchItem[], token: string, clientId: string) {
    if (this.running) return;
    if (this.lockHeld()) { this.set({ status: 'other-tab' }); return; }
    this.running = true; this.token = token; this.clientId = clientId; this.list = list.slice(0, 50);
    this.beat();
    this.timers.push(setInterval(() => this.beat(), 5_000));
    // progress: each stock counts equally; within a stock, by the share of its saved chunks loaded
    const share = new Map<string, number>();
    const report = () => this.set({ progress: { label: "Loading today's saved data", done: [...share.values()].reduce((a, b) => a + b, 0), total: this.list.length } });
    this.set({ status: 'loading', error: undefined, progress: { label: "Loading today's saved data", done: 0, total: this.list.length } });
    await Promise.all(this.list.map((w) => this.restore(w, (d, t) => { share.set(w.securityId, t ? d / t : 1); report(); }).catch(() => {}).finally(() => { share.set(w.securityId, 1); report(); })));
    if (!this.running) return;
    this.set({ progress: { label: 'Connecting to Dhan', done: 0, total: 0 } });
    this.connect();
    this.timers.push(setInterval(() => { void this.saveAll(false); }, SAVE_EVERY_MS));
    this.timers.push(setInterval(() => this.watchdog(), 10_000));
    this.timers.push(setInterval(() => { void this.refreshContext(); }, 8_000));
    void this.refreshContext();
    if (typeof window !== 'undefined') window.addEventListener('pagehide', this.onHide);
    this.set({ status: 'recording', progress: undefined });
  }

  async stop() {
    if (!this.running) return;
    this.running = false;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    for (const ws of this.sockets) { try { ws.send(JSON.stringify({ RequestCode: 12 })); } catch { /* closing */ } ws.close(); }
    this.sockets = [];
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onHide);
    this.set({ status: 'stopping', progress: { label: 'Saving to S3', done: 0, total: this.queue.size + this.bufs.size } });
    await this.saveAll(true, (d, t) => this.set({ progress: { label: 'Saving to S3', done: d, total: t } }));
    this.set({ progress: { label: 'Updating the index', done: 0, total: 0 } });
    await this.saveIndex();
    this.release();
    this.set({ status: 'stopped', progress: undefined });
  }

  /** (23 Dec 2026) view only -> recording to S3 (the server stopped mid-day): everything since the start is saved now */
  async takeOver() {
    if (this.saves) return;
    this.saves = true;
    for (const b of this.bufs.values()) b.dirty = true;
    this.beat();
    if (this.running) await this.saveAll(false);
  }

  /** Add stocks while recording (they start immediately). */
  async add(items: WatchItem[]) {
    const fresh = items.filter((w) => !this.list.some((x) => x.securityId === w.securityId));
    if (!fresh.length) return;
    this.list = [...this.list, ...fresh].slice(0, 50);
    this.set({});
    if (!this.running) return;
    await Promise.all(fresh.map((w) => this.restore(w).catch(() => {})));
    this.subscribe(fresh);
  }

  /** stops recording these stocks: one reconnect for all of them, however many */
  async remove(ids: string | string[]) {
    const gone = new Set(([] as string[]).concat(ids));
    if (!this.list.some((w) => gone.has(w.securityId))) return;
    if (this.running) await Promise.all([...gone].map((id) => { const buf = this.bufs.get(id); return buf ? limited(() => this.save(buf, true)) : undefined; }));
    this.list = this.list.filter((w) => !gone.has(w.securityId));
    for (const id of gone) this.bufs.delete(id);
    this.set({});
    // the feeds have no per-stock unsubscribe we rely on; reconnecting with the new list is simplest
    this.reopen();
  }

  /** the app's Dhan token changed (a new login): the feeds go on with the new one */
  setToken(token: string, clientId: string) {
    if (!token || token === this.token) return;
    this.token = token; this.clientId = clientId;
    this.reopen();
  }

  /**
   * (28 Dec 2026) Closes the connections and opens one new pair. The old ones' own "closed: reconnect" must not run: it
   * used to, so every stock removed left 2 more connections open for good (the 09:25 list change: dozens). Dhan allows 5
   * per account and drops the oldest, which was Algo Live's price feed.
   */
  private reopen() {
    if (this.running && this.sockets.length) this.connect();
  }

  /* ---- S3 restore: today's chunks, so a refresh or another device picks up the morning ---- */
  private async restore(w: WatchItem, onProgress?: Progress) {
    const now = Date.now(), date = istDate(now);
    const m = this.model(w.securityId);
    if (m.lastEventAt) return; // already in memory
    const slots = await savedSlots(this.api, w.symbol, date, now);
    const err = await loadChunks(this.api, w.symbol, date, slots, (slot, c) => {
      replayChunk(m, c, w.securityId);
      // the current slot keeps growing: continue appending to what is already saved
      if (slot === slotOf(now) && c.key) this.bufs.set(w.securityId, { symbol: w.symbol, securityId: w.securityId, date, slot, key: c.key, events: c.events, dirty: false, lastDepth: {}, lastSeen: {} });
    }, onProgress);
    if (err) this.set({ error: err });
    if (m.lastEventAt && now - m.lastEventAt > 60_000) m.markGap(m.lastEventAt, now);
  }

  /* ---- Dhan feeds ---- */
  private connect() {
    const gen = ++this.gen, old = this.sockets;
    this.sockets = [];
    for (const ws of old) { try { ws.close(); } catch { /* closing */ } }
    const qs = `token=${encodeURIComponent(this.token)}&clientId=${encodeURIComponent(this.clientId)}&authType=2`;
    const open = (url: string, code: 17 | 23, onMsg: (b: ArrayBuffer) => void, attempt = 0) => {
      if (!this.running || gen !== this.gen) return;
      const kind = code === 23 ? 'depth' : 'feed';
      const ws = this.socket ? this.socket(kind) : new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => { attempt = 0; this.lastMsg[kind] = Date.now(); this.probe.event(kind, 'open'); this.sendSubs(ws, code, this.list); };
      ws.onmessage = (e) => {
        if (!(e.data instanceof ArrayBuffer) || gen !== this.gen) return;
        this.lastMsg[kind] = Date.now();
        this.onRaw?.(kind, e.data);
        if (kind === 'depth') this.probe.depthMessage(e.data, new Set(this.list.map((w) => w.securityId)));
        else this.probe.feedMessage(e.data);
        const dc = disconnectCode(e.data, kind);
        if (dc !== undefined) { this.probe.event(kind, `dhan disconnect ${dc}`); this.set({ error: `${kind === 'depth' ? 'Order book' : 'Trade / price'} feed: ${disconnectReason(dc)}. Reconnecting.` }); return; }
        onMsg(e.data);
      };
      ws.onclose = (ev) => {
        this.probe.event(kind, `close ${ev.code}${ev.reason ? ` ${ev.reason}` : ''}`);
        this.sockets = this.sockets.filter((s) => s !== ws);
        if (this.running && gen === this.gen) setTimeout(() => open(url, code, onMsg, attempt + 1), Math.min(30_000, 1000 * 2 ** attempt));
      };
      ws.onerror = (e) => this.set({ error: `Live feed dropped (reconnecting)${this.socket && e instanceof Error ? `: ${e.message}` : ''}.` });
      this.sockets.push(ws);
    };
    this.lastMsg = { depth: Date.now(), feed: Date.now() };
    open(`${DEPTH_URL}?${qs}`, 23, (b) => { const t = Date.now(); for (const d of parseDepth(b)) this.onEvent(d.securityId, depthEvent(d, t)); });
    open(`${FEED_URL}?version=2&${qs}`, 17, (b) => {
      const t = Date.now();
      for (const q of parseFeed(b)) {
        // the exchange's own day high / low ride on every quote: the zone moves with them between context refreshes
        if (q.dayHigh > 0 && q.dayLow > 0) this.hl.set(q.securityId, { high: q.dayHigh, low: q.dayLow });
        this.onEvent(q.securityId, quoteEvent(q, t));
      }
    });
  }

  /**
   * Watchdog (every 10 s): a feed that has sent nothing for 30 s while the other one keeps flowing is stuck (open
   * but silent, or dropped without coming back). Restart just that one, at most once a minute. Both silent =
   * market closed or the network is down: nothing to fix here.
   */
  private watchdog() {
    const now = Date.now();
    // the reverse of the no-book case: book flowing, not one trade packet for 60 s. Save the evidence (S3, once
    // every 10 min) before any restart, so the file shows what the connection did.
    if (now - this.lastMsg.feed >= 60_000 && now - this.lastMsg.depth < 10_000 && now - this.lastFeedSilentSnap >= 600_000) {
      this.lastFeedSilentSnap = now;
      void this.saveSnapshot(this.probe.snapshotAll(`trade feed silent ${Math.round((now - this.lastMsg.feed) / 1000)} s while the depth feed kept flowing`, this.list, this.lastMsg, now));
    }
    for (const [kind, other] of [['feed', 'depth'], ['depth', 'feed']] as const) {
      // the trade feed never goes quiet for 30 s in market hours; the depth stream can (sparse, and ~30 s silent
      // after every connect, 19 Oct), so it gets 2 minutes and at most one restart every 5, or the restart itself
      // starts the silence that triggers the next one (a minute on, a minute off)
      const quiet = kind === 'feed' ? 30_000 : 120_000, gap = kind === 'feed' ? 60_000 : 300_000;
      if (now - this.lastMsg[kind] < quiet || now - this.lastMsg[other] > 10_000 || now - this.lastKick[kind] < gap) continue;
      this.lastKick[kind] = now;
      const silent = Math.round((now - this.lastMsg[kind]) / 1000);
      this.probe.event(kind, `watchdog: silent ${silent} s while the other feed flowed -> reconnect`, now);
      this.set({ error: `${kind === 'feed' ? 'Trade / price feed (bubbles, last price)' : 'Order book feed'} silent for ${silent} s while the other kept updating: reconnecting it.` });
      const isDepth = kind === 'depth';
      const ws = this.sockets.find((s) => s.url.includes('twentydepth') === isDepth);
      // its onclose opens a fresh one; no socket at all means a reconnect is already scheduled (never open a second)
      if (ws) { try { ws.close(); } catch { /* closing */ } }
    }
  }

  private sendSubs(ws: WebSocket, code: 17 | 23, items: WatchItem[]) {
    for (let i = 0; i < items.length; i += 50) {
      const part = items.slice(i, i + 50);
      const msg = JSON.stringify({ RequestCode: code, InstrumentCount: part.length, InstrumentList: part.map((w) => ({ ExchangeSegment: 'NSE_EQ', SecurityId: w.securityId })) });
      this.probe.event(code === 23 ? 'depth' : 'feed', `subscribe ${msg}`);
      ws.send(msg);
    }
  }
  private subscribe(items: WatchItem[]) {
    for (const ws of this.sockets) if (ws.readyState === WebSocket.OPEN) this.sendSubs(ws, ws.url.includes('twentydepth') ? 23 : 17, items);
  }

  private onEvent(securityId: string, e: Event) {
    const w = this.list.find((x) => x.securityId === securityId);
    if (!w) return;
    const m = this.model(securityId);
    const t = e[1];
    let buf = this.bufs.get(securityId);
    const slot = slotOf(t), date = istDate(t);
    if (!buf || buf.slot !== slot || buf.date !== date) {
      const rolled = !!buf;
      if (buf) void this.save(buf, true); // the 10 minutes are over: final save of that chunk
      buf = { symbol: w.symbol, securityId, date, slot, key: keyframe(m, t), events: [], dirty: true, lastDepth: {}, lastSeen: {} };
      this.bufs.set(securityId, buf);
      if (rolled) void this.saveIndex();
    }
    if (e[0] === 'D') {
      const sig = JSON.stringify(e[3]);
      if (buf.lastDepth[e[2]] === sig) {
        // unchanged side: store a tiny "still there" marker at most every 5 s (keeps levels "seen" on replay)
        if (t - (buf.lastSeen[e[2]] ?? 0) < 5_000) { applyEvent(m, ['S', t, e[2]], securityId); this.watch.check(securityId, w.symbol, m, t); return; }
        buf.lastSeen[e[2]] = t;
        const s: Event = ['S', t, e[2]];
        applyEvent(m, s, securityId);
        buf.events.push(s); buf.dirty = true;
        this.watch.check(securityId, w.symbol, m, t);
        return;
      }
      buf.lastDepth[e[2]] = sig; buf.lastSeen[e[2]] = t;
    }
    applyEvent(m, e, securityId);
    buf.events.push(e);
    buf.dirty = true;
    this.watch.check(securityId, w.symbol, m, t);
    this.checkStale(securityId, m, t);
    if (e[0] === 'Q') { this.probe.quote(securityId, t); this.probe.check(securityId, w.symbol, this.list, t); this.outcomes.price(securityId, e[2], t); }
    this.checkExtreme(w, m, t);
  }

  /**
   * A frozen book is fixed by a fresh depth connection (Dhan then sends the real book again). Reconnecting drops
   * every stock's depth for a second or two, so at most once every 2 minutes, and 3 tries per frozen stock before
   * giving up (the chart then says the book is not updating). A book that moves again clears the flag.
   */
  private checkStale(securityId: string, m: BookModel, t: number) {
    const kind = m.staleKind(t);
    const since = kind ? m.bookChangedAt : undefined;
    const s = this.stale.get(securityId);
    if (since === undefined) { if (s) { this.stale.delete(securityId); this.set({}); } return; }
    if (s && s.since !== since) { s.since = since; s.tries = 0; s.gaveUp = false; }
    const cur = s ?? { since, tries: 0, gaveUp: false };
    if (!s) { this.stale.set(securityId, cur); this.set({}); }
    // reconnect only on proof (price trading outside the book), at most every 5 minutes for all stocks
    if (kind !== 'OUTSIDE' || cur.gaveUp || t - this.lastDepthReconnect < 300_000) return;
    if (cur.tries >= 3) { cur.gaveUp = true; this.set({}); return; }
    cur.tries++;
    this.lastDepthReconnect = t;
    this.probe.event('depth', `frozen book on ${securityId} (price outside it) -> reconnect`, t);
    this.reconnectDepth();
  }

  /** Close the depth socket; its onclose handler opens a fresh one and subscribes the whole list again. */
  private reconnectDepth() {
    for (const ws of this.sockets) if (ws.url.includes('twentydepth')) { try { ws.close(); } catch { /* already closing */ } }
  }

  /** Stocks not on screen keep only their last 15 minutes in memory (the rest is in S3). */
  trimHidden(viewed: Set<string>) {
    const cut = Date.now() - 15 * 60_000;
    for (const [id, m] of this.models) if (!viewed.has(id)) m.trim(cut);
  }

  /** A stock's full day for a chart: rebuilt from S3 (earlier chunks) plus the chunk being recorded now. */
  async fullModel(w: WatchItem, onProgress?: Progress): Promise<BookModel> {
    const live = this.models.get(w.securityId);
    if (live && !live.trimmedBefore) return live;
    const date = istDate(Date.now());
    const m = new BookModel();
    const cur = this.bufs.get(w.securityId);
    const slots = (await savedSlots(this.api, w.symbol, date, Date.now())).filter((s) => !cur || s < cur.slot);
    await loadChunks(this.api, w.symbol, date, slots, (_, c) => replayChunk(m, c, w.securityId), onProgress);
    if (cur) replayChunk(m, { key: cur.key, events: cur.events }, w.securityId);
    this.models.set(w.securityId, m);
    return m;
  }

  /* ---- saving ---- */
  private async save(buf: Buf, final: boolean) {
    if (!buf.dirty && !final) return;
    const key = chunkKey(buf.symbol, buf.date, buf.slot);
    const bytes = await gzip(encodeLines({ v: 1, symbol: buf.symbol, securityId: buf.securityId, date: buf.date, slot: buf.slot }, buf.key, buf.events));
    buf.dirty = false;
    await this.upload(key, bytes);
  }

  private async upload(key: string, bytes: Uint8Array) {
    if (!this.saves) return;
    try {
      const r = await this.api(`/api/book/chunk?key=${encodeURIComponent(key)}`, { method: 'POST', body: bytes as BodyInit, headers: { 'Content-Type': 'application/gzip' } });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message ?? j.error ?? `HTTP ${r.status}`); }
      this.queue.delete(key);
      this.set({ lastSave: Date.now(), error: undefined, bytesToday: this.info.bytesToday + bytes.length });
    } catch (e) {
      this.queue.set(key, bytes); // newest version of that chunk wins; retried on the next save round
      this.set({ error: `Save to S3 failed: ${(e as Error).message} (will retry)` });
    }
  }

  async saveAll(final: boolean, onProgress?: Progress) {
    const jobs = [...[...this.queue].map(([key, bytes]) => () => this.upload(key, bytes)), ...[...this.bufs.values()].map((buf) => () => this.save(buf, final))];
    let done = 0;
    onProgress?.(0, jobs.length);
    await Promise.all(jobs.map((j) => limited(j).finally(() => onProgress?.(++done, jobs.length))));
  }

  /** One row per stock per day in the sheet index (batched, every 10 minutes and on stop). */
  private async saveIndex() {
    if (!this.saves) return;
    const rows = this.list.map((w) => {
      const m = this.models.get(w.securityId);
      const date = istDate(Date.now());
      const firstSeg = m?.segments.find((s) => istDate(s.t0) === date);
      if (!m || !m.lastEventAt || !firstSeg) return undefined;
      const hhmm = (t: number) => new Date(t + 19800_000).toISOString().slice(11, 16);
      const slots = slotsUpTo(date, m.lastEventAt).filter((s) => slotStart(date, s) >= firstSeg.t0 - 600_000);
      const walls = m.walls(m.lastEventAt).map((x) => `${x.side === 'ASK' ? 'S' : 'B'} ${x.price} ${x.qty} ${x.status}`).join('; ');
      return { date, symbol: w.symbol, securityId: w.securityId, folder: dayFolder(w.symbol, date), from: hhmm(firstSeg.t0), to: hhmm(m.lastEventAt), slots, walls };
    }).filter(Boolean);
    if (!rows.length) return;
    try { await this.api('/api/book/index', { method: 'POST', body: JSON.stringify({ rows }), headers: { 'Content-Type': 'application/json' } }); } catch { /* next round */ }
  }

  /** Tab closing: a last save attempt (small chunks fit in a keepalive request). */
  private onHide = () => {
    if (!this.saves) return;
    for (const buf of this.bufs.values()) {
      if (!buf.dirty) continue;
      void gzip(encodeLines({ v: 1, symbol: buf.symbol, securityId: buf.securityId, date: buf.date, slot: buf.slot }, buf.key, buf.events)).then((bytes) => {
        if (bytes.length > 60_000) return;
        void this.api(`/api/book/chunk?key=${encodeURIComponent(chunkKey(buf.symbol, buf.date, buf.slot))}`, { method: 'POST', body: bytes as BodyInit, keepalive: true, headers: { 'Content-Type': 'application/gzip' } });
      });
    }
    this.release();
  };
}

type Api = (path: string, init?: RequestInit) => Promise<Response>;
/** done / total chunks (total 0 = still finding out which chunks exist). */
export type Progress = (done: number, total: number) => void;

/* At most 8 S3 downloads / uploads at once across the whole tab (fast, without flooding the browser). */
const MAX_PARALLEL = 8;
let running = 0;
const waiting: (() => void)[] = [];
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  while (running >= MAX_PARALLEL) await new Promise<void>((ok) => waiting.push(ok));
  running++;
  try { return await fn(); } finally { running--; waiting.shift()?.(); }
}

/**
 * Download a stock-day's chunks in parallel and hand them over strictly in time order (the replay needs order).
 * Returns an error message if any chunk could not be read (missing chunks are fine).
 */
export async function loadChunks(api: Api, symbol: string, date: string, slots: string[], onChunk: (slot: string, c: ReturnType<typeof decodeLines>) => void, onProgress?: Progress): Promise<string | undefined> {
  const got: (ReturnType<typeof decodeLines> | null | undefined)[] = slots.map(() => undefined);
  let next = 0, done = 0, error: string | undefined;
  const flush = () => {
    while (next < slots.length && got[next] !== undefined) {
      const c = got[next]; got[next] = null;
      if (c) onChunk(slots[next], c);
      next++;
    }
  };
  onProgress?.(0, slots.length);
  await Promise.all(slots.map((slot, i) => limited(async () => {
    let c: ReturnType<typeof decodeLines> | null = null;
    try {
      const r = await api(`/api/book/chunk?key=${encodeURIComponent(chunkKey(symbol, date, slot))}`);
      if (r.ok) c = decodeLines(await gunzip(await r.arrayBuffer()));
      else if (r.status !== 404) { const j = await r.json().catch(() => ({})); error = j.message ?? `S3 read failed (HTTP ${r.status})`; }
    } catch (e) { error = (e as Error).message; }
    got[i] = c;
    flush();
    onProgress?.(++done, slots.length);
  })));
  return error;
}

/** Load a whole past (or today's, view-only) day for one stock from S3 into a fresh model. */
export async function loadDay(api: Api, w: WatchItem, date: string, onProgress?: Progress): Promise<BookModel> {
  const m = new BookModel();
  onProgress?.(0, 0);
  const slots = await savedSlots(api, w.symbol, date, Math.min(Date.now(), slotStart(date, '1525') + 600_000));
  await loadChunks(api, w.symbol, date, slots, (_, c) => replayChunk(m, c, w.securityId), onProgress);
  return m;
}

/**
 * The slots that were actually saved for a stock-day (one S3 listing), so only real files are fetched: no stream
 * of "404 not found" for times that were never recorded. Without list permission, falls back to trying each slot.
 */
export async function savedSlots(api: Api, symbol: string, date: string, until: number): Promise<string[]> {
  const all = slotsUpTo(date, until);
  try {
    const r = await api(`/api/book/list?folder=${encodeURIComponent(dayFolder(symbol, date))}`);
    if (r.ok) { const j = await r.json(); if (Array.isArray(j.slots)) { const have = new Set<string>(j.slots); return all.filter((s) => have.has(s)); } }
  } catch { /* fall back */ }
  return all;
}
