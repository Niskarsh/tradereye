import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSymbols, pickTab, recordUrl, RECORD_PARAM } from '../lib/book/recordCmd';

test('record in Order Book: the list, the URL and which open tab gets it', () => {
  assert.deepEqual(parseSymbols(' tcs, INFY ,,tcs  sbin\n'), ['TCS', 'INFY', 'SBIN']);
  const u = recordUrl(['M&M', 'TCS']);
  assert.equal(u, '/order-book?record=M%26M%2CTCS');
  assert.deepEqual(parseSymbols(new URLSearchParams(u.split('?')[1]).get(RECORD_PARAM)!), ['M&M', 'TCS']);
  const now = 100_000;
  assert.equal(pickTab(new Map(), now), null);
  assert.equal(pickTab(new Map([['old', { at: now - 6000, recording: true }]]), now), null, 'a tab not heard for 5 s is gone');
  assert.equal(pickTab(new Map([['a', { at: now - 1000, recording: false }], ['b', { at: now - 3000, recording: true }]]), now), 'b', 'the recording tab first');
  assert.equal(pickTab(new Map([['a', { at: now - 3000, recording: false }], ['b', { at: now - 1000, recording: false }]]), now), 'b', 'else the latest heard');
});

test('record in Order Book: both pages are wired (replace the whole list, then start recording)', () => {
  const ob = readFileSync('app/order-book/page.tsx', 'utf8');
  assert.ok(ob.includes('await saveList(symbols.slice(0, 50));') && ob.includes('await r0.start(r0.list, token, clientId);'));
  assert.ok(ob.includes("m.to !== tab") && ob.includes('window.history.replaceState'), 'only the addressed tab acts; a reload does not redo it');
  assert.ok(ob.includes('if (fromUrl.current || !loaded || !token || !clientId) return;'), 'waits for the saved list and the token');
  const al = readFileSync('app/algo/live/page.tsx', 'utf8');
  assert.ok(al.includes('>Record in Order Book</button>') && al.includes("window.open(recordUrl(recordSyms), '_blank')"));
  assert.ok(al.includes('st.dayList.filter((x) => x.inList)'), 'TP2: the best 50 once ranked');
});

test('start live recording: a running Live session is left alone; else yesterday\'s logs are cleared, then it starts', () => {
  const live = readFileSync('app/live/page.tsx', 'utf8');
  const a = live.indexOf('if (runningRef.current) return'), b = live.indexOf("postWithToken('/api/live/clear-logs', token)", a), c = live.indexOf('await s.start();', b);
  assert.ok(a > 0 && b > a && c > b, 'running check, then clear, then start');
  assert.ok(live.includes('m.to !== tab') && live.includes('window.history.replaceState'));
  const al = readFileSync('app/algo/live/page.tsx', 'utf8');
  assert.ok(al.includes('>\n                  Start live recording') || al.includes('Start live recording'));
  assert.ok(al.includes("window.alert('Live recording is already running. Nothing was changed.')"));
  assert.ok(al.includes('window.open(LIVE_URL, \'_blank\')'));
  assert.ok(al.includes('if (h?.recording && !window.confirm(`Order Book is already recording'), 'a recording Order Book is never replaced without asking');
});

test('Algo Live: the newest close shows unless one was picked since; TP2\'s Order Book box sits with its best 50 at 09:25', () => {
  const al = readFileSync('app/algo/live/page.tsx', 'utf8');
  assert.ok(al.includes('const shown = view && view.latest === latest && st?.ticks[String(view.slot)] ? view.slot : latest;'));
  assert.ok(!al.includes("{ slot: k }); setView(k); }"), 'running a close does not pin it');
  assert.ok(al.includes('const recordSyms = tp2 ? best50 ?? [] : snap?.record ?? [];'), 'TP2 records only its best 50');
  const box = al.indexOf('{best50 && recordBox}'), closes = al.indexOf('title="3 · The closes"');
  assert.ok(box > closes, 'TP2\'s box is in the closes card');
});

test('TP2: at 09:25 the best 50 go to an open Order Book tab by themselves, once a day', () => {
  const al = readFileSync('app/algo/live/page.tsx', 'utf8');
  assert.ok(al.includes('const flag = `algoLive.autoRecord.${today0}`;') && al.includes('localStorage.getItem(flag) === best50Key'), 'once a day for the same list');
  const auto = al.slice(al.indexOf('const flag = `algoLive.autoRecord'), al.indexOf('const recordBox = ('));
  assert.ok(auto.includes("type: 'record'") && !auto.includes('window.open') && !auto.includes('window.confirm'), 'no popup without a click, no question');
});

test('TP2 before 09:25: a plain Open Order Book button (no list change), so a tab is there for the auto-send', () => {
  const al = readFileSync('app/algo/live/page.tsx', 'utf8');
  const b = al.indexOf("window.open('/order-book', '_blank')"), live = al.indexOf('Start live recording'), arm = al.indexOf('title="2 · Armed?"'), closes = al.indexOf('title="3 · The closes"');
  assert.ok(b > live && b > arm && b < closes, 'next to Start live recording, in the Armed card');
});
