import test from 'node:test';
import assert from 'node:assert/strict';
import { FeedHub, holdNow, FEED_KEY_HEADER } from '../lib/feed/hub';
import { RelaySocket } from '../lib/feed/relaySocket';
import { split } from '../lib/feed/packets';
import { parseDepth, parseFeed } from '../lib/book/feed';
import { parseQuotes } from '../lib/chart/feed';
import { Recorder } from '../lib/book/recorder';
import { tokenFrom } from '../lib/live/guard';
import { SERVER_TOKEN } from '../lib/auth/serverToken';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function depth(id: number, side: 41 | 51, price: number) {
  const b = new ArrayBuffer(332), d = new DataView(b);
  d.setInt16(0, 332, true); d.setUint8(2, side); d.setUint8(3, 1); d.setInt32(4, id, true);
  for (let i = 0; i < 20; i++) { d.setFloat64(12 + i * 16, price - i, true); d.setUint32(20 + i * 16, 10, true); d.setUint32(24 + i * 16, 1, true); }
  return b;
}
function quote(id: number, ltp: number, volume: number, code: 2 | 4 | 8 = 4, seg = 1) {
  const size = code === 4 ? 50 : code === 8 ? 162 : 16, b = new ArrayBuffer(size), d = new DataView(b);
  d.setUint8(0, code); d.setInt16(1, size, true); d.setUint8(3, seg); d.setInt32(4, id, true); d.setFloat32(8, ltp, true);
  if (code !== 2) d.setInt32(22, volume, true);
  return b;
}
const join = (...a: ArrayBuffer[]) => { const u = Buffer.concat(a.map((x) => new Uint8Array(x))); return u.buffer.slice(u.byteOffset, u.byteOffset + u.length) as ArrayBuffer; };

class Dhan {
  static all: Dhan[] = [];
  readyState = 1; binaryType = ''; sent: { RequestCode: number; InstrumentList?: { SecurityId: string; ExchangeSegment: string }[] }[] = [];
  onopen: (() => void) | null = null; onclose: (() => void) | null = null; onmessage: ((e: { data: unknown }) => void) | null = null; onerror = null;
  constructor(public url: string) { Dhan.all.push(this); setTimeout(() => this.onopen?.(), 0); }
  send(s: string) { this.sent.push(JSON.parse(s)); }
  close() { this.readyState = 3; setTimeout(() => this.onclose?.(), 0); }
  static live() { return Dhan.all.filter((x) => x.readyState === 1); }
}
async function hubUp(o: { recorded?: Set<string>; hold?: () => boolean } = {}) {
  Dhan.all = [];
  const hub = new FeedHub({ recorded: () => o.recorded ?? new Set(), say: () => undefined, hours: () => true, hold: o.hold ?? (() => false), socket: (u) => new Dhan(u) as never });
  hub.setToken('SECRET-TOKEN', '1');
  const port = await hub.start(0, 'k');
  // the app's /api/feed/stream, without the session check
  const f = ((u: string, i: RequestInit) => fetch(`http://127.0.0.1:${port}/stream${u.slice(u.indexOf('?'))}`, { ...i, headers: { [FEED_KEY_HEADER]: 'k' } })) as unknown as typeof fetch;
  return { hub, port, f };
}
function page(kind: 'depth' | 'feed' | 'chart', f: typeof fetch, ids: string[], code: number, seg = 'NSE_EQ') {
  const got: ArrayBuffer[] = [], s = new RelaySocket(kind, f);
  s.onmessage = (e) => got.push(e.data);
  s.onopen = () => s.send(JSON.stringify({ RequestCode: code, InstrumentList: ids.map((SecurityId) => ({ ExchangeSegment: seg, SecurityId })) }));
  return { s, got };
}

test('packets are cut per stock and still read exactly as Dhan sent them', () => {
  const d = split('depth', join(depth(11, 41, 100), depth(12, 51, 200)));
  assert.deepEqual(d.map((p) => p.item), ['1:11', '1:12']);
  assert.deepEqual(parseDepth(join(...d.map((p) => p.bytes.slice().buffer))), parseDepth(join(depth(11, 41, 100), depth(12, 51, 200))));
  const q = split('chart', join(quote(5, 10, 0, 2, 0), quote(5, 99, 7, 8)));
  assert.deepEqual(q.map((p) => p.item), ['0:5', '1:5'], 'an index and a stock with the same number are not mixed up');
});

test('laptop and phone watch the recorded stocks: no extra connection to Dhan, each gets only what it asked for', async () => {
  const { hub, f } = await hubUp({ recorded: new Set(['1:11', '1:12']) });
  const a = page('depth', f, ['11', '12'], 23), b = page('depth', f, ['12'], 23), t = page('feed', f, ['11'], 17);
  try {
    await wait(150);
    hub.tap('depth', join(depth(11, 41, 100), depth(12, 41, 200)));
    hub.tap('feed', quote(11, 100, 5)); hub.tap('feed', quote(11, 101, 9)); hub.tap('feed', quote(12, 1, 1));
    await wait(200);
    assert.deepEqual(a.got.flatMap(parseDepth).map((x) => x.securityId), ['11', '12']);
    assert.deepEqual(b.got.flatMap(parseDepth).map((x) => x.securityId), ['12']);
    assert.deepEqual(t.got.flatMap(parseFeed).map((x) => x.volume), [5, 9], 'every trade packet, in order');
    assert.equal(Dhan.all.length, 0);
  } finally { hub.stop(); }
});

test('charts on three devices share one connection; it closes when they are gone; the token stays here', async () => {
  const { hub, f } = await hubUp();
  const pages = [page('chart', f, ['5'], 21), page('chart', f, ['5', '6'], 21), page('chart', f, ['25'], 15, 'IDX_I')];
  try {
    await wait(200);
    assert.equal(Dhan.live().length, 1);
    const subs = Dhan.live()[0].sent.flatMap((m) => (m.InstrumentList ?? []).map((i) => `${m.RequestCode}:${i.ExchangeSegment}:${i.SecurityId}`)).sort();
    assert.deepEqual(subs, ['15:IDX_I:25', '21:NSE_EQ:5', '21:NSE_EQ:6']);
    Dhan.live()[0].onmessage!({ data: join(quote(5, 50, 100, 8), quote(25, 24000, 0, 2, 0)) });
    await wait(200);
    assert.deepEqual(pages.map((p) => p.got.flatMap((b) => parseQuotes(b, 0)).map((q) => q.securityId)), [['5'], ['5'], ['25']]);
    const late = page('chart', f, ['5'], 21);
    await wait(200);
    assert.equal(parseQuotes(late.got[0], 0)[0].ltp, 50, 'a page opened later has the price at once');
    // Dhan drops it: one comes back, not one per page
    Dhan.live()[0].close(); await wait(50); hub.sync(); assert.equal(Dhan.live().length, 0, 'waits before trying again');
    for (const p of [...pages, late]) p.s.close();
    await wait(100);
    assert.equal(hub.info().viewers, 0);
  } finally { hub.stop(); }
});

test('around a close nothing is passed on; afterwards the newest book and every trade are', async () => {
  let hold = true;
  const { hub, f } = await hubUp({ recorded: new Set(['1:11']), hold: () => hold });
  const a = page('depth', f, ['11'], 23), t = page('feed', f, ['11'], 17);
  try {
    await wait(150);
    for (let i = 1; i <= 5; i++) { hub.tap('depth', depth(11, 41, 100 + i)); hub.tap('feed', quote(11, 1, i)); }
    await wait(200);
    assert.deepEqual([a.got.length, t.got.length], [0, 0]);
    hold = false; await wait(150);
    assert.deepEqual(a.got.flatMap(parseDepth).map((x) => x.levels[0].price), [105]);
    assert.deepEqual(t.got.flatMap(parseFeed).map((x) => x.volume), [1, 2, 3, 4, 5]);
  } finally { hub.stop(); }
});

test('the pause is only around Algo Live\'s closes', () => {
  const at = (hms: string) => holdNow(Date.parse(`2026-12-28T${hms}+05:30`));
  assert.deepEqual(['09:24:58', '09:24:59', '09:25:00', '09:35:02', '09:35:03', '09:40:00', '10:55:02', '11:05:00', '14:05:00'].map(at), [false, true, true, true, false, false, true, false, false]);
});

test('without the key, or before the server has a login, nothing is given', async () => {
  const { hub, port, f } = await hubUp();
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/stream?kind=chart&items=1:5`)).status, 401);
    assert.equal((await f('/x?kind=chart&items=bad')).status, 400);
    hub.setToken('', '');
    const s = new RelaySocket('chart', f); let why = '';
    s.onclose = (e) => { why = e.reason; };
    s.onopen = () => s.send(JSON.stringify({ InstrumentList: [{ ExchangeSegment: 'NSE_EQ', SecurityId: '5' }] }));
    await wait(200);
    assert.match(why, /no Dhan token/);
  } finally { hub.stop(); }
});

test('the Order Book page runs on the borrowed feed as it did on Dhan\'s', async () => {
  const { hub, f } = await hubUp({ recorded: new Set(['1:11', '1:12']) });
  const rec = new Recorder(async () => new Response('{}', { status: 404 }), { saves: false, socket: (k) => new RelaySocket(k, f) as unknown as WebSocket });
  try {
    await rec.start([{ symbol: 'A', securityId: '11' }, { symbol: 'B', securityId: '12' }] as never, SERVER_TOKEN, '1');
    await wait(200);
    hub.tap('depth', join(depth(11, 41, 100), depth(11, 51, 130))); hub.tap('feed', quote(11, 101, 9));
    await wait(200);
    assert.ok(rec.model('11').lastEventAt); assert.ok(!rec.model('12').lastEventAt);
    await rec.remove('11'); await wait(200);
    assert.equal(hub.info().viewers, 2, 'one stream per kind after a list change');
  } finally { await rec.stop(); hub.stop(); }
});

test('a page sends only the marker; the server puts its own token in', () => {
  const g = globalThis as unknown as { __teDayToken?: unknown }, old = g.__teDayToken;
  g.__teDayToken = { current: 'REAL' };
  try {
    const req = (t: string) => new Request('http://x/', { headers: { 'x-dhan-token': t } });
    assert.equal(tokenFrom(req(SERVER_TOKEN)), 'REAL');
    assert.equal(tokenFrom(req('made-by-hand')), 'made-by-hand');
  } finally { g.__teDayToken = old; }
});
