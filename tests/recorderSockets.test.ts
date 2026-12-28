import test from 'node:test';
import assert from 'node:assert/strict';
import { Recorder } from '../lib/book/recorder';

/** a pretend Dhan socket: opens at once, close() fires onclose a moment later, as a browser's and Node's do */
class FakeWS {
  static all: FakeWS[] = [];
  static OPEN = 1;
  readyState = 1; binaryType = ''; sent: string[] = [];
  onopen: (() => void) | null = null; onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onmessage: unknown = null; onerror: unknown = null;
  constructor(public url: string) { FakeWS.all.push(this); setTimeout(() => this.onopen?.(), 0); }
  send(s: string) { this.sent.push(s); }
  close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.onclose?.({ code: 1000, reason: '' }), 0); }
  static live() { return FakeWS.all.filter((w) => w.readyState === 1); }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stock = (i: number) => ({ symbol: `S${i}`, securityId: String(100 + i) }) as never;
const api = async () => new Response('{}', { status: 404 });

test('30 stocks swapped at 09:25: still one depth and one trade connection to Dhan', async () => {
  const real = globalThis.WebSocket;
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWS;
  const rec = new Recorder(api, { saves: false });
  try {
    await rec.start(Array.from({ length: 50 }, (_, i) => stock(i)), 'tok', '1');
    await wait(20);
    assert.equal(FakeWS.live().length, 2);
    for (let i = 0; i < 30; i++) await rec.remove(String(100 + i));
    await rec.remove(Array.from({ length: 10 }, (_, i) => String(130 + i)));
    rec.setToken('tok2', '1'); rec.setToken('tok2', '1');
    await wait(1500); // the closed ones' own reconnects would be up by now
    assert.equal(FakeWS.live().length, 2, `${FakeWS.live().length} connections open; Dhan allows 5 on the account`);
    assert.ok(FakeWS.live().every((w) => w.url.includes('token=tok2')));
    // one that drops by itself still comes back, once
    FakeWS.live()[0].close();
    await wait(1500);
    assert.equal(FakeWS.live().length, 2);
    assert.ok(FakeWS.live().every((w) => w.sent.some((x) => x.includes('"InstrumentCount":10'))));
  } finally { await rec.stop(); (globalThis as unknown as { WebSocket: unknown }).WebSocket = real; }
});
