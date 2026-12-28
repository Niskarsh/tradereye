import test from 'node:test';
import assert from 'node:assert/strict';
import { DhanError } from '../lib/dhan';
import { TokenKeeper, type Verdict } from '../lib/algoLive/tokenKeeper';

const make = (verdicts: Record<string, Verdict>) => {
  const used: (string | null)[] = [], asked: string[] = [], clock = { t: 1_000_000 };
  const k = new TokenKeeper(async (t) => { asked.push(t); return verdicts[t] ?? 'bad'; }, (t) => { used.push(t); }, () => clock.t, async () => undefined);
  return { k, used, asked, clock, verdicts };
};
const settle = () => new Promise((r) => setTimeout(r, 5));

test('two tokens offered in turn every 30 s: the one in use never changes while it works', async () => {
  const x = make({ job: 'ok', page: 'ok' });
  for (let i = 0; i < 40; i++) { assert.ok(x.k.offer('job')); assert.ok(x.k.offer('page')); await x.k.check(); x.clock.t += 30_000; }
  assert.deepEqual(x.used, ['job'], 'one start, no feed ever dropped');
  assert.ok(x.asked.length <= 25, `asked Dhan ${x.asked.length} times in 20 minutes`);
});

test('the one in use dies: the spare takes over at once, and whoever offers the dead one is told', async () => {
  const x = make({ job: 'ok', page: 'ok' });
  x.k.offer('job'); await settle(); x.k.offer('page');
  x.verdicts.job = 'bad';
  await x.k.check(true);
  assert.deepEqual([x.k.current, x.used], ['page', ['job', 'page']]);
  assert.equal(x.k.offer('job'), false);
  assert.equal(x.k.current, 'page');
});

test('a dead page token is tried by nobody while the good one works', async () => {
  const x = make({ job: 'ok', page: 'bad' });
  x.k.offer('job'); await settle();
  for (let i = 0; i < 10; i++) { x.k.offer('page'); await x.k.check(true); }
  assert.deepEqual(x.used, ['job']);
  assert.ok(!x.asked.includes('page'));
});

test('no good one left: none is used until a new one comes; the dead one is looked at again after a minute', async () => {
  const x = make({ a: 'bad', b: 'bad' });
  x.k.offer('a'); x.k.offer('b'); await settle();
  assert.equal(x.k.current, null);
  assert.equal(x.k.offer('a'), false);
  assert.equal(x.k.offer('new'), true);
  assert.equal(x.k.current, 'new', 'taken without waiting');
  await settle(); // 'new' is refused too
  x.verdicts.a = 'ok'; x.clock.t += 61_000;
  assert.equal(x.k.offer('a'), true);
  await settle();
  assert.equal(x.k.current, 'a');
});

test('no answer from Dhan proves nothing: the token is kept', async () => {
  const x = make({ a: 'ok' });
  x.k.offer('a'); await settle(); x.k.offer('b');
  x.verdicts.a = 'unknown';
  await x.k.check(true);
  assert.equal(x.k.current, 'a');
});

test('Dhan\'s plain "Invalid Token" counts as a refused token, whatever code it comes under', () => {
  assert.ok(new DhanError(400, 'DH-906', 'Invalid Token').isAuth);
  assert.ok(new DhanError(401, '', '').isAuth);
  assert.ok(!new DhanError(429, 'DH-904', 'Too many requests').isAuth);
  assert.ok(!new DhanError(400, 'DH-905', 'Invalid securityId').isAuth);
});

test('the engine: pages and the job taking turns leave the open feed alone', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response('{"dhanClientId":"1"}')) as unknown as typeof fetch;
  const { engineHello } = await import('../lib/algoLive/runner');
  const E = (globalThis as unknown as { __teAlgoEngine: { ws: unknown; loop: ReturnType<typeof setInterval> | null; token: string | null } }).__teAlgoEngine;
  try {
    engineHello('job');
    if (E.loop) clearInterval(E.loop);
    let closed = 0;
    const ws = { send() {}, close() { closed++; } };
    E.ws = ws;
    for (let i = 0; i < 10; i++) { engineHello('page'); engineHello('job'); }
    assert.deepEqual([closed, E.ws === ws, E.token], [0, true, 'job']);
  } finally { E.ws = null; globalThis.fetch = real; }
});
