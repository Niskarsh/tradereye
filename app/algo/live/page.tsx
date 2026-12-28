"use client";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Card, rr } from '@/components/setups/parts';
import DangerOverlay from '@/components/algo/DangerOverlay';
import AutomationSwitches from '@/components/algo/AutomationSwitches';
import { modelMonths } from '@/lib/algoLive/modelMonth';
import { MAX_LATE_S, outcomeOf } from '@/lib/algoLive/outcome';
import { findTab, LIVE_CHANNEL, LIVE_URL, recordUrl, RECORD_CHANNEL, type LiveMsg, type RecordMsg } from '@/lib/book/recordCmd';

/**
 * Algo Live: the strategy an Algo Lab iteration picked (iteration 10 so far; the model says which: lib/algoLive/active.ts),
 * traded live (lib/algoLive/engine.ts).
 *   1. Day list (before the open): the stocks the backtest would look at today, comma separated for the Order Book.
 *   2. 09:25: the shortlist (the model's view after the first 10 minutes) to veto from.
 *   3. 09:35-10:55: at each 10-minute close the first 2 that clear the bar are shorted through trading-scaler
 *      (stop and target ½ the usual daily range, ₹300 risk), unless vetoed or not armed. Dhan squares off
 *      intraday positions at 15:10 with a charge, so this page closes whatever is still open at 15:08.
 * (8 Dec 2026) The closes are decided on the server by the live-feed engine (lib/algoLive/runner.ts), within about a
 * second of each: this page hands it the Dhan token (every 30 s while open) and shows what it does. Only when the engine
 * is not live does the page run a close itself (the old way: Dhan's candles fetched after the close, about a minute).
 *
 * Which iteration it trades is switched at the top: iteration 10 (narrow: ₹250-340, 2 a day, sized by risk), iteration 15
 * (wide: ₹250-1000, ₹100 crore+ a day, 3 a day, the market gate, sized by position) or iteration 26's TP2 (₹250-1000, the
 * day's best 50 ranked at 09:25, 2 a day, target 2R, sized by risk). Each has its own monthly model.
 */

interface Scored { symbol: string; pred: number | null; price?: number; adr?: number; above: boolean; note?: string; turnover?: number; thin?: boolean; listRank?: number | null }
interface Tick { slot: number; at: number; scored: Scored[]; picked: string[]; note: string; missing: string[] }
interface Order { symbol: string; securityId?: string; slot: number; pred: number; price: number; adr: number; qty: number; stop: number; target: number; correlationId: string; sentAt: number; orderId?: string; status: string; error?: string; avgPrice?: number; filledQty?: number; limit?: number }
interface Item { symbol: string; securityId: string; prevClose: number; avgVol: number }
type Version = 'narrow' | 'wide' | 'w';
interface ListRank { symbol: string; score: number | null; rank: number | null; inList: boolean }
interface Gate { move: number | null; bar: number | null; hot: boolean; history: number; stocks: number }
interface State { date: string; list: Item[]; listAt?: number; candidates?: number; vetoes: string[]; armed: boolean; ticks: Record<string, Tick>; orders: Order[]; log: { at: number; msg: string }[]; version?: Version; gate?: Gate; dayList?: ListRank[]; dayListAt?: number }
interface ModelInfo { month: string; train: [string, string]; val: [string, string]; threshold: number | null; standAside: boolean; valTrades: number; valR: number | null; valDays: number; createdAt: number; trees: number; parityWorst: number | null; rules: { firstSlot: number; lastSlot: number; cap: number; riskInr: number; minTurnoverRs?: number };
  universe?: Version; gated?: boolean; listTop?: number | null; caps?: Record<string, { threshold: number | null; standAside: boolean; valTrades: number; valR: number | null }>;
  active?: { iteration: number | null; name: string; runId: string | null; runAt: string | null; dataTo: string | null } }
interface Engine { state: string; message: string; feedUp: boolean; stocks: number; packets: number; live: boolean; lastClose?: { slot: number; decidedMs: number; feedMinutes: number; restFetched: number; at: number }; tokenAgeS?: number; parity?: string }
interface Snap { engine?: Engine; now: number; date: string; state: State; levels?: Record<string, { at90: number; moveStop: number }>; record: string[]; model: ModelInfo | null; scaler: boolean; settings?: { riskInr: number; version?: Version; positionInr?: number; tp2Cap?: number };
  versions?: Record<Version, { month: string; iteration: number | null; name: string; standAside: boolean; threshold: number | null; valTrades: number; valR: number | null } | null> }
interface ModelRun { id: number; status: string; conclusion: string | null; createdAt: number; updatedAt: number; url: string }
interface Pos { symbol: string; netQty: number; realized: number; unrealized: number }

const SLOTS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const IST = 19800_000;
const ist = (ms: number) => { const t = new Date(ms + IST); return { date: t.toISOString().slice(0, 10), sec: t.getUTCHours() * 3600 + t.getUTCMinutes() * 60 + t.getUTCSeconds() }; };
const hhmm = (k: number) => { const m = 555 + k; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
const mon = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
/** a close is run this many seconds after it (Dhan needs a few seconds to serve the last minute) */
const AFTER = 6, LATEST = 4 * 60;
/** the bar and the predictions to 4 decimals: at 2, a stock just under the bar shows the same number as the bar */
const r4 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '–' : `${x > 0 ? '+' : ''}${x.toFixed(4)}R`);
const btn = 'rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-40';
const lakh = (x: number) => `₹${(x / 100_000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} lakh`;
const crore = (x: number) => `₹${Math.round(x / 1e7).toLocaleString('en-IN')} cr`;
const VERSION_LABEL: Record<Version, string> = { narrow: 'Iteration 10 · narrow', wide: 'Iteration 15 · wide', w: 'Iteration 26 · TP2' };
const VERSION_DESC: Record<Version, string> = {
  narrow: '₹250–340 stocks · first 2 a day · sized by risk',
  wide: '₹250–1000 stocks (no ETFs) · ₹100 crore+ a day · first 3 a day · market gate · sized by position',
  w: '₹250–1000 stocks (no ETFs) · only the day\'s best 50 (ranked at 09:25 from daily facts and the open) · first 2 or 4 a day · target 2R · sized by risk',
};

export default function AlgoLivePage() {
  const { token, serverNote } = useAuth();
  const tokenRef = useRef(token); tokenRef.current = token;
  const api = useCallback(async (path: string, body?: unknown) => {
    const r = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'x-dhan-token': tokenRef.current ?? '' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message ?? j.error ?? `HTTP ${r.status}`);
    return j;
  }, []);
  const [snap, setSnap] = useState<Snap | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState('');
  const [now, setNow] = useState(Date.now());
  const [positions, setPositions] = useState<Pos[] | null>(null);
  /** stops / targets the exchange rejected today, as trading-scaler tells it */
  const [alerts, setAlerts] = useState<{ at: number; msg: string }[]>([]);
  const [scalerMsg, setScalerMsg] = useState('');
  const [killOn, setKillOn] = useState(false);
  const [killMsg, setKillMsg] = useState('');
  const [copied, setCopied] = useState(false);
  // a close picked by hand stays on screen only until a newer close is decided: then the newest shows again
  const [view, setView] = useState<{ slot: number; latest: number } | null>(null);
  const running = useRef(new Set<number>());
  const lastTry = useRef(new Map<number, number>());
  const squaredOff = useRef(false);

  const refresh = useCallback(async (fresh = false) => { try { setSnap(await api(`/api/algo-live/state${fresh ? '?fresh=1' : ''}`)); } catch (e) { setErr((e as Error).message); } }, [api]);

  // the live-feed engine on the server: handed the Dhan token now and every 30 s (it keeps it in memory only)
  const [engine, setEngine] = useState<Engine | null>(null);
  const [refused, setRefused] = useState(false); // Dhan no longer takes this page's token
  useEffect(() => {
    if (!token) return;
    const hello = () => api('/api/algo-live/engine', {}).then((j) => { setEngine({ ...j.engine, live: j.live }); setRefused(!!j.refused); }).catch(() => undefined);
    hello();
    const t = setInterval(hello, 30_000);
    return () => clearInterval(t);
  }, [api, token]);
  const eng = snap?.engine ?? engine;

  // this month's model: started from here (the "Algo Live model" GitHub workflow), its run followed until it finishes
  const [mrun, setMrun] = useState<ModelRun | null | undefined>(undefined);
  const [mmsg, setMmsg] = useState('');
  const [mstart, setMstart] = useState(0); // when it was started from here (0 = not)
  const readModelRun = useCallback(async () => {
    try { const j = await api('/api/algo-live/model'); setMrun(j.run); return j.run as ModelRun | null; }
    catch (e) { setMmsg((e as Error).message); return undefined; }
  }, [api]);
  useEffect(() => { readModelRun(); }, [readModelRun]);
  const following = mstart > 0 || (!!mrun && mrun.status !== 'completed');
  useEffect(() => {
    if (!following) return;
    const t = setInterval(async () => {
      const r = await readModelRun();
      if (r && r.status === 'completed' && (!mstart || r.createdAt >= mstart - 60_000)) {
        setMstart(0);
        if (r.conclusion === 'success') refresh(true);
      }
    }, 15_000);
    return () => clearInterval(t);
  }, [following, mstart, readModelRun, refresh]);
  // which month to make it for: this month, or next month once this month's last session is over
  const [mfor, setMfor] = useState<'current' | 'next'>('current');
  const makeModel = async () => {
    const mm = modelMonths(Date.now()), month = mfor === 'next' ? mm.next : mm.current;
    if (mfor === 'next' && !mm.nextAllowed) { setMmsg(`${mon(mm.next)}'s model can be made once this month's last session is over (after 15:30 on its last weekday).`); return; }
    if (snap?.model && snap.model.month === month && !window.confirm(`${mon(month)} already has its model. Make it again?`)) return;
    setMmsg(''); setBusy('model');
    try { await api('/api/algo-live/model', { month }); setMstart(Date.now()); setMmsg(`Started on GitHub for ${mon(month)}: it takes a few minutes. You can leave this page.`); }
    catch (e) { setMmsg((e as Error).message); }
    finally { setBusy(''); }
  };
  useEffect(() => { refresh(); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [refresh]);

  const st = snap?.state, model = snap?.model;
  const today = ist(now);
  const mm = modelMonths(now);
  const stale = !!snap && snap.date !== today.date;
  useEffect(() => { if (stale) refresh(); }, [stale, refresh]);

  const makeList = async () => {
    setBusy('list'); setErr('');
    try {
      setProgress('Reading every NSE equity…');
      const a = await api('/api/algo-live/list', { phase: 'scan' });
      let from = 0;
      for (;;) {
        setProgress(`Checking daily candles: ${from} of ${a.candidates}`);
        const r = await api('/api/algo-live/list', { phase: 'screen', from, n: 25 });
        from = r.next;
        if (r.done) break;
      }
      setProgress('');
      await refresh();
    } catch (e) { setErr((e as Error).message); setProgress(''); } finally { setBusy(''); }
  };

  const runTick = useCallback(async (k: number) => {
    if (running.current.has(k)) return;
    running.current.add(k);
    lastTry.current.set(k, Date.now());
    setBusy(`tick${k}`);
    try { await api('/api/algo-live/tick', { slot: k }); }
    catch (e) { setErr(`${hhmm(k)}: ${(e as Error).message}`); running.current.delete(k); }
    finally { setBusy(''); refresh(); }
  }, [api, refresh]);

  // the closes run themselves while this page is open: each one AFTER seconds after it, never later than LATEST
  useEffect(() => {
    if (!st || !model || !token || stale || !st.list.length) return;
    if ((st.version ?? 'narrow') !== (snap?.settings?.version ?? 'narrow')) return; // a list made for the other model: make it again first
    // the engine decides the closes (within a second); the page only steps in when it is not live, and then 20 s late
    // so a close the engine is still finishing is not fetched twice (the server decides a close once either way)
    const engineOn = !!(snap?.engine?.live || engine?.live);
    for (const k of SLOTS) {
      if (engineOn) break;
      const at = (555 + k) * 60 + AFTER;
      // a failed close is tried again every 20 s for 4 minutes: after MAX_LATE_S it only shows what it would have picked
      if (today.sec >= at && today.sec < at + LATEST && !st.ticks[String(k)] && !running.current.has(k) && Date.now() - (lastTry.current.get(k) ?? 0) > 20_000) { runTick(k); break; }
    }
  }, [today.sec, st, model, token, stale, runTick, snap?.settings?.version, snap?.engine?.live, engine?.live]);

  const risk = snap?.settings?.riskInr ?? 300;
  const [riskDraft, setRiskDraft] = useState('');
  const version: Version = snap?.settings?.version ?? 'narrow';
  const wide = version === 'wide', tp2 = version === 'w';
  const position = snap?.settings?.positionInr ?? 150_000;
  const [posDraft, setPosDraft] = useState('');
  const listVersion: Version = st?.version ?? 'narrow';
  const otherList = !!st?.list.length && listVersion !== version;
  const control = async (b: Record<string, unknown>) => { try { await api('/api/algo-live/control', b); await refresh(); } catch (e) { setErr((e as Error).message); } };
  const tp2Cap = snap?.settings?.tp2Cap ?? 2;
  const switchCap = async (c: number) => {
    if (c === tp2Cap) return;
    if (!model?.caps?.[String(c)]) { setErr(`This month's TP2 model has no bar for ${c} a day: press Make the model (TP2) again first.`); return; }
    const ok = window.confirm(`Switch TP2 to ${c} trades a day?\n\n${c === 4 ? 'Iteration 28: up to 4 trades a day (about twice the R a month in the backtest, deeper drops: 16R vs 11R). trading-scaler must allow 4 orders a day (BOT_MAX_PER_DAY=4), and 4 positions can be open at once: check your capital covers them.' : 'Iteration 26: up to 2 trades a day.'}\n\nThe bar changes to the one chosen for ${c} a day. It cannot be switched once a trade was sent today.`);
    if (ok) await control({ tp2Cap: c });
  };
  const switchTo = async (v: Version) => {
    if (v === version) return;
    const line = snap?.versions?.[v];
    const ok = window.confirm(`Switch Algo Live to ${VERSION_LABEL[v]}?\n\n${VERSION_DESC[v]}\n\n${line ? `Its model: ${mon(line.month)}${line.standAside ? ', standing aside' : ''}.` : 'It has no model yet: make it first.'}\n\nThis disarms the page; make the day list again before trading.${v === 'wide' ? '\n\ntrading-scaler must allow 3 orders a day and your position size (BOT_MAX_PER_DAY, BOT_MAX_NOTIONAL).' : ''}`);
    if (ok) { await control({ version: v }); setMrun(undefined); readModelRun(); }
  };
  const scalerCall = useCallback(async (action: 'ping' | 'status' | 'squareoff') => {
    setBusy(action); setErr('');
    try {
      const r = await api('/api/algo-live/scaler', { action });
      if (action === 'ping') setScalerMsg(`trading-scaler is up (its clock ${clock(r.now)}, at most ${r.maxPerDay} orders a day${r.ip ? `, IP ${r.ip}` : ''})${(model?.rules.cap ?? 0) > r.maxPerDay ? ` · it allows fewer than the model's ${model!.rules.cap} a day: set BOT_MAX_PER_DAY=${model!.rules.cap} on the Trade Assistant machine` : ''}`);
      else { setPositions(r.status.positions); setAlerts(r.status.alerts ?? []); setScalerMsg(action === 'squareoff' ? `Square-off: ${r.squareOff?.done?.join(', ') || 'nothing open'}${r.squareOff?.errors?.length ? ` · ${r.squareOff.errors.join('; ')}` : ''}` : `Read at ${clock(Date.now())}${r.fills ? ` · ${r.fills}` : ''}`); }
      await refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  }, [api, refresh, model]);

  // an order's missing stop and / or target, at this order's levels (trading-scaler places it as a linked pair)
  const pushExits = async (o: Order, which: 'sl' | 'tp') => {
    // the order carries its Dhan id; older saved orders may not: then the day list has it
    const securityId = o.securityId ?? st?.list.find((x) => x.symbol === o.symbol)?.securityId;
    if (!securityId) { setErr(`${o.symbol}: its Dhan id is not known`); return; }
    setBusy(`exits:${which}:${o.correlationId}`); setErr('');
    try {
      const r = await api('/api/chart/trade', { action: 'addstop', which, securityId, symbol: o.symbol, correlationId: o.correlationId });
      setScalerMsg(`${o.symbol}: ${r.done?.length ? `placed ${r.done.join(', ')}` : 'nothing placed'}${r.errors?.length ? ` · ${r.errors.join('; ')}` : ''}`);
      await scalerCall('status');
    } catch (e) { setErr(`${o.symbol}: ${(e as Error).message}`); } finally { setBusy(''); }
  };

  // Dhan's kill switch, as Dhan reports it (an older trading-scaler does not know the call: then it just stays unknown)
  useEffect(() => { if (token) api('/api/algo-live/scaler', { action: 'killstatus' }).then((r) => setKillOn(!!r.on)).catch(() => undefined); }, [api, token]);
  const killSwitch = async () => {
    if (!confirm('Disarm and turn on Dhan\'s kill switch?\n\nNo order can go through on your Dhan account for the rest of today, including ones you place by hand.\n\nDhan only allows this with no open position and no pending order.')) return;
    setBusy('kill'); setErr(''); setKillMsg('');
    try {
      const r = await api('/api/algo-live/scaler', { action: 'killswitch' });
      setKillOn(!!r.on);
      setKillMsg(r.on ? '' : `Disarmed, but the kill switch is NOT on${r.why ? `: ${r.why}` : ''}. If a trade is open, close it and try again.`);
      await refresh();
    } catch (e) { setErr((e as Error).message); setKillMsg('Could not confirm the kill switch: check it in Dhan.'); await refresh(); } finally { setBusy(''); }
  };

  // the orders' fate from Dhan every 2 minutes while anything is open; a backup square-off at 15:08, before Dhan's own (charged) square-off at 15:10
  const open = (st?.orders ?? []).some((o) => !['REJECTED', 'ERROR', 'CANCELLED', 'CLOSED', 'NOT_SENT'].includes(o.status));
  useEffect(() => {
    if (!open || !token || stale) return;
    if (today.sec % 120 === 0 && today.sec > 9 * 3600 + 35 * 60 && today.sec < 15 * 3600 + 31 * 60) scalerCall('status');
    if (!squaredOff.current && today.sec >= 15 * 3600 + 8 * 60 && today.sec < 15 * 3600 + 10 * 60) { squaredOff.current = true; scalerCall('squareoff'); }
  }, [today.sec, open, token, stale, scalerCall]);

  const latest = Math.max(-1, ...Object.keys(st?.ticks ?? {}).map(Number));
  const shown = view && view.latest === latest && st?.ticks[String(view.slot)] ? view.slot : latest;
  const tick = st?.ticks[String(shown)];
  const shortlist = st?.ticks['10'];
  // a ticker opens Charts in a new tab, with what Algo Live saw that day
  const chartHref = (sym: string) => { const sid = st?.list.find((x) => x.symbol === sym)?.securityId; return `/chart?symbol=${encodeURIComponent(sym)}&algo=${st?.date ?? today.date}${sid ? `&sid=${sid}` : ''}`; };
  const vetoed = new Set(st?.vetoes ?? []);
  const nextSlot = SLOTS.find((k) => today.sec < (555 + k) * 60 + AFTER);
  // the list for the Order Book: TP2's best 50 once ranked (09:25), else the day list's 50 busiest
  const best50 = tp2 && st?.dayList?.length ? st.dayList.filter((x) => x.inList).sort((a, b) => a.rank! - b.rank!).map((x) => x.symbol) : null;
  const recordSyms = tp2 ? best50 ?? [] : snap?.record ?? [];
  const recordText = recordSyms.join(',');
  // "Record in Order Book": an open Order Book tab takes the list (and starts recording); with none open, a new tab does
  const heard = useRef(new Map<string, { at: number; recording: boolean; stocks?: number }>());
  const [obMsg, setObMsg] = useState('');
  const chRef = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    let ch: BroadcastChannel | null = null;
    try { ch = new BroadcastChannel(RECORD_CHANNEL); } catch { return; }
    chRef.current = ch;
    ch.onmessage = (e: MessageEvent<RecordMsg>) => {
      const m = e.data;
      if (m?.type === 'here') heard.current.set(m.tab, { at: m.at, recording: m.recording, stocks: m.stocks });
      if (m?.type === 'ack') setObMsg(m.message);
    };
    return () => { ch?.close(); chRef.current = null; };
  }, []);
  // "Start live recording": the Live page captures your trades into the sheet (lib/book/recordCmd.ts)
  const liveHeard = useRef(new Map<string, { at: number; recording: boolean }>());
  const liveCh = useRef<BroadcastChannel | null>(null);
  const [liveMsg, setLiveMsg] = useState('');
  useEffect(() => {
    let ch: BroadcastChannel | null = null;
    try { ch = new BroadcastChannel(LIVE_CHANNEL); } catch { return; }
    liveCh.current = ch;
    ch.onmessage = (e: MessageEvent<LiveMsg>) => {
      const m = e.data;
      if (m?.type === 'here') liveHeard.current.set(m.tab, { at: m.at, recording: m.running });
      if (m?.type === 'ack') setLiveMsg(m.message);
    };
    return () => { ch?.close(); liveCh.current = null; };
  }, []);
  const startLiveRecording = async () => {
    setLiveMsg('Looking for an open Live tab…');
    const to = await findTab(liveCh.current, liveHeard.current);
    if (to && liveHeard.current.get(to)?.recording) { window.alert('Live recording is already running. Nothing was changed.'); setLiveMsg('Live recording is already running.'); return; }
    if (to && liveCh.current) {
      setLiveMsg('Sending to the open Live tab…');
      liveCh.current.postMessage({ type: 'start', id: Math.random().toString(36).slice(2), to } satisfies LiveMsg);
    } else {
      window.open(LIVE_URL, '_blank');
      setLiveMsg('Opened the Live page in a new tab: it clears yesterday\'s logs and starts recording once it has loaded (keep that tab open).');
    }
  };
  // (TP2) at 09:25, when the best 50 are ranked, they go to the open Order Book tab by themselves (once a day, from this page):
  // replacing the morning list is the point, so no question; with no Order Book tab open a new one cannot be opened without
  // a click (browsers block it), so the page says so and the button does it.
  // (22 Dec 2026) It never once happened: the Order Book tab, in the background since the morning, was only heard from
  // about once a minute (Chrome slows background timers), so it looked closed and this gave up after 6 s for the day. Now
  // it asks (findTab) and keeps asking every 10 s until 10:55 or it is done, and only marks the day done on the tab's yes.
  const best50Key = best50?.join(',') ?? '';
  const today0 = st?.date ?? '';
  useEffect(() => {
    if (!tp2 || !best50Key || !today0) return;
    const flag = `algoLive.autoRecord.${today0}`;
    try { if (localStorage.getItem(flag) === best50Key) return; } catch { /* no storage: may send again on reload, harmless */ }
    let stop = false, busy = false, told = false;
    const until = Date.parse(`${today0}T10:55:00+05:30`);
    const attempt = async () => {
      if (stop || busy) return;
      busy = true;
      try {
        // (23 Dec 2026) the server job records the Order Book and switches it to the best 50 itself: nothing to send
        const a = await api('/api/automation').catch(() => null) as { workerAlive?: boolean; switches?: { orderBook?: boolean } } | null;
        if (a?.workerAlive && a.switches?.orderBook) { stop = true; setObMsg('The server records the Order Book and switches it to TP2\'s best 50 by itself.'); return; }
        const to = await findTab(chRef.current, heard.current);
        if (stop) return;
        if (!to || !chRef.current) {
          if (!told) { told = true; setObMsg('TP2\'s best 50 are ready, but no Order Book tab answered: open it (or press Record in Order Book). Still trying every 10 s.'); }
          return;
        }
        const msgId = Math.random().toString(36).slice(2);
        // done only when that tab says it took the list
        const ok = await new Promise<boolean>((res) => {
          const ch = chRef.current!;
          const t = setTimeout(() => { ch.removeEventListener('message', on); res(false); }, 15_000);
          function on(e: MessageEvent<RecordMsg>) { if (e.data?.type === 'ack' && e.data.id === msgId) { clearTimeout(t); ch.removeEventListener('message', on); res(e.data.ok); } }
          ch.addEventListener('message', on);
          ch.postMessage({ type: 'record', id: msgId, to, symbols: best50Key.split(',') } satisfies RecordMsg);
        });
        if (stop) return;
        if (ok) {
          stop = true;
          try { localStorage.setItem(flag, best50Key); } catch { /* ignore */ }
          setObMsg(`${clock(Date.now())}: TP2's best 50 sent to the Order Book by themselves (its list replaced, recording).`);
        }
        // not ok: the tab's own answer is shown (token missing, another tab recording…) and the next try is in 10 s
      } finally { busy = false; }
    };
    void attempt();
    const id = setInterval(() => { if (Date.now() > until) { stop = true; clearInterval(id); } else void attempt(); }, 10_000);
    return () => { stop = true; clearInterval(id); };
  }, [tp2, best50Key, today0, api]);
  const recordBox = (
    <>
      <div className="flex items-start gap-2">
        <textarea readOnly value={recordText} className="h-20 flex-1 rounded-lg border border-line bg-brand-bg p-2 font-mono text-[11px]" />
        <div className="flex flex-col gap-1.5">
          <button className={btn} onClick={async () => { await navigator.clipboard.writeText(recordText); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied' : 'Copy'}</button>
          <button className={`${btn} border-brand-accent text-brand-accent`} disabled={!recordSyms.length} onClick={() => recordInOrderBook()}>Record in Order Book</button>
        </div>
      </div>
      {obMsg && <p className="text-[11px] text-ink-2">{obMsg}</p>}
    </>
  );
  const recordInOrderBook = async () => {
    if (!recordSyms.length) return;
    setObMsg('Looking for an open Order Book tab…');
    const to = await findTab(chRef.current, heard.current);
    const h = to ? heard.current.get(to) : undefined;
    // already recording: never replaced without asking
    if (h?.recording && !window.confirm(`Order Book is already recording${h.stocks ? ` ${h.stocks} stocks` : ''}.\n\nOK replaces its list with these ${recordSyms.length} and keeps recording; Cancel leaves it as it is.`)) { setObMsg('Order Book is already recording: left as it is.'); return; }
    if (to && chRef.current) {
      setObMsg('Sending to the open Order Book tab…');
      chRef.current.postMessage({ type: 'record', id: Math.random().toString(36).slice(2), to, symbols: recordSyms } satisfies RecordMsg);
    } else {
      window.open(recordUrl(recordSyms), '_blank');
      setObMsg('Opened Order Book in a new tab: it replaces the list and starts recording once it has loaded (keep that tab open).');
    }
  };

  return (
    <div className="min-h-screen bg-brand-bg text-ink font-sans pb-24">
      <DangerOverlay api={api} token={token} />
      <div className="page-shell pt-6 space-y-4">
        <header className="border-b border-line pb-3">
          <h1 className="text-2xl font-black tracking-tighter">Algo Live</h1>
          <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-ink-3">F · short · 09:35–10:55 · first {model?.rules.cap ?? (wide ? 3 : 2)} a day · {tp2 ? 'the day\'s best 50 · stop ½ the usual daily range, target 1× (2R)' : 'stop and target ½ the usual daily range'} · {wide ? `${lakh(position)} positions · ₹100 cr+ a day · market gate` : `₹${risk} risk`} · out by 15:09</p>
        </header>
        {err && <p className="rounded-lg border border-data-red/50 bg-data-red/10 px-3 py-2 text-xs text-data-red-text">{err}</p>}
        {!token && <p className="text-xs text-brand-accent">{serverNote || 'No Dhan login yet.'} If it stays like this, use the backup login on the Dhan login tab.</p>}
        <AutomationSwitches api={api} />
        {!snap && !err && <p className="flex items-center gap-2 text-xs text-ink-3"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>}
        {snap && (
          <>
            <Card title="Which iteration" sub="Each has its own model, made at the start of the month. Switch only before the day's first trade: the page disarms and the day list must be made again.">
              <div className="grid gap-2 sm:grid-cols-3">
                {(['narrow', 'wide', 'w'] as Version[]).map((v) => {
                  const line = snap.versions?.[v];
                  return (
                    <button key={v} disabled={!!busy || v === version} onClick={() => switchTo(v)}
                      className={`rounded-xl border-2 px-3 py-2 text-left disabled:cursor-default ${v === version ? 'border-data-green bg-data-green/10' : 'border-line hover:border-line-strong'}`}>
                      <p className="text-sm font-black">{VERSION_LABEL[v]}{v === version ? ' · trading' : ''}</p>
                      <p className="text-[11px] text-ink-2">{VERSION_DESC[v]}</p>
                      <p className="mt-0.5 text-[11px] text-ink-3">{line ? `Model for ${mon(line.month)} · ${line.standAside ? 'standing aside' : `bar ${r4(line.threshold)}, ${line.valTrades} trades on the 3 months before at ${rr(line.valR)}`}` : 'No model yet'}</p>
                    </button>
                  );
                })}
              </div>
              {tp2 && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold">TP2 trades a day:</span>
                  {[2, 4].map((c) => {
                    const cc = model?.caps?.[String(c)];
                    return (
                      <button key={c} disabled={!!busy || c === tp2Cap} onClick={() => switchCap(c)}
                        className={`rounded-lg border-2 px-3 py-1.5 text-left disabled:cursor-default ${c === tp2Cap ? 'border-data-green bg-data-green/10' : 'border-line hover:border-line-strong'}`}>
                        <b>{c} a day</b> <span className="text-ink-3">({c === 4 ? 'iteration 28' : 'iteration 26'}){cc ? ` · bar ${cc.standAside ? 'stand aside' : r4(cc.threshold)}, ${cc.valTrades} trades on the 3 months before at ${rr(cc.valR)}` : model ? ' · this month\'s model has no bar for it: make the model again' : ''}</span>
                      </button>
                    );
                  })}
                  <span className="text-ink-3">The same trees; each has its own bar. 4 a day needs trading-scaler&apos;s BOT_MAX_PER_DAY at 4.</span>
                </div>
              )}
            </Card>

            <Card title="The model" sub={model ? `Trades ${mon(model.month)} · learned from ${mon(model.train[0])}–${mon(model.train[1])} · bar set on ${mon(model.val[0])}–${mon(model.val[1])} · ${model.trees} trees · made ${new Date(model.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}` : 'No live model yet: press Make this month\'s model below.'}>
              {model?.active && (
                <div className="mb-2 rounded-lg border border-data-green/40 bg-data-green/10 px-3 py-2">
                  <p className="text-sm"><b>Active iteration: {model.active.iteration ?? '?'}</b> · {model.active.name}</p>
                  <p className="mt-0.5 text-[11px] text-ink-2">
                    Trained on the data of the {wide ? 'Algo Lab' : 'backtest'} run of {model.active.runAt ?? 'an unknown date'}{model.active.dataTo ? ` (data to ${new Date(`${model.active.dataTo}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })})` : ''}.{' '}
                    {model.active.runId && <a className="underline" href={`/algo?run=${encodeURIComponent(model.active.runId)}`}>See it in Algo Lab</a>}
                  </p>
                </div>
              )}
              {model && (
                <p className="text-sm">
                  {model.standAside ? <b className="text-brand-accent">Standing aside this month: no bar made money on the 3 months before.</b>
                    : <>Bar <b className="font-mono">{r4(model.threshold)}</b> predicted (a stock must be above it) · on the 3 months before: {model.valTrades} trades in {model.valDays} days, <b className="font-mono">{rr(model.valR)}</b> a trade.</>}
                  {model.month > today.date.slice(0, 7) && <b className="block text-data-green">Ready for {mon(model.month)}: it starts trading on that month&apos;s first session.</b>}
                  {model.month < today.date.slice(0, 7) && <b className="block text-data-red-text">This model is for {mon(model.month)}: {wide ? 'run Algo Lab (it builds the dataset)' : 're-run the backtest on My Setups'}, then press Make this month&apos;s model below.</b>}
                </p>
              )}
              <div className="mt-2 rounded-lg border border-line px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button className={`${btn} ${!model || model.month < today.date.slice(0, 7) ? 'border-brand-accent bg-brand-accent/15 text-brand-accent' : ''}`}
                    disabled={!!busy || following || mrun === undefined} onClick={makeModel}>
                    {busy === 'model' ? 'Starting…' : following ? 'Making the model…' : 'Make the model for'}
                  </button>
                  <select className="rounded-lg border border-line bg-transparent px-2 py-1.5 text-xs font-bold" value={mfor} disabled={!!busy || following}
                    onChange={(e) => setMfor(e.target.value as 'current' | 'next')}>
                    <option value="current">{mon(mm.current)} (this month)</option>
                    <option value="next" disabled={!mm.nextAllowed}>{mon(mm.next)} (next month{mm.nextAllowed ? '' : ': after 15:30 on this month\'s last weekday'})</option>
                  </select>
                  {following && <Loader2 className="h-4 w-4 animate-spin text-ink-3" />}
                </div>
                <p className="mt-1 text-[11px] text-ink-3">
                  {tp2
                    ? <>Trains the chosen month&apos;s TP2 models (the trades and the day list) from the latest backtest&apos;s TP2 dataset (press Re-run on My Setups first, once a month: after 15:30 on the month&apos;s last day, so the whole month is in; the backtest now builds TP2&apos;s dataset too, about an hour more, kept 7 days). Takes 30–60 minutes on GitHub.</>
                    : wide
                    ? <>Trains the chosen month&apos;s iteration 15 model from the latest Algo Lab dataset (press Run on Algo Lab first, once a month, outside 08:40–11:15; the dataset is kept 7 days). Takes 20–60 minutes on GitHub.</>
                    : <>Trains the chosen month&apos;s model from the latest finished backtest (press Re-run on My Setups first, once a month: after 15:30 on the month&apos;s last day, so the whole month is in). Takes a few minutes on GitHub.</>}
                </p>
                {mrun && (
                  <p className="mt-1 text-[11px]">
                    {mrun.status !== 'completed' ? <span className="text-ink-2">Running on GitHub since {clock(mrun.createdAt)}…</span>
                      : mrun.conclusion === 'success' ? <span className="text-data-green">Last run done {new Date(mrun.updatedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })}.</span>
                        : <span className="text-data-red-text">Last run {mrun.conclusion ?? 'stopped'} ({new Date(mrun.updatedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })}): the old model stays.</span>}
                    {' '}<a className="underline text-ink-3" href={mrun.url} target="_blank" rel="noreferrer">See it on GitHub</a>
                  </p>
                )}
                {mmsg && <p className="mt-1 text-[11px] text-ink-2">{mmsg}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button className={btn} disabled={!token || !!busy} onClick={() => scalerCall('ping')}>Check trading-scaler</button>
                {!snap.scaler && <span className="text-[11px] text-data-red-text">TRADING_SCALER_URL / TE_SHARED_SECRET are not set on Vercel.</span>}
                {scalerMsg && <span className="text-[11px] text-ink-2">{scalerMsg}</span>}
              </div>
              {eng && (
                <p className="mt-2 text-[11px] text-ink-2">
                  <span className={eng.live ? 'font-bold text-data-green' : eng.state === 'error' ? 'font-bold text-data-red-text' : 'font-bold text-ink-3'}>
                    Live-feed engine: {eng.live ? (eng.feedUp ? 'live' : 'live, feed reconnecting') : eng.state}
                  </span>
                  {' · '}{eng.message}
                  {eng.live && <> · {eng.stocks} stocks · {eng.packets.toLocaleString('en-IN')} feed packets</>}
                  {eng.lastClose && <> · {hhmm(eng.lastClose.slot)} decided {(eng.lastClose.decidedMs / 1000).toFixed(2)} s after the close{eng.lastClose.restFetched ? ` (${eng.lastClose.restFetched} stocks needed Dhan's candles)` : ''}</>}
                  {eng.parity && <> · {eng.parity}</>}
                  {refused && <span className="text-data-red-text"> · Dhan no longer takes the login this page has: it picks up the server&apos;s new one within a minute</span>}
                  {!eng.live && <> · until it is live, this page runs each close itself (about a minute late)</>}
                </p>
              )}
            </Card>

            <Card title="1 · Day list" sub={tp2
              ? 'The stocks TP2 looks at: previous close ₹250–1000 (no ETFs) and 10-day average volume above 5 lakh shares (scaled to a ₹340 stock). At 09:25 they are ranked from their daily facts and today\'s open; only the best 50 may be traded. Make it between 08:30 and 09:10 (takes 5–15 minutes).'
              : wide
              ? 'The stocks iteration 15 looked at: previous close ₹250–1000 (no ETFs) and 10-day average volume above 5 lakh shares (scaled to a ₹340 stock). All are scored; only those trading ₹100 crore+ a day can be traded. Make it between 08:30 and 09:10 (takes 5–15 minutes).'
              : 'The stocks the backtest looked at: previous close ₹250–340 and 10-day average volume above 5 lakh shares. Make it any time before 09:15 (takes a minute or two).'} right={<button className={btn} disabled={!token || !!busy} onClick={makeList}>{busy === 'list' ? 'Working…' : st?.list.length ? 'Make it again' : 'Make the day list'}</button>}>
              {progress && <p className="flex items-center gap-2 text-xs text-ink-3"><Loader2 className="h-4 w-4 animate-spin" />{progress}</p>}
              {otherList && <p className="text-xs font-bold text-data-red-text">Today&apos;s list was made for {VERSION_LABEL[listVersion]}: make it again for {VERSION_LABEL[version]}.</p>}
              {wide && !otherList && !!st?.listAt && (
                st.gate && st.gate.move !== null
                  ? <p className={`text-xs ${st.gate.hot ? 'font-bold text-brand-accent' : 'text-ink-2'}`}>Market gate: the market&apos;s 20-day move is {st.gate.move.toFixed(2)}% ({st.gate.stocks} stocks){st.gate.bar !== null ? `, the top third of its last ${st.gate.history} days starts at ${st.gate.bar.toFixed(2)}%` : ''}. {st.gate.hot ? 'HOT: no trades today.' : 'Not hot: trading as usual.'}</p>
                  : <p className="text-xs font-bold text-brand-accent">Market gate unknown: no trades today. Make the list again once the wide model is in place.</p>
              )}
              {!!st?.list.length && (tp2
                ? <p className="text-xs text-ink-2">{st.list.length} stocks{st.listAt ? ` · made ${clock(st.listAt)}` : ' · still being made'}: all are prepared and ranked at 09:25. The best 50 (for the Order Book) show under 3 · The closes.</p>
                : <>
                  <p className="text-xs text-ink-2">{st.list.length} stocks{st.listAt ? ` · made ${clock(st.listAt)}` : ' · still being made'}{st.list.length > 50 ? ` · the 50 busiest below for the Order Book (all ${st.list.length} are scored)` : ''}. Record in Order Book replaces its list and starts recording.</p>
                  {recordBox}
                </>
              )}
            </Card>

            <Card title="2 · Armed?" sub={`Armed: at each close from 09:35 to 10:55 the picks are sent to Dhan by themselves (short, market order, stop and target with it). Not armed: they are only shown. At most ${model?.rules.cap ?? 2} trades a day; a vetoed stock is never traded.`}>
              <div className="flex flex-wrap items-center gap-2">
                <button disabled={killOn} onClick={() => control({ armed: !st?.armed })} className={`rounded-xl border-2 px-4 py-2 text-sm font-black disabled:opacity-50 ${st?.armed ? 'border-data-green bg-data-green/15 text-data-green' : 'border-line-strong text-ink-2'}`}>
                  {st?.armed ? 'ARMED · click to disarm' : 'NOT ARMED · click to arm'}
                </button>
                <button disabled={!token} onClick={startLiveRecording} title="Opens the Live page (or uses the one open), clears yesterday's logs and starts capturing your trades into the sheet. A running session is left alone."
                  className="rounded-xl border-2 border-brand-accent/60 px-4 py-2 text-sm font-black text-brand-accent disabled:opacity-50">
                  Start live recording
                </button>
                {tp2 && (
                  <button onClick={() => { window.open('/order-book', '_blank'); setObMsg('Order Book opened: keep that tab open; at 09:25 TP2\'s best 50 go there by themselves.'); }}
                    title="Only opens the Order Book tab. At 09:25 TP2's best 50 go to it by themselves: its list is replaced and recording starts."
                    className="rounded-xl border-2 border-brand-accent/60 px-4 py-2 text-sm font-black text-brand-accent">
                    Open Order Book
                  </button>
                )}
                {(st?.armed || killMsg) && !killOn && (
                  <button disabled={!token || !!busy} onClick={killSwitch} className="rounded-xl border-2 border-data-red/60 px-4 py-2 text-sm font-black text-data-red-text disabled:opacity-50">
                    {busy === 'kill' ? 'Working…' : st?.armed ? 'DISARM + KILL SWITCH · no trades today' : 'KILL SWITCH · no trades today'}
                  </button>
                )}
              </div>
              {liveMsg && <p className="text-[11px] text-ink-2">{liveMsg}</p>}
              {tp2 && !best50 && obMsg && <p className="text-[11px] text-ink-2">{obMsg}</p>}
              {killOn && <p className="text-xs font-bold text-data-red-text">Kill switch ON at Dhan: no order can go through on your account today.</p>}
              {killMsg && <p className="text-xs font-bold text-data-red-text">{killMsg}</p>}
              {wide ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span>Position a trade: <b className="font-mono">₹{position.toLocaleString('en-IN')}</b></span>
                <input type="number" min={25000} max={1000000} step={25000} value={posDraft} placeholder={String(position)} onChange={(e) => setPosDraft(e.target.value)}
                  className="w-28 rounded-lg border border-line bg-brand-bg px-2 py-1 font-mono" />
                <button className={btn} disabled={!posDraft || Number(posDraft) === position} onClick={async () => { await control({ positionInr: Number(posDraft) }); setPosDraft(''); }}>Set</button>
                <span className="text-[11px] text-ink-3">Rupees of stock a trade, kept from day to day and used from the next order. The stop is about 2.3% away, so {lakh(position)} ≈ ₹{(Math.round(position * 0.023 / 100) * 100).toLocaleString('en-IN')} risk a trade; 3 at once need about ₹{(Math.round(position * 3 / 5 / 1000) * 1000).toLocaleString('en-IN')} margin at 5x. Iteration 15 was judged at ₹10 lakh: start small and raise it only on real results. trading-scaler refuses a position above BOT_MAX_NOTIONAL (checked at the stop price) and more than BOT_MAX_PER_DAY orders: set them to about {lakh(Math.ceil(position * 1.06 / 10_000) * 10_000)} and 3.</span>
              </div>
              ) : (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span>Risk a trade: <b className="font-mono">₹{risk}</b></span>
                <input type="number" min={50} max={5000} step={50} value={riskDraft} placeholder={String(risk)} onChange={(e) => setRiskDraft(e.target.value)}
                  className="w-24 rounded-lg border border-line bg-brand-bg px-2 py-1 font-mono" />
                <button className={btn} disabled={!riskDraft || Number(riskDraft) === risk} onClick={async () => { await control({ riskInr: Number(riskDraft) }); setRiskDraft(''); }}>Set</button>
                <span className="text-[11px] text-ink-3">Kept from day to day; used from the next order (orders already sent keep their size). The stop is about 2.4% away, so ₹{risk} risk ≈ ₹{(Math.round(risk / 0.024 / 100) * 100).toLocaleString('en-IN')} of stock a trade. trading-scaler refuses any position above ₹75,000 (BOT_MAX_NOTIONAL), so above about ₹1,500 risk raise that too.</span>
              </div>
              )}
            </Card>

            <Card title="3 · The closes" sub={`Each runs ${AFTER} seconds after its 10-minute candle closes while this page is open (an order goes only within ${MAX_LATE_S} seconds of its close; later, its picks are shown and skipped). 09:25 is the shortlist to veto from.`}>
              <div className="flex flex-wrap gap-1.5">
                {SLOTS.map((k) => {
                  const t = st?.ticks[String(k)];
                  const due = today.sec >= (555 + k) * 60;
                  return (
                    <button key={k} onClick={() => (t ? setView(k === latest ? null : { slot: k, latest }) : due ? runTick(k) : undefined)} disabled={!t && (!due || !token || !st?.list.length || busy.startsWith('tick'))}
                      className={`rounded-full border px-2.5 py-1 font-mono text-[11px] ${t ? (t.picked.length ? 'border-data-green text-data-green' : 'border-line-strong text-ink-2') : k === nextSlot ? 'border-brand-accent text-brand-accent' : 'border-line text-ink-3'} ${shown === k ? 'ring-1 ring-brand-accent' : ''}`}>
                      {busy === `tick${k}` ? '…' : hhmm(k)}{k === 10 ? ' list' : ''}{t?.picked.length ? ` ✓${t.picked.length}` : ''}
                    </button>
                  );
                })}
              </div>
              {nextSlot !== undefined && <p className="text-[11px] text-ink-3">Next: {hhmm(nextSlot)} in {Math.max(0, (555 + nextSlot) * 60 + AFTER - today.sec)} s</p>}
              {tick && (
                <>
                  <p className="text-xs"><b>{hhmm(tick.slot)}</b> · {tick.note}{tick.missing.length ? ` · no data: ${tick.missing.join(', ')}` : ''}</p>
                  <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-xs"><thead><tr className="border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3">
                    <th className="px-2 py-1 text-left">Stock</th><th className="px-2 py-1 text-right">Predicted</th><th className="px-2 py-1 text-right">Price</th><th className="px-2 py-1 text-right">Usual range</th><th className="px-2 py-1 text-left">Bar</th><th className="px-2 py-1 text-left">Veto</th>
                  </tr></thead><tbody>
                    {tick.scored.filter((x, i) => x.above || i < 15 || tick.picked.includes(x.symbol)).map((x) => (
                      <tr key={x.symbol} className={`border-b border-line/60 font-mono ${tick.picked.includes(x.symbol) ? 'bg-data-green/10' : ''}`}>
                        <td className="px-2 py-1 font-sans font-bold"><a href={chartHref(x.symbol)} target="_blank" rel="noreferrer" title={`Open ${x.symbol} on Charts, with what Algo Live saw`} className="hover:text-brand-accent hover:underline">{x.symbol}</a></td>
                        <td className={`px-2 py-1 text-right ${x.above ? 'font-bold text-data-green' : ''}`}>{x.pred === null ? x.note : r4(x.pred)}{x.thin ? <span className="block font-sans text-[10px] text-ink-3">{x.turnover ? crore(x.turnover) : ''} a day: too thin to trade</span> : null}{x.pred !== null && x.listRank !== undefined ? <span className="block font-sans text-[10px] text-ink-3">{x.note ?? (x.listRank ? `list #${x.listRank}` : '')}</span> : null}</td>
                        <td className="px-2 py-1 text-right">{x.price?.toFixed(2) ?? '–'}</td>
                        <td className="px-2 py-1 text-right">{x.adr?.toFixed(2) ?? '–'}</td>
                        <td className="px-2 py-1">{x.above ? <b className="text-data-green">clears</b> : ''}{tick.picked.includes(x.symbol) ? ' · PICKED' : ''}</td>
                        <td className="px-2 py-1"><input type="checkbox" checked={vetoed.has(x.symbol)} onChange={(e) => control({ veto: x.symbol, on: e.target.checked })} /></td>
                      </tr>
                    ))}
                  </tbody></table></div>
                </>
              )}
              {!tick && shortlist === undefined && <p className="text-[11px] text-ink-3">Nothing scored yet today.</p>}
              {tp2 && !otherList && !!st?.listAt && (
                <div className="mt-2 space-y-1.5 rounded-lg border border-line px-3 py-2">
                  {best50
                    ? <p className="text-xs text-ink-2"><b>TP2&apos;s best {best50.length}</b>, ranked at {st.dayListAt ? clock(st.dayListAt) : '09:25'} from {st.dayList!.filter((x) => x.rank !== null).length} stocks: only these may trade today. With this page and an Order Book tab open they go to the Order Book by themselves; Record in Order Book does it by hand.</p>
                    : <p className="text-xs text-ink-3">TP2&apos;s best 50 are ranked at 09:25 (it needs today&apos;s open) and then go by themselves to an open Order Book tab (list replaced, recording): open it with Open Order Book under 2 · Armed?. Until then nothing may trade.</p>}
                  {best50 && recordBox}
                </div>
              )}
              {!!st?.vetoes.length && <p className="text-[11px] text-ink-2">Vetoed: {st.vetoes.map((v) => <button key={v} className="mr-1 underline" onClick={() => control({ veto: v, on: false })}>{v} ✕</button>)}</p>}
            </Card>

            <Card title="4 · Orders" sub="Sent through trading-scaler (the server Dhan allows to place orders). Dhan squares off anything still open at 15:10 (with a charge): this page closes it at 15:08 if it is open. trading-scaler's own square-off is at 15:15, too late." right={
              <div className="flex gap-2">
                <button className={btn} disabled={!token || !!busy} onClick={() => scalerCall('status')}>Refresh</button>
                <button className={`${btn} border-data-red/60 text-data-red-text`} disabled={!token || !!busy} onClick={() => { if (confirm('Close every position the bot opened today, now, at market?')) scalerCall('squareoff'); }}>Square off now</button>
              </div>}>
              {scalerMsg.startsWith('Read at') && <p className="text-[11px] text-ink-3">{scalerMsg}</p>}
              {alerts.length > 0 && (
                <ul role="alert" className="space-y-1 rounded-lg border border-data-red/60 bg-data-red/10 p-2 text-xs text-data-red-text">
                  {[...alerts].reverse().map((a) => <li key={`${a.at}${a.msg}`} className="break-words"><b>{clock(a.at)}</b> · {a.msg}</li>)}
                </ul>
              )}
              {(st?.orders ?? []).some((o) => ['part', 'missed'].includes(outcomeOf(o).kind)) && (
                <ul className="space-y-1 rounded-lg border border-line p-2 text-xs text-ink-2">
                  {st!.orders.map((o) => ({ o, x: outcomeOf(o) })).filter(({ x }) => x.kind === 'part' || x.kind === 'missed').map(({ o, x }) => <li key={o.correlationId} className="break-words"><b>{o.symbol}</b> · {hhmm(o.slot)} · {x.text}</li>)}
                </ul>
              )}
              {!st?.orders.length ? <p className="text-[11px] text-ink-3">No orders today.</p> : (
                <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-xs"><thead><tr className="border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3">
                  <th className="px-2 py-1 text-left">Stock</th><th className="px-2 py-1 text-left">At</th><th className="px-2 py-1 text-right">Filled / asked</th><th className="px-2 py-1 text-right">Close</th><th className="px-2 py-1 text-right">Fill price</th><th className="px-2 py-1 text-right">Stop</th><th className="px-2 py-1 text-right">Target</th><th className="px-2 py-1 text-right">90% at</th><th className="px-2 py-1 text-right">Move stop to</th><th className="px-2 py-1 text-left">Status</th><th className="px-2 py-1 text-left">SL / TP</th>
                </tr></thead><tbody>
                  {st.orders.map((o) => (
                    <tr key={o.correlationId} className="border-b border-line/60 font-mono">
                      <td className="px-2 py-1 font-sans font-bold"><a href={chartHref(o.symbol)} target="_blank" rel="noreferrer" className="hover:text-brand-accent hover:underline">{o.symbol}</a></td><td className="px-2 py-1">{hhmm(o.slot)}</td><td className="px-2 py-1 text-right">{outcomeOf(o).filled} / {o.qty}</td>
                      <td className="px-2 py-1 text-right">{o.price.toFixed(2)}</td><td className="px-2 py-1 text-right">{o.avgPrice ? o.avgPrice.toFixed(2) : '–'}</td>
                      <td className="px-2 py-1 text-right">{o.stop.toFixed(2)}</td><td className="px-2 py-1 text-right">{o.target.toFixed(2)}</td>
                      <td className="px-2 py-1 text-right">{snap?.levels?.[o.correlationId]?.at90.toFixed(2) ?? '–'}</td><td className="px-2 py-1 text-right">{snap?.levels?.[o.correlationId]?.moveStop.toFixed(2) ?? '–'}</td>
                      <td className="px-2 py-1">{outcomeOf(o).label}{o.error ? ` · ${o.error}` : ''}</td>
                      <td className="px-2 py-1 font-sans">{positions?.some((p) => p.symbol === o.symbol && p.netQty) ? (
                        <span className="flex gap-1">
                          <button className="rounded border border-data-red/50 px-2 py-0.5 text-[11px] text-data-red-text disabled:opacity-40" disabled={!token || !!busy} onClick={() => pushExits(o, 'sl')}
                            title={`Place this position's stop at ${o.stop.toFixed(2)} (stop-limit), if it has none; it and the target cancel each other`}>
                            {busy === `exits:sl:${o.correlationId}` ? 'Placing…' : 'Push SL'}
                          </button>
                          <button className="rounded border border-data-green/50 px-2 py-0.5 text-[11px] text-data-green disabled:opacity-40" disabled={!token || !!busy} onClick={() => pushExits(o, 'tp')}
                            title={`Place this position's target at ${o.target.toFixed(2)}, if it has none; it and the stop cancel each other`}>
                            {busy === `exits:tp:${o.correlationId}` ? 'Placing…' : 'Push TP'}
                          </button>
                        </span>
                      ) : <span className="text-ink-4">–</span>}</td>
                    </tr>
                  ))}
                </tbody></table></div>
              )}
              {positions && <p className="text-[11px] text-ink-2">Positions: {positions.length ? positions.map((p) => `${p.symbol} ${p.netQty} (₹${Math.round(p.realized + p.unrealized)})`).join(' · ') : 'none open'}</p>}
            </Card>

            <Card title="Log" sub="Today, newest first.">
              <ul className="max-h-64 space-y-0.5 overflow-y-auto font-mono text-[11px] text-ink-2">
                {[...(st?.log ?? [])].reverse().map((l, i) => <li key={i}>{clock(l.at)} · {l.msg}</li>)}
              </ul>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
