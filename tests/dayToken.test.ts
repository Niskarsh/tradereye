import test from 'node:test';
import assert from 'node:assert/strict';
import { DayToken } from '../lib/auth/dayToken';
import type { ScalerToken } from '../lib/algoLive/scaler';

const T0 = 1_800_000_000_000;
const tok = (n: string, expMs = T0 + 86400_000) => `${n}.${Buffer.from(JSON.stringify({ dhanClientId: '1', exp: expMs / 1000 })).toString('base64url')}.y`;
function make(kept: { t: string | null; autoLogin?: boolean; configured?: boolean; down?: boolean }, good: Set<string>, fresh = tok('new')) {
  const calls: { login: boolean; refused?: string }[] = [], clock = { t: T0 };
  let asked = 0;
  const d = new DayToken({
    now: () => clock.t,
    ask: async (t) => { asked++; return good.has(t) ? 'ok' : 'bad'; },
    get: async (login = false, refused): Promise<ScalerToken> => {
      calls.push({ login, refused });
      if (kept.down) throw new Error('trading-scaler could not be reached');
      if (login) { kept.t = fresh; good.add(fresh); }
      return kept.t ? { token: kept.t } : { token: null, autoLogin: kept.autoLogin ?? true, configured: kept.configured ?? true };
    },
  });
  return { d, calls, clock, asked: () => asked, fresh };
}
const settle = () => new Promise((r) => setTimeout(r, 5));

test('every page gets the server\'s token; many tabs are one question', async () => {
  const a = tok('a'), x = make({ t: a }, new Set([a]));
  const got = await Promise.all(Array.from({ length: 10 }, () => x.d.answer()));
  assert.ok(got.every((g) => g.token === a));
  assert.equal(x.calls.length, 1);
  assert.ok(!x.calls.some((c) => c.login), 'no second token is ever made while one works');
  for (let i = 0; i < 4; i++) { x.clock.t += 60_000; await x.d.answer(); }
  assert.equal(x.asked(), 1, 'Dhan itself is asked every 5 minutes at most');
});

test('none (a weekend): logs in once, in the background, then hands it out', async () => {
  const x = make({ t: null }, new Set());
  assert.deepEqual(await x.d.answer(), { token: null, loggingIn: true });
  await settle(); x.clock.t += 4000;
  assert.equal((await x.d.answer()).token, x.fresh);
  assert.equal(x.calls.filter((c) => c.login).length, 1);
});

test('one Dhan refuses, or an expired one, is replaced', async () => {
  const dead = tok('dead'), x = make({ t: dead }, new Set());
  assert.equal((await x.d.answer()).loggingIn, true);
  assert.deepEqual(x.calls.at(-1), { login: true, refused: dead });
  const old = make({ t: tok('old', T0 - 1000) }, new Set());
  assert.equal((await old.d.answer()).loggingIn, true);
});

test('auto-login off, not set up, or Trade Assistant down: says so, never logs in', async () => {
  for (const [k, re] of [[{ t: null, autoLogin: false }, /switched off/], [{ t: null, configured: false }, /TOTP_SECRET/], [{ t: null, down: true }, /could not be reached/]] as const) {
    const x = make({ ...k }, new Set());
    const a = await x.d.answer();
    assert.equal(a.token, null); assert.match(a.message!, re);
    assert.ok(!x.calls.some((c) => c.login));
  }
});

test('a login that brings nothing is not hammered', async () => {
  let logins = 0;
  const clock = { t: T0 };
  const d = new DayToken({ now: () => clock.t, ask: async () => 'ok', get: async (l) => { if (l) logins++; return { token: null, autoLogin: true, configured: true }; } });
  for (let i = 0; i < 20; i++) { await d.answer(); await settle(); clock.t += 4000; }
  assert.equal(logins, 1);
  clock.t += 5 * 60_000; await d.answer();
  assert.equal(logins, 2);
});
