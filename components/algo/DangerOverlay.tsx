"use client";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ScalerDanger } from '@/lib/algoLive/scaler';

/**
 * What only he can fix now, over the whole Algo Live page (21 Dec 2026: a 4th trade's stop was refused for Dhan's rate
 * limit and the page said so up to 2 minutes later, in a small line): an open position with no stop, a target that never
 * went in, or an order left live on a closed position. trading-scaler keeps the list and answers from memory, so asking
 * every 2 s costs no Dhan call. It cannot be closed, only folded into a red bar for 15 s, and goes by itself once fixed.
 * (23 Dec 2026) Or he presses "I added it myself": that trade's warning is gone for the rest of the day, here at once
 * (kept in this browser, so it holds even if Trade Assistant cannot be reached) and on Trade Assistant (no more phone
 * alerts). A trade the app cannot see the fix for must never lock him out of the page.
 */
type Api = (path: string, body?: unknown) => Promise<{ danger?: ScalerDanger[]; done?: string[]; errors?: string[] }>;
const POLL_MS = 2000, FOLD_MS = 15_000;
const inSession = () => { const t = new Date(Date.now() + 19800_000), m = t.getUTCHours() * 60 + t.getUTCMinutes(), d = t.getUTCDay(); return d > 0 && d < 6 && m >= 555 && m < 930; };
const HEAD = { stop: 'NO STOP', target: 'No target', leftover: 'Order left live' } as const;
const big = 'min-h-12 rounded-xl px-4 py-3 text-sm font-black disabled:opacity-50';
const istDay = () => new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
const DISMISS_KEY = 'algoLive.dangerDismissed';
const keyOf = (d: ScalerDanger) => `${d.securityId}:${d.kind}`;
function readDismissed(): Set<string> {
  try { const v = JSON.parse(localStorage.getItem(DISMISS_KEY) ?? 'null') as { date: string; keys: string[] } | null; return new Set(v?.date === istDay() ? v.keys : []); } catch { return new Set(); }
}

export default function DangerOverlay({ api, token }: { api: Api; token: string | null | undefined }) {
  const [all, setList] = useState<ScalerDanger[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => (typeof window === 'undefined' ? new Set() : readDismissed()));
  const list = all.filter((d) => !dismissed.has(keyOf(d)));
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [foldedTill, setFoldedTill] = useState(0);
  const [lost, setLost] = useState(false);
  const fails = useRef(0), asking = useRef(false);

  const look = useCallback(async (check = false) => {
    if (asking.current && !check) return;
    asking.current = true;
    try {
      const j = await api('/api/algo-live/scaler', { action: 'danger', check });
      fails.current = 0; setLost(false); setList(j.danger ?? []);
    } catch (e) {
      // a trading-scaler from before 21 Dec does not know the call
      if (!/unknown action/i.test((e as Error).message) && ++fails.current >= 5) setLost(true);
      if (check) throw e;
    } finally { asking.current = false; }
  }, [api]);
  useEffect(() => {
    if (!token) return;
    const t = setInterval(() => { if (inSession()) void look(); setFoldedTill((x) => (x && x < Date.now() ? 0 : x)); }, POLL_MS);
    if (inSession()) void look();
    return () => clearInterval(t);
  }, [token, look]);

  const urgent = list.some((d) => d.kind !== 'target');
  const names = list.filter((d) => d.kind !== 'target').map((d) => `${HEAD[d.kind]}: ${d.symbol}`).join(', ');
  // heard and seen from another tab too: a beep every 2 s, the tab's title, a desktop notification where allowed
  useEffect(() => {
    if (!urgent) return;
    const title = document.title;
    let ctx: AudioContext | null = null, on = false;
    try { ctx = new AudioContext(); } catch { /* no sound here */ }
    const beep = () => {
      on = !on; document.title = on ? `⚠ ${names}` : title;
      if (!ctx) return;
      void ctx.resume().catch(() => undefined);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.value = 0.15; o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.25);
    };
    beep();
    const t = setInterval(beep, 2000);
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification(names, { body: 'Open Algo Live now.', requireInteraction: true, tag: 'algo-live-danger' }); } catch { /* phones refuse it */ }
    return () => { clearInterval(t); document.title = title; void ctx?.close().catch(() => undefined); };
  }, [urgent, names]);

  const dismiss = (d: ScalerDanger) => {
    const k = keyOf(d), next = new Set(dismissed).add(k);
    setDismissed(next);
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify({ date: istDay(), keys: [...next] })); } catch { /* still hidden for this visit */ }
    void api('/api/algo-live/scaler', { action: 'danger', dismiss: k }).catch(() => undefined);
  };
  const act = async (d: ScalerDanger, what: 'add' | 'close' | 'clear' | 'check') => {
    const key = `${d.securityId}:${d.kind}`;
    setBusy(`${key}:${what}`); setMsg((m) => ({ ...m, [key]: '' }));
    try {
      if (what !== 'check') {
        const r = await api('/api/chart/trade', { action: what === 'add' ? 'addstop' : what === 'close' ? 'flatten' : 'clearall', which: d.kind === 'target' ? 'tp' : 'sl', securityId: d.securityId, symbol: d.symbol, correlationId: d.correlationId });
        if (r.errors?.length) setMsg((m) => ({ ...m, [key]: r.errors!.join('; ') }));
      }
      await look(true);
    } catch (e) { setMsg((m) => ({ ...m, [key]: (e as Error).message })); }
    finally { setBusy(''); }
  };

  if (!list.length) return lost ? <p role="alert" className="fixed inset-x-0 top-0 z-[100] bg-data-red px-4 py-3 text-center text-sm font-black text-white">Trade Assistant is not answering: check your open trades&apos; stops in Dhan.</p> : null;
  const label = (d: ScalerDanger, what: string, text: string) => (busy === `${d.securityId}:${d.kind}:${what}` ? 'Sending…' : text);
  const cards = list.map((d) => {
    const key = `${d.securityId}:${d.kind}`;
    return (
      <li key={key} className="space-y-3 rounded-2xl border-2 border-data-red bg-brand-card p-4 text-ink">
        <p className="text-2xl font-black leading-tight text-data-red-text">{HEAD[d.kind]}: {d.symbol}</p>
        <p className="break-words text-sm">{d.reason}</p>
        {msg[key] && <p className="break-words text-sm font-bold text-data-red-text">{msg[key]}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {d.kind !== 'leftover' && !!d.price && !!d.correlationId && <button disabled={!!busy} onClick={() => act(d, 'add')} className={`${big} bg-data-red text-white sm:col-span-2`}>{label(d, 'add', `Add ${d.kind} at ${d.price.toFixed(2)}`)}</button>}
          {d.kind === 'stop' && <button disabled={!!busy} onClick={() => act(d, 'close')} className={`${big} border-2 border-data-red text-data-red-text`}>{label(d, 'close', 'Close at market')}</button>}
          {d.kind === 'leftover' && <button disabled={!!busy} onClick={() => act(d, 'clear')} className={`${big} bg-data-red text-white sm:col-span-2`}>{label(d, 'clear', 'Cancel its orders')}</button>}
          <button disabled={!!busy} onClick={() => act(d, 'check')} className={`${big} border border-line-strong`}>{label(d, 'check', 'Fixed in Dhan: check')}</button>
          <button onClick={() => dismiss(d)} className={`${big} border border-line-strong sm:col-span-2`}>I added it myself: dismiss for today</button>
        </div>
      </li>
    );
  });
  // a missing target is not a danger: it stays on top of the page without covering it
  if (!urgent) return <ul role="alert" className="fixed inset-x-0 bottom-0 z-[100] mx-auto max-h-[60vh] max-w-lg space-y-2 overflow-y-auto p-3">{cards}</ul>;
  if (foldedTill > 0) return <button onClick={() => setFoldedTill(0)} className="fixed inset-x-0 top-0 z-[100] bg-data-red px-4 py-4 text-center text-base font-black text-white">{names}. Tap to fix</button>;
  return (
    <div role="alertdialog" aria-modal="true" aria-label={names} className="fixed inset-0 z-[100] overflow-y-auto bg-data-red p-4">
      <div className="mx-auto flex min-h-full max-w-lg flex-col justify-center gap-4">
        <p className="text-center text-3xl font-black text-white">ACT NOW</p>
        <ul className="space-y-3">{cards}</ul>
        <button onClick={() => setFoldedTill(Date.now() + FOLD_MS)} className="py-2 text-center text-xs font-bold text-white underline">Hide for 15 seconds</button>
      </div>
    </div>
  );
}
