"use client";
import React, { useCallback, useEffect, useState } from 'react';
import type { Switches, WorkerBeat } from '@/lib/automation/switches';

/**
 * (23 Dec 2026) Every automated step, with its switch (all on by default), and what the server job is doing now.
 * Trading has two kinds of off: just today (back on tomorrow by itself) or until turned back on.
 * The job itself: scripts/worker.ts on the tradereye machine; switches: lib/automation/switches.ts.
 */
type Api = (path: string, body?: unknown) => Promise<Record<string, unknown>>;
interface Answer { switches: Switches; tradingOff: string | null; worker: WorkerBeat | null; workerAlive: boolean; posts?: { date: string; note: string; at: number } | null; tags?: { date: string; note: string; at: number } | null; note?: string }

const ROWS: { key: keyof Switches; label: string; when: string }[] = [
  { key: 'autoLogin', label: 'Dhan auto-login', when: '08:45 · Trade Assistant logs in to Dhan with your TOTP secret' },
  { key: 'orderBook', label: 'Order Book recording', when: '09:15–15:30 · the server records the saved list' },
  { key: 'bestFifty', label: 'Order Book: TP2\'s best 50', when: '09:25 · the list becomes the day\'s best 50 (+ any stock you trade)' },
  { key: 'liveRecording', label: 'Live recording (journal)', when: '09:13–15:30 · your trades go into the sheet' },
  { key: 'setupTags', label: 'Momentum / reversal tags', when: '16:00 Mon–Fri · the day\'s trades are tagged in the journal from their charts; your own tags are never changed' },
  { key: 'instaPost', label: 'Instagram post', when: '16:00 Mon–Fri, only on a day you traded · caption by Claude · 16:30 retries what is missing' },
  { key: 'instaStories', label: 'Instagram stories', when: '16:00 · every slide as its own story, one by one' },
];
const clock = (t: number) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });

function Toggle({ on, onClick, disabled, label }: { on: boolean; onClick: () => void; disabled?: boolean; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick}
      className={`relative h-7 w-12 shrink-0 rounded-full border-2 transition-colors disabled:opacity-50 ${on ? 'border-data-green bg-data-green/30' : 'border-line-strong bg-brand-bg'}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full transition-all ${on ? 'left-6 bg-data-green' : 'left-0.5 bg-ink-3'}`} />
    </button>
  );
}

export default function AutomationSwitches({ api }: { api: Api }) {
  const [a, setA] = useState<Answer | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const read = useCallback(async () => { try { setA(await api('/api/automation') as unknown as Answer); } catch (e) { setMsg((e as Error).message); } }, [api]);
  useEffect(() => { const t0 = setTimeout(read, 0); const t = setInterval(read, 15_000); return () => { clearTimeout(t0); clearInterval(t); }; }, [read]);

  const set = async (patch: Partial<Switches> & { tradingToday?: boolean }, what: string) => {
    setBusy(what); setMsg('');
    try { const j = await api('/api/automation', { switches: patch }) as unknown as Answer; setA((x) => (x ? { ...x, ...j } : x)); if (j.note) setMsg(j.note); }
    catch (e) { setMsg((e as Error).message); }
    finally { setBusy(''); }
  };
  if (!a) return null;
  const s = a.switches, w = a.worker;
  const todayOff = !!s.tradingOffOn;
  return (
    <section className="space-y-3 rounded-2xl border border-line bg-brand-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-black uppercase tracking-widest">Automation switches</h2>
        <span className={`text-[11px] font-bold ${a.workerAlive ? 'text-data-green' : 'text-data-caution'}`}>
          {a.workerAlive ? `Server job running · Dhan token ${w?.token ? 'in hand' : 'not yet'}` : w ? `Server job stopped at ${clock(w.at)} (runs 08:40–15:30 on weekdays)` : 'Server job not heard from since the app restarted (runs 08:40–15:30 on weekdays)'}
        </span>
      </div>

      <div className={`rounded-xl border-2 p-3 ${a.tradingOff ? 'border-data-red bg-data-red/10' : 'border-data-green/60'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-black">Algo Live trading: {a.tradingOff ? (todayOff && s.trading ? 'OFF TODAY' : 'OFF') : 'ON'}</p>
            <p className="text-[11px] text-ink-3">08:50 day list · 09:12 armed · closes 09:35–10:55 send orders. Off: the picks are only shown, nothing goes to Dhan.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {s.trading && !todayOff && <button disabled={!!busy} onClick={() => set({ tradingToday: false }, 'today')} className="rounded-xl border-2 border-data-red px-3 py-2 text-xs font-black text-data-red-text disabled:opacity-50">Off for today only</button>}
            {s.trading && todayOff && <button disabled={!!busy} onClick={() => set({ tradingToday: true }, 'today')} className="rounded-xl border-2 border-data-green px-3 py-2 text-xs font-black text-data-green disabled:opacity-50">Back on today</button>}
            <button disabled={!!busy} onClick={() => { if (s.trading && !window.confirm('Turn trading off until you turn it back on (every day, not just today)?')) return; void set({ trading: !s.trading }, 'trading'); }}
              className={`rounded-xl border-2 px-3 py-2 text-xs font-black disabled:opacity-50 ${s.trading ? 'border-line-strong text-ink-2' : 'border-data-green bg-data-green/15 text-data-green'}`}>
              {s.trading ? 'Off until I turn it on' : 'Turn trading on'}
            </button>
          </div>
        </div>
        <p className="mt-1 text-[11px] text-ink-3">These stop the automatic orders only. Your own orders, and the stops and targets of trades already open, are not touched.</p>
      </div>

      <ul className="divide-y divide-line">
        {ROWS.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0"><p className="text-sm font-bold">{r.label}</p><p className="text-[11px] text-ink-3">{r.when} (IST)</p></div>
            <Toggle on={!!s[r.key]} label={r.label} disabled={!!busy} onClick={() => set({ [r.key]: !s[r.key] }, r.key)} />
          </li>
        ))}
      </ul>
      {msg && <p className="text-xs text-data-caution">{msg}</p>}
      {a.tags && <p className="text-[11px] text-ink-3">Setup tags, {a.tags.date} {clock(a.tags.at)}: {a.tags.note}</p>}
      {a.posts && <p className="text-[11px] text-ink-3">Instagram, {a.posts.date} {clock(a.posts.at)}: {a.posts.note}</p>}
      {w && a.workerAlive && (
        <div className="space-y-1 rounded-xl border border-line px-3 py-2 text-[11px] text-ink-3">
          <p>Order Book: <b className="text-ink-2">{w.recorder.status}</b>{w.recorder.stocks ? ` · ${w.recorder.stocks} stocks` : ''}{w.recorder.rssMb ? ` · ${w.recorder.rssMb} MB` : ''}{w.recorder.note ? ` · ${w.recorder.note}` : ''}</p>
          <p>Live recording: <b className="text-ink-2">{w.live.status}</b>{w.live.note ? ` · ${w.live.note}` : ''}</p>
          {w.algo.note && <p>Algo Live: {w.algo.note}</p>}
          {w.log.length > 0 && (
            <details><summary className="cursor-pointer">Today&apos;s log ({w.log.length})</summary>
              <ul className="mt-1 max-h-48 overflow-auto">{[...w.log].reverse().map((l, i) => <li key={i}>{clock(l.at)} · {l.msg}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
