import { itemKey, type FeedKind } from './packets';

/**
 * (28 Dec 2026) A page's live feed, borrowed from the server (/api/feed/stream, lib/feed/hub.ts). It behaves like the
 * WebSocket to Dhan it replaces (same subscribe messages, same binary packets), so the Order Book and Charts did not have
 * to change. No Dhan token is involved: the Google session cookie is the key.
 */
const SILENT_MS = 35_000; // the server sends a beat every 10 s

export class RelaySocket {
  readyState = 0;
  binaryType = 'arraybuffer';
  readonly url: string;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  private items = new Set<string>();
  private ctl: AbortController | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;

  constructor(private kind: FeedKind, private f: typeof fetch = (...a) => fetch(...a)) {
    this.url = `relay:${kind === 'depth' ? 'twentydepth' : kind}`; // the recorder tells its two feeds apart by this
    setTimeout(() => { if (this.readyState === 0) { this.readyState = 1; this.onopen?.(); } }, 0);
  }

  /** Dhan's subscribe message; 12 (disconnect) and anything without stocks is ignored */
  send(msg: string) {
    const m = JSON.parse(msg) as { InstrumentList?: { ExchangeSegment: string; SecurityId: string }[] };
    const before = this.items.size;
    for (const i of m.InstrumentList ?? []) this.items.add(itemKey(i.ExchangeSegment, i.SecurityId));
    if (this.items.size === before || this.readyState !== 1) return;
    if (this.pending) clearTimeout(this.pending);
    this.pending = setTimeout(() => { this.pending = null; void this.run(); }, 20); // several messages in a row: one stream
  }

  close() { this.end(''); }

  private end(reason: string) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    if (this.pending) clearTimeout(this.pending);
    this.ctl?.abort(); this.ctl = null;
    setTimeout(() => this.onclose?.({ code: reason ? 1006 : 1000, reason }), 0);
  }

  private async run() {
    const old = this.ctl, ctl = new AbortController();
    this.ctl = ctl;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => { if (this.ctl === ctl) this.end('the server went quiet'); }, SILENT_MS); };
    try {
      alive();
      const r = await this.f(`/api/feed/stream?kind=${this.kind}&items=${encodeURIComponent([...this.items].join(','))}`, { cache: 'no-store', signal: ctl.signal });
      if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => ({}))) as { message?: string }).message ?? `HTTP ${r.status}`);
      old?.abort(); // the wider stream is on: the narrower one goes
      const rd = r.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await rd.read();
        if (done || this.ctl !== ctl) break;
        alive();
        buf += dec.decode(value, { stream: true });
        for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
          const ev = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (ev.startsWith('data: ')) this.onmessage?.({ data: bytesOf(ev.slice(6)) });
        }
      }
      if (this.ctl === ctl) this.end('the server closed it');
    } catch (e) {
      if (this.ctl === ctl) { this.onerror?.(e); this.end((e as Error).message); }
    } finally { clearTimeout(quiet); }
  }
}

function bytesOf(b64: string): ArrayBuffer {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}
