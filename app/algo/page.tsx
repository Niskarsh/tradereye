"use client";
import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Card, pct, rr } from '@/components/setups/parts';
import { Iter17Card, type Iter17 } from '@/components/algo/Iter17Card';
import { Iter18Card, type Iter18 } from '@/components/algo/Iter18Card';
import { RunIterationCard } from '@/components/algo/RunIterationCard';
import { iterLabel, iterName } from '@/lib/ml/iterNames';
import { Iter19Card, type Iter19 } from '@/components/algo/Iter19Card';
import { Iter20Card } from '@/components/algo/Iter20Card';
import type { Iter20 } from '@/lib/ml/iter20';
import { Iter21Card } from '@/components/algo/Iter21Card';
import type { Iter21 } from '@/lib/ml/iter21';
import { Iter22Card } from '@/components/algo/Iter22Card';
import type { Iter22 } from '@/lib/ml/iter22';
import { Iter23Card } from '@/components/algo/Iter23Card';
import type { Iter23 } from '@/lib/ml/iter23Result';
import { Iter24Card } from '@/components/algo/Iter24Card';
import type { Iter24 } from '@/lib/ml/iter24';
import { Iter25Card } from '@/components/algo/Iter25Card';
import type { Iter25 } from '@/lib/ml/iter25Result';
import { Iter26Card } from '@/components/algo/Iter26Card';
import { Iter27Card } from '@/components/algo/Iter27Card';
import { Iter28Card } from '@/components/algo/Iter28Card';
import { Iter29Card } from '@/components/algo/Iter29Card';
import { Iter31Card } from '@/components/algo/Iter31Card';
import type { Iter31 } from '@/lib/ml/iter31';
import type { Iter29 } from '@/lib/ml/iter29';
import type { Iter28 } from '@/lib/ml/iter28';
import type { Iter27 } from '@/lib/ml/iter27';
import type { Iter26 } from '@/lib/ml/iter26';
import type { WideBlock, WideCell, WideLiquid } from '@/lib/ml/wide';
import { exportFileName, mlToMarkdown, type ExportMl } from '@/lib/ml/exportMd';
import { relabelSized } from '@/lib/ml/sized';

/**
 * Algo Lab: walk-forward machine learning on every 10-min close of every stock in his price range
 * (scripts/ml_walkforward.py). Every trade shown was predicted by a model trained only on earlier months.
 * Each run is one iteration; the table at the top keeps every iteration so far, so luck from trying many things shows.
 */

interface WideLine { id: string; name: string; netR: number; t: number; n: number; sumR: number }
interface WideResult {
  outcome: 'better' | 'not-better' | 'incomplete'; message: string; rule: { netR: number; t: number; n: number };
  pick: WideLine | null; control: WideLine | null; narrowDraws: { shard: string; netR: number }[]; wideDraws: { shard: string; netR: number }[]; wideMean: number | null;
  checks: { floor: boolean; beatsNoise: boolean; moreTotalR: boolean; placeboClean: boolean };
  checkList?: { label: string; ok: boolean }[];
  grid?: WideCell[];
  pools?: Record<string, number>;
  goal?: { perMonth: number; positionForGoal: number | null; positionForHigh?: number | null; riskPerTrade?: number; tradesPerMonth: number; stopPct: number; position?: number } | null;
  blocks?: WideBlock[];
  liquidity?: WideLiquid[];
  standAside?: { twin: string; drop: boolean; message: string } | null;
}
interface S { n: number; hit: number; netR: number; gross: number; sumR: number; inr: number; t: number }
interface P extends S { monthsGreen: number; monthsTraded: number; monthsTotal: number }
interface Month extends S { month: string; thr: number | null; note: string; ic: number | null; exam: boolean; baseL: number; baseS: number }
interface Strat {
  id: string; name: string; kind: 'dir' | 'neutral'; desc: string;
  baseline: { long: number; short: number; longGross: number; shortGross: number };
  overall: P & { maxDrawdownR: number; inrPerMonth: number }; dev: P; exam: P & { pass?: boolean | null };
  ic: { mean: number | null; positive: number; months: number };
  daily?: { tradingDays: number; daysWithTrades: number; perTradedDay: number; maxPerDay: number; at0935: number; greenDays: number; worstDayR: number; bestDayR: number; worstWeekR: number; greenWeeks: number } | null;
  money?: Money | null;
  shadow?: P & { from?: string };
  costs?: { id: string; name: string; fill: number; overall: S; months: [number, number]; dev: S; devMonths: [number, number]; exam: S; examMonths: [number, number] }[];
  bySide: { long: S; short: S }; byHour: (S & { hour: string })[]; months: Month[];
  importance: { f: string; label: string; share: number }[];
  liked: { side: string; f: string; label: string; z: number; taken: number; all: number }[];
  recent: { day: string; sym: string; time: string; side: string; pred: number; net: number }[];
  oldFills?: S | null; minVol?: number | null;
  bands?: (S & { band: string; old: number })[] | null;
}
interface Ml {
  v: 1 | 2 | 3; iteration: number; changes: string[]; runId: string; code?: string | null; createdAt: number; period: { from: string; to: string }; examFrom: string;
  rows: number; stocks: number; days: number;
  setup: { trainMonths: number; valMonths: number; examMonths: number; maxPerDay: number; maxPerSide: number; riskInr: number; neutralTimes: string[]; neutralK: number };
  baselineTight: { long: number; short: number };
  best: string; strategies: Strat[];
  locked?: string;
  untouched?: Untouched | Untouched[] | null;
  shadowFrom?: string;
  confirm?: Confirmed[];
  noise?: { strategy: string; draws: { draw: string; n: number; netR: number; t: number; devNetR: number; devT: number; devGreen: [number, number] }[]; devMin: number; devMax: number; devMean: number };
  management?: Mgmt[]; managementError?: string;
  noiseAll?: Noise[];
  wide?: WideResult;
  iter17?: Iter17;
  iter18?: Iter18;
  iter19?: Iter19;
  iter20?: Iter20;
  iter21?: Iter21;
  iter22?: Iter22;
  iter23?: Iter23;
  iter24?: Iter24;
  iter25?: Iter25;
  iter26?: Iter26;
  iter27?: Iter27;
  iter28?: Iter28;
  iter29?: Iter29;
  iter31?: Iter31;
  narrowStocks?: number;
  volChoice?: { id: string | null; name: string | null; rule: { netR: number; t: number; n: number }; order: string[]; tried: { id: string; name: string; netR: number; t: number; n: number; perMonth?: number | null; ok: boolean }[] } | null;
  capChoice?: { id: string | null; name: string | null; rule: { netR: number; t: number }; order: string[]; tried: { id: string; name: string; netR: number; t: number; n: number; ok: boolean }[] } | null;
}
interface Noise { strategy: string; draws: { draw: string; devNetR: number; devT: number }[]; devMin: number; devMax: number; devMean: number }

/** iteration 10: F's versions side by side (same models, different daily caps / entry window), the rule fixed in advance, and the placebo */
function CapCard({ ml }: { ml: Ml }) {
  const order = ['shortNear', 'f1055', 'fCap3', 'fCap2', 'fStrict'];
  const rows = order.map((id) => ml.strategies.find((x) => x.id === id)).filter((x): x is Strat => !!x);
  if (rows.length < 3) return null;
  const un = Array.isArray(ml.untouched) ? ml.untouched : ml.untouched ? [ml.untouched] : [];
  const pb = ml.strategies.find((x) => x.id === 'placebo');
  const c = ml.capChoice;
  const inr = (x: number) => `${x < 0 ? '−' : '+'}₹${Math.abs(Math.round(x)).toLocaleString('en-IN')}`;
  return (
    <Card title="How many trades a day?" sub="The same models and the same predictions; only which trades are taken differs (all but the first stop new entries at 10:55). Decide months, after costs, at ₹300 risk.">
      <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-xs"><thead><tr className={HEAD}>
        <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Trades / month</th><th className={TH}>Per day (max)</th><th className={TH}>R / trade</th><th className={TH}>t</th><th className={TH}>Months green</th>
        <th className={TH}>Worst day</th><th className={TH}>Worst week</th><th className={TH}>Deepest run</th><th className={TH}>₹ / month</th><th className={TH}>Capital</th><th className={TH}>% / month</th><th className={TH}>5 draws</th><th className={TH}>Untouched</th><th className={TH}>Exam</th>
      </tr></thead><tbody>
        {rows.map((s) => {
          const nz = ml.noiseAll?.find((x) => x.strategy === s.id), u = un.find((x) => x.id === s.id), m = s.money, d = s.daily;
          return (
            <tr key={s.id} className={`border-b border-line/60 font-mono tabular-nums ${c?.id === s.id ? 'bg-data-green/10' : ''}`}>
              <td className="px-2 py-1.5 font-sans">{s.name}</td>
              <td className={TH}>{m ? m.tradesPerMonth : '–'}</td><td className={TH}>{d ? `${d.perTradedDay} (${d.maxPerDay})` : '–'}</td>
              <td className={`${TH} font-bold ${tone(s.dev.netR, s.dev.n > 0)}`}>{rr(s.dev.netR)}</td><td className={TH}>{fx(s.dev.t)}</td><td className={TH}>{s.dev.monthsGreen}/{s.dev.monthsTraded}</td>
              <td className={TH}>{d ? rr(d.worstDayR) : '–'}</td><td className={TH}>{d ? rr(d.worstWeekR) : '–'}</td><td className={TH}>{m ? `−${m.maxDrawdownR}R` : '–'}</td>
              <td className={`${TH} ${tone(m?.perMonth ?? 0)}`}>{m ? inr(m.perMonth) : '–'}</td><td className={TH}>{m ? `₹${m.capital.toLocaleString('en-IN')}` : '–'}</td><td className={TH}>{m ? `${m.pct}%` : '–'}</td>
              <td className={TH}>{nz ? `${rr(nz.devMin)} to ${rr(nz.devMax)}` : '–'}</td>
              <td className={TH}>{u && u.overall.n ? `${rr(u.overall.netR)} (t ${fx(u.overall.t)}, ${u.overall.n})` : '–'}</td><td className={TH}>{passText(examPass(s.exam))}</td>
            </tr>
          );
        })}
      </tbody></table></div>
      {c && (
        <p className="mt-2 text-sm">
          Rule fixed before this run: the smallest daily risk ({c.order.map((id) => ml.strategies.find((x) => x.id === id)?.name ?? id).join(' → ')}) that keeps at least {rr(c.rule.netR)} a trade with t of at least {c.rule.t}.{' '}
          {c.id ? <b className="text-data-green">Pick: {c.name}.</b> : <b className="text-brand-accent">No capped version passes: keep F to 10:55 as it is, with a daily loss stop.</b>}
          <span className="block text-[11px] text-ink-3">{c.tried.map((x) => `${x.name}: ${rr(x.netR)}, t ${fx(x.t)} ${x.ok ? '✓' : '✗'}`).join(' · ')}</span>
        </p>
      )}
      {pb && (
        <p className="mt-2 text-[11px] text-ink-2">
          Placebo (models trained on shuffled outcomes, traded on the real ones): {pb.dev.n} trades, <b className={tone(pb.dev.netR, pb.dev.n > 0)}>{pb.dev.n ? rr(pb.dev.netR) : '–'}</b> a trade (t {fx(pb.dev.t)}), signal {pb.ic.mean ?? '–'}.{' '}
          {pb.dev.n >= 100 && pb.dev.t >= 2 && pb.dev.netR > 0 ? <b className="text-data-red-text">It shows an edge: something leaks. Do not trust this run.</b> : 'No edge, as it should be: the pipeline does not invent one.'}
        </p>
      )}
      <p className="mt-1 text-[11px] text-ink-3">Untouched months: F was already shown them in iterations 8 and 9, so this is a second look, not a clean test. 5 draws: the same version trained five times; differences between versions smaller than this spread are luck.</p>
    </Card>
  );
}
/** iteration 11: F as live, re-scored with fills by liquidity, at five liquidity floors (same models, same predictions) */
function LiquidityCard({ ml }: { ml: Ml }) {
  const order = ['fCap2', 'vAll', 'v3m', 'v5m', 'v7m', 'v10m'];
  const rows = order.map((id) => ml.strategies.find((x) => x.id === id)).filter((x): x is Strat => !!x);
  if (rows.length < 3) return null;
  const un = Array.isArray(ml.untouched) ? ml.untouched : ml.untouched ? [ml.untouched] : [];
  const pb = ml.strategies.find((x) => x.id === 'placebo');
  const all = ml.strategies.find((x) => x.id === 'vAll');
  const c = ml.volChoice;
  const inr = (x: number) => `${x < 0 ? '−' : '+'}₹${Math.abs(Math.round(x)).toLocaleString('en-IN')}`;
  return (
    <Card title="Real fills and liquidity" sub="F as Algo Live trades it (short, 09:35–10:55, first 2 a day). The same models and predictions; the first row keeps the old 1-tick fills, the rest are filled the way a stock of that liquidity really fills and only trade stocks above their floor. Decide months, after costs, at ₹300 risk.">
      <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-xs"><thead><tr className={HEAD}>
        <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Trades / month</th><th className={TH}>R / trade</th><th className={TH}>Same trades, old fills</th><th className={TH}>t</th><th className={TH}>Months green</th>
        <th className={TH}>Worst day</th><th className={TH}>Deepest run</th><th className={TH}>₹ / month</th><th className={TH}>5 draws</th><th className={TH}>Untouched</th><th className={TH}>Exam</th>
      </tr></thead><tbody>
        {rows.map((s) => {
          const nz = ml.noiseAll?.find((x) => x.strategy === s.id), u = un.find((x) => x.id === s.id), m = s.money, d = s.daily;
          return (
            <tr key={s.id} className={`border-b border-line/60 font-mono tabular-nums ${c?.id === s.id ? 'bg-data-green/10' : ''}`}>
              <td className="px-2 py-1.5 font-sans">{s.name}</td>
              <td className={TH}>{m ? m.tradesPerMonth : '–'}</td>
              <td className={`${TH} font-bold ${tone(s.dev.netR, s.dev.n > 0)}`}>{rr(s.dev.netR)}</td>
              <td className={TH}>{s.oldFills ? rr(s.oldFills.netR) : '–'}</td>
              <td className={TH}>{fx(s.dev.t)}</td><td className={TH}>{s.dev.monthsGreen}/{s.dev.monthsTraded}</td>
              <td className={TH}>{d ? rr(d.worstDayR) : '–'}</td><td className={TH}>{m ? `−${m.maxDrawdownR}R` : '–'}</td>
              <td className={`${TH} ${tone(m?.perMonth ?? 0)}`}>{m ? inr(m.perMonth) : '–'}</td>
              <td className={TH}>{nz ? `${rr(nz.devMin)} to ${rr(nz.devMax)}` : '–'}</td>
              <td className={TH}>{u && u.overall.n ? `${rr(u.overall.netR)} (t ${fx(u.overall.t)}, ${u.overall.n})` : '–'}</td><td className={TH}>{passText(examPass(s.exam))}</td>
            </tr>
          );
        })}
      </tbody></table></div>
      {c && (
        <p className="mt-2 text-sm">
          Rule fixed before this run: the highest floor that keeps at least {rr(c.rule.netR)} a trade, t of at least {c.rule.t} and {c.rule.n}+ trades.{' '}
          {c.id ? <b className="text-data-green">Pick: {c.name}.</b> : <b className="text-data-red-text">No floor passes at real fills: do not scale up F until this is understood.</b>}
          <span className="block text-[11px] text-ink-3">{c.tried.map((x) => `${x.name}: ${rr(x.netR)}, t ${fx(x.t)}, ${x.n} ${x.ok ? '✓' : '✗'}`).join(' · ')}</span>
        </p>
      )}
      {all?.bands && all.bands.length > 0 && (
        <div className="mt-3 overflow-x-auto"><p className="mb-1 text-[11px] font-bold uppercase tracking-[0.15em] text-ink-3">Where it comes from: F as live, every stock, by liquidity</p>
          <table className="w-full min-w-[520px] text-xs"><thead><tr className={HEAD}>
            <th className="px-2 py-1.5 text-left">Average volume</th><th className={TH}>Trades</th><th className={TH}>R / trade (real fills)</th><th className={TH}>Old fills</th><th className={TH}>Slippage cost</th><th className={TH}>t</th>
          </tr></thead><tbody>
            {all.bands.map((b) => (
              <tr key={b.band} className="border-b border-line/60 font-mono tabular-nums">
                <td className="px-2 py-1.5 font-sans">{b.band}</td><td className={TH}>{b.n}</td>
                <td className={`${TH} font-bold ${tone(b.netR, b.n > 0)}`}>{b.n ? rr(b.netR) : '–'}</td><td className={TH}>{b.n ? rr(b.old) : '–'}</td>
                <td className={TH}>{b.n ? rr(b.netR - b.old) : '–'}</td><td className={TH}>{b.n ? fx(b.t) : '–'}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
      {pb && (
        <p className="mt-2 text-[11px] text-ink-2">
          Placebo (models trained on shuffled outcomes, traded on the real ones): {pb.dev.n} trades, <b className={tone(pb.dev.netR, pb.dev.n > 0)}>{pb.dev.n ? rr(pb.dev.netR) : '–'}</b> a trade (t {fx(pb.dev.t)}).{' '}
          {pb.dev.n >= 100 && pb.dev.t >= 2 && pb.dev.netR > 0 ? <b className="text-data-red-text">It shows an edge: something leaks. Do not trust this run.</b> : 'No edge, as it should be.'}
        </p>
      )}
      <p className="mt-1 text-[11px] text-ink-3">Real fills: 5 lakh–3M shares a day 3 ticks worse in and out (target must trade through by 3), stops slip 0.20% of price; 3–5M 2 ticks, 0.10%; 5–7M 1 tick, 0.06%; 7–10M 1 tick, 0.05%; 10M+ 1 tick, 0.04%; a stop in a fast candle slips at least 10% of that 10-min candle. Untouched months are a second look, not a clean test.</p>
    </Card>
  );
}
/** Algo Live's real fills next to what the backtest assumed (read only: lib/algoLive/fills.ts, /api/algo/fills) */
interface FillRow { date: string; symbol: string; time: string; avgVol?: number; signal: number; entry: number; stop: number; target: number; exit: number | null; exitType: string; entryTicks: number; stopTicks: number | null; stopPct: number | null; targetTicks: number | null; extraR: number; matched: boolean }
interface FillSum { trades: number; matched: number; entryTicks: number | null; stopsHit: number; stopTicks: number | null; stopPct: number | null; targetsHit: number; targetTicks: number | null; manual: number; extraR: number | null }
const FILLS_NEEDED = 20, STOPS_NEEDED = 8;
function LiveFillsCard({ ml }: { ml: Ml }) {
  const [f, setF] = useState<{ rows: FillRow[]; summary: FillSum } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch('/api/algo/fills', { cache: 'no-store' }).then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.message ?? `HTTP ${r.status}`);
      setF(j);
    }).catch((e) => setErr((e as Error).message));
  }, []);
  const old = ml.strategies.find((x) => x.id === 'fCap2')?.dev.netR, est = ml.strategies.find((x) => x.id === 'vAll')?.dev.netR;
  const s = f?.summary;
  const done = s ? s.trades - (f!.rows.filter((r) => r.exitType === 'OPEN').length) : 0;
  const proj = s && s.extraR !== null && old !== undefined ? old - s.extraR : null;
  let verdict: React.ReactNode = null;
  if (s && done < FILLS_NEEDED) verdict = <b className="text-ink-2">Too few trades yet: {done} of {FILLS_NEEDED}. Keep F at ₹300 risk.</b>;
  else if (proj !== null && old !== undefined && est !== undefined) {
    const stopsOk = s!.stopsHit >= STOPS_NEEDED;
    if (proj >= old - 0.015 && stopsOk) verdict = <b className="text-data-green">Fills are close to the backtest&apos;s own: F is about {rr(proj)} a trade. Scaling up can be considered.</b>;
    else if (proj <= est + 0.01) verdict = <b className="text-data-red-text">Fills are as bad as the estimate or worse: F is about {rr(proj)} a trade. Stay at ₹300 risk.</b>;
    else verdict = <b className="text-brand-accent">In between: F is about {rr(proj)} a trade{stopsOk ? '' : ` (only ${s!.stopsHit} stops so far, ${STOPS_NEEDED} needed to judge stops)`}. Stay at ₹300 risk for now.</b>;
  }
  return (
    <Card title="Live fills vs the backtest" sub={`Algo Live's real entries and exits (its orders and your journal) against what the backtest assumed: 1 tick worse in, 1 tick worse on a stop, targets at their price. Exits by hand count only for the entry. Backtest F as live: ${old !== undefined ? rr(old) : '–'} a trade with those fills, ${est !== undefined ? rr(est) : '–'} with iteration 11's estimate.`}>
      {err && <p className="text-xs text-data-red-text">{err}</p>}
      {!f && !err && <p className="flex items-center gap-2 text-xs text-ink-3"><Loader2 className="h-4 w-4 animate-spin" />Reading fills…</p>}
      {s && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-sm">
            <div><p className="text-[10px] uppercase tracking-widest text-ink-3">Entry, ticks worse</p><p className="font-mono font-bold">{fx(s.entryTicks)} <span className="text-[11px] font-normal text-ink-3">(backtest 1, est. up to 3)</span></p></div>
            <div><p className="text-[10px] uppercase tracking-widest text-ink-3">Stops hit</p><p className="font-mono font-bold">{s.stopsHit}{s.stopsHit ? ` · ${fx(s.stopTicks)} ticks (${fx(s.stopPct, 2)}%)` : ''} <span className="text-[11px] font-normal text-ink-3">(backtest 1 tick, est. up to 0.20%)</span></p></div>
            <div><p className="text-[10px] uppercase tracking-widest text-ink-3">Targets hit</p><p className="font-mono font-bold">{s.targetsHit}{s.targetsHit ? ` · ${fx(s.targetTicks)} ticks` : ''}</p></div>
            <div><p className="text-[10px] uppercase tracking-widest text-ink-3">R lost vs backtest</p><p className={`font-mono font-bold ${tone(s.extraR === null ? null : -s.extraR, s.extraR !== null)}`}>{s.extraR === null ? '–' : rr(-s.extraR)} <span className="text-[11px] font-normal text-ink-3">a trade</span></p></div>
          </div>
          <p className="mt-2 text-sm">{verdict}</p>
          {f!.rows.length > 0 && (
            <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[720px] text-xs"><thead><tr className={HEAD}>
              <th className="px-2 py-1.5 text-left">Day</th><th className="px-2 py-1.5 text-left">Stock</th><th className={TH}>Signal</th><th className={TH}>Entry</th><th className={TH}>In (ticks)</th><th className={TH}>Exit</th><th className={TH}>How</th><th className={TH}>Out (ticks)</th><th className={TH}>R lost</th>
            </tr></thead><tbody>
              {f!.rows.slice().reverse().map((r) => (
                <tr key={`${r.date}-${r.symbol}`} className="border-b border-line/60 font-mono tabular-nums">
                  <td className="px-2 py-1.5">{r.date.slice(5)} {r.time}</td><td className="px-2 py-1.5 font-sans">{r.symbol}</td>
                  <td className={TH}>{r.signal.toFixed(2)}</td><td className={TH}>{r.entry.toFixed(2)}</td><td className={TH}>{fx(r.entryTicks)}</td>
                  <td className={TH}>{r.exit ? r.exit.toFixed(2) : '–'}</td><td className={TH}>{r.matched ? r.exitType : 'not in journal yet'}</td>
                  <td className={TH}>{r.stopTicks !== null ? fx(r.stopTicks) : r.targetTicks !== null ? fx(r.targetTicks) : '–'}</td>
                  <td className={`${TH} ${tone(-r.extraR, r.exitType !== 'OPEN')}`}>{rr(-r.extraR)}</td>
                </tr>
              ))}
            </tbody></table></div>
          )}
          {f!.rows.length === 0 && <p className="text-xs text-ink-3">No filled Algo Live orders yet.</p>}
        </>
      )}
    </Card>
  );
}
interface Untouched { id: string; name: string; from?: string; to?: string; note?: string; overall: P; months?: (S & { month: string })[]; trainMonths?: [string, string]; valMonths?: [string, string] }
interface CPart { n: number; base: number; rule: number; diff: number; t: number; monthsGreenBase: number; monthsGreenRule: number; months: number; addRate: number }
interface Confirmed { strategy: string; rule: string; label: string; decide: CPart; exam: { pass: boolean | null; n: number }; untouched: CPart | null; shadow: CPart | null; baseMismatch: number }
interface Money { basis?: 'size' | 'own'; riskInr?: number; sizeLabel?: string; stopPct: number; position: number; margin: number; maxPerDay: number; tradesPerMonth: number; perTrade: number; perMonth: number; worstMonth: number; bestMonth: number; maxDrawdownR: number; capital: number; pct: number; bigger: { position: number; risk: number; netR: number; perMonth: number; capital: number; pct: number }[] }

function UntouchedCard({ u }: { u: Untouched }) {
  return (
    <Card title={`Untouched test: ${u.name}`} sub={u.from ? `${mon(u.from)}–${mon(u.to!)}: months no iteration ever trained or decided on. The models learned from ${mon(u.trainMonths![0])}–${mon(u.trainMonths![1])} and the bar to trade was set on ${mon(u.valMonths![0])}–${mon(u.valMonths![1])} (no older data exists); every fact is still only what was known at that minute.` : u.note}>
      <Tiles items={[
        ['Trades', u.overall.n.toLocaleString('en-IN')],
        ['R per trade after costs', rr(u.overall.netR), tone(u.overall.netR, u.overall.n > 0)],
        ['How sure (t)', fx(u.overall.t)],
        ['Months green', `${u.overall.monthsGreen} of ${u.overall.monthsTraded}`],
      ]} />
      {!!u.months?.length && <p className="mt-2 font-mono text-[11px] text-ink-2">{u.months.map((m) => `${mon(m.month)} ${m.n ? rr(m.netR) : '–'}`).join(' · ')}</p>}
    </Card>
  );
}

function ConfirmCard({ c }: { c: Confirmed }) {
  const row = (name: string, p: CPart | null, note?: string) => (
    <tr key={name} className="border-b border-line/60 font-mono tabular-nums">
      <td className="px-2 py-1.5 font-sans">{name}</td>
      {p ? <>
        <td className={TH}>{p.n}</td><td className={`${TH} ${tone(p.base)}`}>{rr(p.base)}</td><td className={`${TH} font-bold ${tone(p.rule)}`}>{rr(p.rule)}</td>
        <td className={`${TH} ${tone(p.diff)}`}>{rr(p.diff)}</td><td className={TH}>{fx(p.t)}</td><td className={TH}>{p.monthsGreenBase} → {p.monthsGreenRule} of {p.months}</td><td className={TH}>{pct(p.addRate)}</td>
      </> : <td className="px-2 py-1.5 text-ink-3" colSpan={7}>{note ?? 'no trades yet'}</td>}
    </tr>
  );
  return (
    <Card title="Adding to winners: the rule fixed in advance" sub={`${c.label}. Picked in iteration 8; nothing is chosen here. "As now" replays the model's own results exactly (${c.baseMismatch} mismatches).`}>
      <div className="-mx-2 overflow-x-auto">
        <table className="w-full min-w-[640px] text-xs">
          <thead><tr className={HEAD}><th className="px-2 py-1.5 text-left">Months</th><th className={TH}>Trades</th><th className={TH}>As now</th><th className={TH}>With adding</th><th className={TH}>Difference</th><th className={TH}>t</th><th className={TH}>Months green</th><th className={TH}>Added on</th></tr></thead>
          <tbody>
            {row('Untouched (Jan–Sep 2022): the one shot', c.untouched, 'no untouched trades')}
            {row('Decide months', c.decide)}
            {row('Shadow (new months)', c.shadow)}
            <tr><td className="px-2 py-1.5 font-sans" colSpan={8}>Exam months: {c.exam.pass == null ? '–' : c.exam.pass ? 'Pass (adding did better and made money)' : 'Fail'}</td></tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function MoneyCard({ m, oldFills }: { m: Money; oldFills?: boolean }) {
  return (
    <Card title="What it means in money" sub={m.basis === 'own' ? `Decide months, after charges, from ${m.sizeLabel}: about ₹${(m.riskInr ?? 0).toLocaleString('en-IN')} risk a trade, each trade's stop half that stock's usual daily range, the same basis as the liquidity table. Capital = the margin the busiest day needed. Worst and best month at the average risk. Before income tax.` : m.sizeLabel ? `Decide months, after charges, at ${m.sizeLabel}: the stop is about ${m.stopPct}% of the price, so each trade risks about ₹${(m.riskInr ?? 0).toLocaleString('en-IN')}; ₹${m.margin.toLocaleString('en-IN')} of margin at 5×, up to ${m.maxPerDay} at once. Capital = that margin for ${m.maxPerDay} trades + the deepest run of losses (${m.maxDrawdownR}R). Before income tax.` : `Decide months, after charges, at ₹300 risk a trade. The stop is about ${m.stopPct}% of the price, so ₹300 risk buys about ₹${m.position.toLocaleString('en-IN')} of stock: ₹${m.margin.toLocaleString('en-IN')} of margin at 5×, up to ${m.maxPerDay} at once. Capital = that margin for ${m.maxPerDay} trades + the deepest run of losses (${m.maxDrawdownR}R). Before income tax.`}>
      <Tiles items={[
        ['Per trade, average', inr(m.perTrade)],
        ['Trades a month', String(m.tradesPerMonth)],
        ['Per month, average', inr(m.perMonth), tone(m.perMonth)],
        ['Capital it needs', `₹${m.capital.toLocaleString('en-IN')}`],
        ['% a month on that capital', `${m.pct}%`, tone(m.pct)],
        ['Worst month', inr(m.worstMonth), 'text-data-red-text'],
        ['Best month', inr(m.bestMonth), 'text-data-green'],
        ['Deepest run of losses', `−${m.maxDrawdownR}R (${inr(-m.maxDrawdownR * (m.riskInr ?? 300))})`],
      ]} />
      {!!m.bigger.length && (
        <p className="mt-2 text-[11px] text-ink-2">Bigger positions (cheaper charges per R): {m.bigger.map((b) => `₹${(b.position / 1e5).toFixed(0)} lakh positions risk ~₹${b.risk.toLocaleString('en-IN')} a trade → ${inr(b.perMonth)} a month on ~₹${b.capital.toLocaleString('en-IN')} capital (${b.pct}%)`).join(' · ')}.{oldFills ? ' (old fills, no liquidity cost: optimistic at size. The ₹10 lakh versions price size properly.)' : ''}</p>
      )}
    </Card>
  );
}

interface MLine { id: string; family: string; label: string; n: number; netR: number; diff: number; t: number; hit: number; addRate: number }
interface Mgmt { strategy: string; variantsTested: number; trades: number; baseChecked: number; baseMismatch: number; skippedNoData: number; half1: [string, string]; half2: [string, string]; nHalf1: number; nHalf2: number; stage1: MLine[]; picked: string[]; stage2: MLine[]; winner: string; winnerBeatsBase: boolean }

function MgmtTable({ rows, best }: { rows: MLine[]; best?: string }) {
  return (
    <div className="-mx-2 overflow-x-auto">
      <table className="w-full min-w-[640px] text-xs">
        <thead><tr className={HEAD}>
          <th className="px-2 py-1.5 text-left">How the trade is managed</th><th className={TH}>R / trade</th><th className={TH}>vs as now</th><th className={TH}>t</th><th className={TH}>Made money</th><th className={TH}>Added on</th>
        </tr></thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l.id} className={`border-b border-line/60 font-mono tabular-nums ${l.id === best ? 'bg-data-green/10' : ''}`}>
              <td className="px-2 py-1.5 font-sans">{l.label}</td>
              <td className={`${TH} font-bold ${tone(l.netR)}`}>{rr(l.netR)}</td>
              <td className={`${TH} ${l.id === 'base' ? 'text-ink-3' : tone(l.diff)}`}>{l.id === 'base' ? '–' : rr(l.diff)}</td>
              <td className={TH}>{l.id === 'base' ? '–' : fx(l.t)}</td>
              <td className={TH}>{pct(l.hit)}</td>
              <td className={TH}>{l.family === 'add1' || l.family === 'add2' || l.family === 'combo' ? pct(l.addRate) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Management({ m }: { m: Mgmt }) {
  const fam = (f: string, k: number) => m.stage1.filter((l) => l.family === f).sort((a, b) => b.netR - a.netR).slice(0, k);
  const base1 = m.stage1.find((l) => l.id === 'base');
  const win = m.stage2.find((l) => l.id === m.winner);
  return (
    <Card title="Managing the same trades: break-even and adding" sub={`The same ${m.trades.toLocaleString('en-IN')} trades (decide months), replayed minute by minute ${m.variantsTested} ways. "As now" replays the model's own result exactly for ${m.baseChecked - m.baseMismatch} of ${m.baseChecked} trades. Stage 1 picks on ${mon(m.half1[0])}–${mon(m.half1[1])}; stage 2 judges on ${mon(m.half2[0])}–${mon(m.half2[1])}, which played no part in picking.`}>
      <p className={`mb-3 rounded-xl border px-3 py-2 text-sm font-bold ${m.winnerBeatsBase ? 'border-data-green/60 bg-data-green/10 text-data-green' : 'border-line-strong text-ink-2'}`}>
        {m.winnerBeatsBase && win
          ? `Winner on the second half: ${win.label}: ${rr(win.netR)} a trade vs ${rr(win.netR - win.diff)} as now (+${win.diff.toFixed(3)}R, t ${fx(win.t)}). It gets one shot at the untouched months next.`
          : 'Nothing beat "as now" clearly (t ≥ 2) on the second half. Stop and target only stays.'}
      </p>
      <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-ink-3">Stage 2: the picks and their combinations, second half only</p>
      <MgmtTable rows={[...m.stage2].sort((a, b) => b.netR - a.netR)} best={m.winnerBeatsBase ? m.winner : undefined} />
      <details className="mt-3">
        <summary className="cursor-pointer text-[11px] font-bold text-ink-2">Stage 1: each family on its own, first half (best of each)</summary>
        <div className="mt-2 space-y-3">
          {base1 && <MgmtTable rows={[base1]} />}
          <MgmtTable rows={fam('be', 3)} />
          <MgmtTable rows={fam('add1', 8)} />
          <MgmtTable rows={fam('add2', 8)} />
        </div>
      </details>
    </Card>
  );
}
interface Line { id: string; name: string; n: number; netR: number; gross: number | null; t: number; monthsGreen: number; monthsTraded: number; dev: number | null; exam: number | null; ic: number | null }
interface Head { runId: string; createdAt: number; iteration: number; code?: string | null; lines: Line[] }
const codeLink = (sha?: string | null) => (sha ? <a className="underline" href={`https://github.com/Niskarsh/tradereye/commit/${sha}`} target="_blank" rel="noreferrer">{sha.slice(0, 7)}</a> : null);

const inr = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '–' : `${x < 0 ? '−' : '+'}₹${Math.abs(Math.round(x)).toLocaleString('en-IN')}`);
const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const mon = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));

/** the exam as Pass / Fail only (its numbers never steer anything) */
const examPass = (e: { n: number; netR: number; pass?: boolean | null }) => (e.pass !== undefined ? e.pass : e.n >= 30 ? e.netR > 0 : null);
const passText = (p: boolean | null | undefined) => (p == null ? '–' : p ? 'Pass' : 'Fail');

/** the honest one-line verdict for a strategy: judged on the decide months, confirmed (or not) by the exam's Pass / Fail */
function verdict(s: Strat): { text: string; cls: string } {
  const { dev } = s;
  const green = 'border-data-green/60 bg-data-green/10 text-data-green', amber = 'border-brand-accent/60 bg-brand-accent/10 text-brand-accent', red = 'border-data-red/60 bg-data-red/10 text-data-red-text';
  if (dev.n < 100) return { text: 'Not enough trades to judge.', cls: 'border-line-strong text-ink-2' };
  const devGood = dev.netR > 0 && dev.t >= 2 && dev.monthsGreen >= 0.6 * dev.monthsTraded;
  const pass = examPass(s.exam);
  if (devGood && pass) return { text: 'Candidate edge: profitable after costs on the decide months (sure enough, green most months), and it passes the exam.', cls: green };
  if (devGood) return { text: 'Profitable on the decide months but it does not pass the exam (or has too few exam trades). Treat with suspicion.', cls: amber };
  if (dev.netR > 0) return { text: 'Slightly profitable on the decide months, but not sure enough (t under 2 or too many red months). Could be luck.', cls: amber };
  if (dev.gross > 0) return { text: `Some signal before costs (${rr(dev.gross)} a trade), but the charges eat it (${rr(dev.netR)} after). Close, not there.`, cls: amber };
  return { text: 'No edge: these trades lose money even before costs.', cls: red };
}

function Tiles({ items }: { items: [string, string, string?][] }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(([k, val, cls]) => (
        <div key={k} className="rounded-xl border border-line bg-brand-card px-3 py-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-ink-3">{k}</p>
          <p className={`font-mono text-sm font-bold ${cls ?? ''}`}>{val}</p>
        </div>
      ))}
    </div>
  );
}

const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';

function History({ history, active, viewing, open }: { history: Head[]; active: number | null; viewing?: string; open: (runId: string) => void }) {
  if (!history.length) return null;
  return (
    <Card title="Iterations so far" sub="Tap an iteration to open its results. Every run of the Algo Lab, newest first. From iteration 5 on, each one is kept for good (its results, every trade, and its code version), so we can always go back. Earlier months decide the next step; the exam months (the last 6) only confirm. If we try many things, one will look green by luck: a real edge stays green on both.">
      <div className="-mx-2 overflow-x-auto">
        <table className="w-full min-w-[640px] text-xs">
          <thead><tr className={HEAD}>
            <th className="px-2 py-1.5 text-left">#</th><th className="px-2 py-1.5 text-left">Run</th><th className="px-2 py-1.5 text-left">Strategy</th>
            <th className={TH}>Trades</th><th className={TH}>Decide months (R / trade)</th><th className={TH}>Exam</th><th className={TH}>Signal</th>
          </tr></thead>
          <tbody>
            {history.flatMap((h) => h.lines.map((l, i) => (
              <tr key={`${h.runId}${l.id}`} className={`border-b border-line/60 font-mono tabular-nums ${h.runId === viewing ? 'bg-brand-accent/10' : ''}`}>
                <td className="px-2 py-1.5 font-sans font-bold">{i === 0 && (
                  <button className="text-left underline decoration-dotted" onClick={() => open(h.runId)}>
                    {h.iteration}{h.iteration === active && <span className="ml-1 rounded bg-data-green/15 px-1 text-[9px] font-black uppercase tracking-widest text-data-green">Live</span>}
                  </button>
                )}{i === 0 && iterName(h.iteration, h.runId) && <span className="block min-w-[160px] max-w-[220px] text-[10px] font-normal text-ink-3">{iterName(h.iteration, h.runId)}</span>}</td>
                <td className="px-2 py-1.5 font-sans text-ink-3">{i === 0 ? <>{new Date(h.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} {codeLink(h.code)}</> : ''}</td>
                <td className="px-2 py-1.5 font-sans">{l.name}</td>
                <td className={TH}>{l.n}</td>
                <td className={`${TH} font-bold ${tone(l.dev ?? l.netR, l.n > 0)}`}>{rr(l.dev ?? l.netR)}</td>
                <td className={TH}>{passText(l.exam == null ? null : l.exam > 0)}</td>
                <td className={TH}>{fx(l.ic, 3)}</td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-ink-3">Signal = how well the model&apos;s ranking of moments lined up with what actually happened, on months it had not seen (rank correlation: 0 = it knows nothing, 0.03–0.05 is already useful across many stocks). It can show a model knows something even when the charges eat the profit.</p>
    </Card>
  );
}

function StrategyView({ s, ml }: { s: Strat; ml: Ml }) {
  const mg = ml.management?.find((m) => m.strategy === s.id);
  const v = verdict(s);
  const o = s.overall;
  const neutral = s.kind === 'neutral';
  return (
    <>
      <p className="text-xs text-ink-2">{s.desc}</p>
      <p className={`rounded-xl border px-3 py-2 text-sm font-bold ${v.cls}`}>{v.text}</p>
      <Tiles items={[
        ['Trades (decide months)', s.dev.n.toLocaleString('en-IN')],
        ['R per trade after costs', rr(s.dev.netR), tone(s.dev.netR, s.dev.n > 0)],
        ['R per trade before costs', rr(s.dev.gross), tone(s.dev.gross, s.dev.n > 0)],
        ['How sure (t)', fx(s.dev.t)],
        ['Months green', `${s.dev.monthsGreen} of ${s.dev.monthsTraded}`],
        [`Exam (from ${mon(ml.examFrom)})`, passText(examPass(s.exam)), examPass(s.exam) == null ? undefined : examPass(s.exam) ? 'text-data-green' : 'text-data-red-text'],
        ['Per month, at ₹300 risk', inr(s.dev.monthsTotal ? s.dev.inr / s.dev.monthsTotal : null), tone(s.dev.inr, s.dev.n > 0)],
        ['Signal (does it know anything?)', s.ic.mean == null ? '–' : `${fx(s.ic.mean, 3)} · ${s.ic.positive}/${s.ic.months} months +`, tone(s.ic.mean)],
        ['Made money after costs', s.dev.n ? pct(s.dev.hit) : '–'],
      ]} />
      <p className="text-[11px] text-ink-3">Every number on this page is from the decide months ({o.n ? 'before ' + mon(ml.examFrom) : ''}). The exam months only show Pass / Fail, so they never steer the next step.</p>
      <p className="text-[11px] text-ink-3">
        Taking every moment blindly with this trade makes {rr(s.baseline.long)} long / {rr(s.baseline.short)} short after costs
        ({rr(s.baseline.longGross)} / {rr(s.baseline.shortGross)} before): that is what the model has to beat.
        {neutral && ` Baskets at ${ml.setup.neutralTimes.join(', ')}: ${ml.setup.neutralK} longs + ${ml.setup.neutralK} shorts, each stock once a day.`}
      </p>

      {s.money && <MoneyCard m={s.money} oldFills={!!ml.wide} />}
      {s.shadow && (
        <Card title={`Shadow months (from ${mon(s.shadow.from ?? ml.shadowFrom ?? '2026-11')})`} sub="Months that did not exist when this code was written: the forward test. Never used for any decision. Re-run once a month to add the newest month.">
          {s.shadow.n ? <Tiles items={[
            ['Trades', String(s.shadow.n)], ['R per trade after costs', rr(s.shadow.netR), tone(s.shadow.netR)],
            ['Months green', `${s.shadow.monthsGreen} of ${s.shadow.monthsTraded}`], ['₹ at ₹300 risk', inr(s.shadow.inr), tone(s.shadow.inr)],
          ]} /> : <p className="text-xs text-ink-3">No shadow months yet: the first one is reported after it ends.</p>}
        </Card>
      )}
      {ml.confirm?.filter((c) => c.strategy === s.id).map((c) => <ConfirmCard key={c.rule} c={c} />)}
      {mg && <Management m={mg} />}
      {ml.managementError && <p className="text-xs text-data-red-text">Trade management did not run: {ml.managementError}</p>}

      {s.daily && (
        <Card title="Your day, if you traded it by hand" sub="Decide months, after costs at ₹300 risk. What paper-trading this would feel like.">
          <Tiles items={[
            ['Days with a trade', `${s.daily.daysWithTrades} of ${s.daily.tradingDays} (${pct(s.daily.daysWithTrades / Math.max(1, s.daily.tradingDays))})`],
            ['Trades on those days', `${s.daily.perTradedDay} avg · ${s.daily.maxPerDay} max`],
            ['Fired at 09:35', pct(s.daily.at0935)],
            ['Green days', pct(s.daily.greenDays)],
            ['Worst day', `${s.daily.worstDayR}R (${inr(s.daily.worstDayR * 300)})`, 'text-data-red-text'],
            ['Best day', `+${s.daily.bestDayR}R (${inr(s.daily.bestDayR * 300)})`, 'text-data-green'],
            ['Worst week', `${s.daily.worstWeekR}R (${inr(s.daily.worstWeekR * 300)})`, 'text-data-red-text'],
            ['Green weeks', pct(s.daily.greenWeeks)],
          ]} />
        </Card>
      )}

      {s.costs && (
        <Card title="The same trades at different position sizes" sub={`Which trades are taken does not change; only how big they are. Dhan's brokerage is capped at ₹20 an order, so bigger positions pay less in charges per R. A bigger position risks far more than ₹300 per trade (about ₹1,800 at ₹1 lakh and ₹5,500 at ₹3 lakh with this stop): compare R, not rupees. (Iteration 4 showed limit orders at the close lose: the ones that never fill are the winners.)${ml.wide ? ' These rows use the old fills (no liquidity cost), so they are optimistic at size: the ₹10 lakh versions price size properly.' : ''}`}>
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[620px] text-xs">
              <thead><tr className={HEAD}>
                <th className="px-2 py-1.5 text-left">Execution</th><th className={TH}>Trades</th><th className={TH}>R after costs</th><th className={TH}>t</th>
                <th className={TH}>Months green</th><th className={TH}>Exam</th>
              </tr></thead>
              <tbody>
                {s.costs.map((c) => (
                  <tr key={c.id} className="border-b border-line/60 font-mono tabular-nums">
                    <td className="px-2 py-1.5 font-sans">{c.name}</td>
                    <td className={TH}>{c.dev.n}</td>
                    <td className={`${TH} font-bold ${tone(c.dev.netR, c.dev.n > 0)}`}>{c.dev.n ? rr(c.dev.netR) : '–'}</td>
                    <td className={TH}>{c.dev.n ? fx(c.dev.t) : '–'}</td>
                    <td className={TH}>{c.devMonths[0]} / {c.devMonths[1]}</td>
                    <td className={TH}>{passText(examPass(c.exam))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card title="Month by month (every month traded blind)" sub="Decide months. A real edge is green most months, not just one big month. The bar to trade and 'stood aside' were decided on the months just before each month. The exam months are one Pass / Fail line.">
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[620px] text-xs">
            <thead><tr className={HEAD}>
              <th className="px-2 py-1.5 text-left">Month</th><th className={TH}>Trades</th><th className={TH}>Made money</th><th className={TH}>Before costs</th>
              <th className={TH}>R per trade</th><th className={TH}>Total R</th><th className={TH}>₹ at ₹300 risk</th><th className={TH}>Signal</th><th className="px-2 py-1.5 text-left"></th>
            </tr></thead>
            <tbody>
              {s.months.filter((m) => !m.exam).map((m) => (
                <tr key={m.month} className={`border-b border-line/60 font-mono tabular-nums ${m.exam ? 'bg-brand-accent/5' : ''}`}>
                  <td className="px-2 py-1.5 font-sans">{mon(m.month)}{m.exam && <span className="ml-1 text-[9px] font-black uppercase text-brand-accent">exam</span>}</td>
                  <td className={TH}>{m.n}</td>
                  <td className={TH}>{m.n ? pct(m.hit) : '–'}</td>
                  <td className={`${TH} ${tone(m.gross, m.n > 0)}`}>{m.n ? rr(m.gross) : '–'}</td>
                  <td className={`${TH} ${tone(m.netR, m.n > 0)}`}>{m.n ? rr(m.netR) : '–'}</td>
                  <td className={`${TH} ${tone(m.sumR, m.n > 0)}`}>{m.n ? `${m.sumR > 0 ? '+' : ''}${m.sumR.toFixed(1)}R` : '–'}</td>
                  <td className={`${TH} font-bold ${tone(m.inr, m.n > 0)}`}>{m.n ? inr(m.inr) : '–'}</td>
                  <td className={`${TH} ${tone(m.ic)}`}>{fx(m.ic, 3)}</td>
                  <td className="px-2 py-1.5 font-sans text-[10px] text-ink-3">{m.note}</td>
                </tr>
              ))}
              <tr className="border-b border-line/60 bg-brand-accent/5">
                <td className="px-2 py-1.5 font-sans" colSpan={9}>Exam months ({mon(ml.examFrom)} on): <b>{passText(examPass(s.exam))}</b></td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="By side and time of day" sub="Earlier months only (the exam months never steer the next step). Where the trades made or lost money.">
          <table className="w-full text-xs">
            <thead><tr className={HEAD}><th className="px-2 py-1.5 text-left"></th><th className={TH}>Trades</th><th className={TH}>Before costs</th><th className={TH}>After costs</th><th className={TH}>t</th><th className={TH}>₹</th></tr></thead>
            <tbody>
              {([['Longs', s.bySide.long], ['Shorts', s.bySide.short], ...s.byHour.map((h) => [`From ${h.hour}`, h])] as [string, S][]).map(([k, x]) => (
                <tr key={k} className="border-b border-line/60 font-mono tabular-nums">
                  <td className="px-2 py-1.5 font-sans">{k}</td><td className={TH}>{x.n}</td>
                  <td className={`${TH} ${tone(x.gross, x.n > 0)}`}>{x.n ? rr(x.gross) : '–'}</td>
                  <td className={`${TH} ${tone(x.netR, x.n > 0)}`}>{x.n ? rr(x.netR) : '–'}</td>
                  <td className={TH}>{fx(x.t)}</td><td className={TH}>{inr(x.inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="What the model leans on" sub="Each fact's share of how much the model's trees improved their predictions.">
          <ol className="space-y-1 text-xs">
            {s.importance.map((x, i) => (
              <li key={x.f} className="flex items-center gap-2">
                <span className="w-5 text-right font-mono text-ink-3">{i + 1}</span>
                <span className="flex-1">{x.label}</span>
                <span className="h-1.5 rounded-full bg-brand-accent" style={{ width: `${Math.round(x.share * 300)}px` }} />
                <span className="w-12 text-right font-mono text-ink-3">{pct(x.share)}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <Card title="What its trades look like" sub="How the moments the model chose differ from all moments (in standard deviations; + = higher than usual). This is the pattern in plain facts.">
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[520px] text-xs">
            <thead><tr className={HEAD}><th className="px-2 py-1.5 text-left">Side</th><th className="px-2 py-1.5 text-left">Fact</th><th className={TH}>Difference</th><th className={TH}>Its trades (median)</th><th className={TH}>All moments (median)</th></tr></thead>
            <tbody>
              {s.liked.map((x) => (
                <tr key={`${x.side}${x.f}`} className="border-b border-line/60 font-mono tabular-nums">
                  <td className="px-2 py-1.5 font-sans">{x.side}</td><td className="px-2 py-1.5 font-sans">{x.label}</td>
                  <td className={`${TH} ${x.z > 0 ? 'text-data-green' : 'text-data-red-text'}`}>{x.z > 0 ? '+' : ''}{x.z.toFixed(2)}</td>
                  <td className={TH}>{x.taken}</td><td className={`${TH} text-ink-3`}>{x.all}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Its latest trades" sub="Check them on your chart: these were picked by a model that had not seen that month.">
        <table className="w-full text-[11px]"><tbody>
          {s.recent.slice().reverse().map((t, i) => (
            <tr key={i} className="border-b border-line/40 font-mono">
              <td className="px-1 py-1 text-ink-3">{t.day} {t.time}</td><td className="px-1 py-1 font-bold">{t.sym}</td>
              <td className={`px-1 py-1 ${t.side === 'LONG' ? 'text-data-green' : 'text-data-red-text'}`}>{t.side}</td>
              <td className="px-1 py-1 text-ink-3">{neutral ? `rated ${t.pred > 0 ? '+' : ''}${t.pred.toFixed(2)}% vs the others` : `predicted ${rr(t.pred)}`}</td>
              <td className={`px-1 py-1 text-right ${tone(t.net)}`}>{rr(t.net)}</td>
            </tr>
          ))}
        </tbody></table>
      </Card>
    </>
  );
}

/** which iteration Algo Live is trading (its model in S3; lib/algoLive/active.ts) */
interface Live { iteration: number | null; strategy: string; name: string; month: string; runId: string | null; runAt: string | null; dataTo: string | null; createdAt: number; standAside: boolean }

const dayMon = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Kolkata' });

/** the iteration picker and what Algo Live trades: always at the top, so a page never passes for what is live when it is not */
function Picker({ history, live, ml, run, open }: { history: Head[]; live: Live | null; ml: Ml | null | undefined; run: string; open: (runId: string) => void }) {
  const viewing = ml?.runId ?? '';
  const activeRuns = live?.iteration != null ? history.filter((h) => h.iteration === live.iteration) : [];
  const dataRun = live?.runId ? history.find((h) => h.runId === live.runId) : undefined;
  const isActive = !!ml && live?.iteration != null && ml.iteration === live.iteration;
  const latest = history[0]?.runId;
  return (
    <Card title="Iteration" sub="Every iteration saved in S3. Pick one to see its results.">
      <select className="w-full rounded-lg border border-line bg-brand-bg px-3 py-2 text-sm font-bold" value={run || viewing} onChange={(e) => open(e.target.value)}>
        {!viewing && <option value="">Loading…</option>}
        {history.map((h) => (
          <option key={h.runId} value={h.runId}>
            {`${iterLabel(h.iteration, h.runId)} · run ${dayMon(h.createdAt)}${h.iteration === live?.iteration ? ' · ALGO LIVE' : ''}${h.runId === latest ? ' · latest' : ''}`}
          </option>
        ))}
      </select>
      {live ? (
        <div className="mt-3 rounded-lg border border-data-green/40 bg-data-green/10 px-3 py-2 text-xs">
          <p className="text-sm"><b>Algo Live trades iteration {live.iteration ?? '?'}</b>: {live.name}.</p>
          <p className="mt-1 text-ink-2">
            This month&apos;s model ({mon(live.month)}{live.standAside ? ', standing aside' : ''}) was trained on the data of the backtest run of {live.runAt ?? 'an unknown date'}{live.dataTo ? ` (data to ${fmtDate(live.dataTo)})` : ''}
            {dataRun && dataRun.iteration !== live.iteration ? `. That run's code was iteration ${dataRun.iteration}, but only its data is used: the strategy is still iteration ${live.iteration}'s.` : '.'}
          </p>
          {!isActive && activeRuns.length > 0 && (
            <button className="mt-2 rounded-lg border border-data-green/60 px-3 py-1 text-xs font-bold text-data-green" onClick={() => open(activeRuns[0].runId)}>View iteration {live.iteration}</button>
          )}
        </div>
      ) : <p className="mt-3 text-xs text-ink-3">Algo Live has no model yet, so no iteration is live.</p>}
      {ml && live && !isActive && <p className="mt-2 text-xs font-bold text-brand-accent">You are looking at iteration {ml.iteration}. Algo Live does not use it: it is research only.</p>}
      {ml && isActive && <p className="mt-2 text-xs font-bold text-data-green">You are looking at the iteration Algo Live uses.</p>}
    </Card>
  );
}

const CELL_ID = /^w(\d+)_(?:f(\d+)|aware)_c(\d)(_g)?$/;

/** iteration 14 on: floors x trades a day at one position size (from 15 also the gated rows); the pick outlined, cells solid on
 * their own in green */
function GridTable({ cells, size, pools, pick }: { cells: WideCell[]; size: number; pools?: Record<string, number>; pick?: string }) {
  const mine = cells.filter((c) => c.size === size);
  if (!mine.length) return null;
  const caps = [...new Set(mine.map((c) => c.cap))].sort();
  const rows = [...new Set(mine.map((c) => `${c.gate ? 1 : 0}|${c.floor}`))]
    .map((k) => { const [g, fl] = k.split('|'); return { gate: g === '1', floor: fl === 'aware' ? 'aware' as const : Number(fl) }; })
    .sort((a, b) => Number(a.gate) - Number(b.gate) || (a.floor === 'aware' ? 1 : b.floor === 'aware' ? -1 : a.floor - b.floor));
  const poolOf = (f: number | 'aware') => pools?.[String(f === 'aware' ? 17 : f)];
  return (
    <div className="mt-3">
      <p className="text-xs font-black text-ink-1">₹{size} lakh positions (~₹{(size * 2300).toLocaleString('en-IN')} risk a trade)</p>
      <div className="mt-1 overflow-x-auto"><table className="w-full min-w-[560px] text-xs"><thead><tr className={HEAD}>
        <th className="px-2 py-1.5 text-left">Stocks trading</th><th className={TH}>Stocks a day</th>
        {caps.map((c) => <th key={c} className={TH}>{c} a day</th>)}
      </tr></thead><tbody>
        {rows.map(({ floor: f, gate }) => (
          <tr key={`${gate}${f}`} className="border-b border-line/60 font-mono tabular-nums">
            <td className="px-2 py-1.5 font-sans">{f === 'aware' ? 'Size-aware (all)' : `₹${f.toLocaleString('en-IN')} cr+ a day`}{gate ? ' · market gate' : ''}</td>
            <td className={`${TH} ${(poolOf(f) ?? 0) < 50 ? 'text-data-red-text' : 'text-ink-2'}`}>{poolOf(f) ?? '–'}</td>
            {caps.map((cap) => {
              const c = mine.find((x) => x.floor === f && x.cap === cap && !!x.gate === gate);
              if (!c) return <td key={cap} className={TH}>–</td>;
              return (
                <td key={cap} className={`${TH} ${c.solid ? 'bg-data-green/10' : ''} ${pick === c.id ? 'outline outline-2 outline-brand-accent' : ''}`}>
                  <span className={`font-bold ${tone(c.netR, c.n > 0)}`}>{c.n ? rr(c.netR) : '–'}</span>
                  <span className="text-ink-3"> t {fx(c.t)} · {c.rPerMonth >= 0 ? '+' : ''}{fx(c.rPerMonth, 1)}R/mo{c.inrPerMonth != null ? ` · ₹${c.inrPerMonth.toLocaleString('en-IN')}` : ''}{c.exam ? '' : ' · exam ✗'}</span>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody></table></div>
    </div>
  );
}

/** iteration 16 on: the fixed ₹10 lakh references and the liquidity-sized versions, rupees from their own positions */
function LiquidityTable({ cells, pick }: { cells: WideLiquid[]; pick?: string }) {
  const rs = (x: number | null) => (x == null ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);
  return (
    <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[680px] text-xs"><thead><tr className={HEAD}>
      <th className="px-2 py-1.5 text-left">Position</th><th className={TH}>Floor</th><th className={TH}>Gate</th><th className={TH}>R a trade</th><th className={TH}>t</th>
      <th className={TH}>Exam</th><th className={TH}>Draws</th><th className={TH}>₹ a month</th><th className={TH}>Exam ₹/mo</th><th className={TH}>Avg position</th><th className={TH}>Neighbours</th>
    </tr></thead><tbody>
      {cells.map((c) => (
        <tr key={c.id} className={`border-b border-line/60 font-mono tabular-nums ${c.solid ? 'bg-data-green/10' : ''} ${pick === c.id ? 'outline outline-2 outline-brand-accent' : ''}`}>
          <td className="px-2 py-1.5 font-sans">{c.bp == null ? '₹10 lakh fixed' : `${(c.bp / 100).toFixed(2)}% of turnover`}{c.winner ? ' · winner' : ''}</td>
          <td className={TH}>₹{c.floor} cr+</td><td className={TH}>{c.gate ? 'yes' : 'no'}</td>
          <td className={`${TH} font-bold ${tone(c.netR, c.n > 0)}`}>{c.n ? rr(c.netR) : '–'}</td><td className={TH}>{fx(c.t)}</td>
          <td className={TH}>{c.exam ? 'Pass' : 'Fail'}</td><td className={TH}>{c.drawMean == null ? '–' : rr(c.drawMean)}</td>
          <td className={`${TH} ${tone(c.inrPerMonth)}`}>{rs(c.inrPerMonth)}</td><td className={`${TH} ${tone(c.inrExamPerMonth)}`}>{rs(c.inrExamPerMonth)}</td>
          <td className={TH}>{c.avgPosition == null ? '–' : `₹${(c.avgPosition / 1e5).toFixed(1)} lakh`}</td><td className={TH}>{c.bp == null ? '–' : `${c.neighboursOk}/3`}</td>
        </tr>
      ))}
    </tbody></table></div>
  );
}

/** iteration 15 on: each block (6 cells at one size) against the rule */
function BlockTable({ blocks }: { blocks: WideBlock[] }) {
  return (
    <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[560px] text-xs"><thead><tr className={HEAD}>
      <th className="px-2 py-1.5 text-left">Block</th><th className={TH}>Good on decide months</th><th className={TH}>Profitable on the exam</th><th className={TH}>Holds</th><th className={TH}>Best cell</th><th className={TH}>₹ a month</th>
    </tr></thead><tbody>
      {blocks.map((b) => (
        <tr key={`${b.size}${b.gate}`} className={`border-b border-line/60 font-mono tabular-nums ${b.holds ? 'bg-data-green/10' : ''}`}>
          <td className="px-2 py-1.5 font-sans">₹{b.size} lakh{b.gate ? ' · market gate' : ''}</td>
          <td className={TH}>{b.strong}/{b.cells}</td><td className={TH}>{b.examOk}/{b.cells}</td><td className={`${TH} font-bold`}>{b.holds ? 'yes' : 'no'}</td>
          <td className={TH}>{b.best ?? '–'}</td><td className={TH}>{b.inrPerMonth != null ? `₹${b.inrPerMonth.toLocaleString('en-IN')}` : '–'}</td>
        </tr>
      ))}
    </tbody></table></div>
  );
}

/** iteration 12: ₹250-340 against the wider universe, and the verdict by the rule fixed before the run */
function WideCard({ ml }: { ml: Ml }) {
  const w = ml.wide;
  if (!w) return null;
  const un = Array.isArray(ml.untouched) ? ml.untouched : ml.untouched ? [ml.untouched] : [];
  const yes = (ok: boolean) => (ok ? '✓' : '✗');
  const draws = (d: { netR: number }[]) => d.map((x) => rr(x.netR)).join(' · ');
  return (
    <Card title="Does a wider universe help?" sub={`Decide months, real fills, after costs at each version's own size. ${ml.narrowStocks ?? '–'} stocks in ₹250–340 against ${ml.stocks} in ₹250–1000. Algo Live is not affected by this run.`}>
      <p className={`text-sm font-bold ${w.outcome === 'better' ? 'text-data-green' : w.outcome === 'incomplete' ? 'text-ink-2' : 'text-data-red-text'}`}>{w.message}</p>
      <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[680px] text-xs"><thead><tr className={HEAD}>
        <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Trades / month</th><th className={TH}>R / trade</th><th className={TH}>t</th><th className={TH}>Months green</th><th className={TH}>₹ / month</th><th className={TH}>5 draws</th><th className={TH}>Untouched</th><th className={TH}>Exam</th>
      </tr></thead><tbody>
        {ml.strategies.filter((s) => s.id !== 'placebo' && !(w.grid?.length && CELL_ID.test(s.id)) && !(w.liquidity?.length && (/_ns$/.test(s.id) || w.liquidity.some((c) => c.id === s.id)))).map((s) => {
          const nz = ml.noiseAll?.find((x) => x.strategy === s.id), u = un.find((x) => x.id === s.id);
          return (
            <tr key={s.id} className={`border-b border-line/60 font-mono tabular-nums ${w.pick?.id === s.id ? 'bg-data-green/10' : ''}`}>
              <td className="px-2 py-1.5 font-sans">{s.name}</td><td className={TH}>{s.money ? s.money.tradesPerMonth : '–'}</td>
              <td className={`${TH} font-bold ${tone(s.dev.netR, s.dev.n > 0)}`}>{s.dev.n ? rr(s.dev.netR) : '–'}</td><td className={TH}>{fx(s.dev.t)}</td><td className={TH}>{s.dev.monthsGreen}/{s.dev.monthsTraded}</td>
              <td className={`${TH} ${tone(s.money?.perMonth ?? 0)}`}>{s.money ? `₹${s.money.perMonth.toLocaleString('en-IN')}` : '–'}</td>
              <td className={TH}>{nz ? `${rr(nz.devMin)} to ${rr(nz.devMax)} (avg ${rr(nz.devMean)})` : '–'}</td>
              <td className={TH}>{u && u.overall.n ? `${rr(u.overall.netR)} (t ${fx(u.overall.t)})` : '–'}</td><td className={TH}>{passText(examPass(s.exam))}</td>
            </tr>
          );
        })}
      </tbody></table></div>
      {w.standAside ? <p className="mt-3 text-xs text-ink-2"><span className="font-black text-ink-1">Standing aside: </span>{w.standAside.message}</p> : null}
      {w.liquidity?.length ? <LiquidityTable cells={w.liquidity} pick={w.pick?.id} /> : null}
      {!!w.grid?.length && (
        <>
          {w.blocks?.length ? <BlockTable blocks={w.blocks} /> : null}
          {[...new Set(w.grid.map((c) => c.size))].sort((a, b) => (a === 10 ? -1 : b === 10 ? 1 : a - b)).map((size) => (
            <GridTable key={size} cells={w.grid!} size={size} pools={w.pools} pick={w.pick?.id} />
          ))}
          <p className="mt-1 text-[11px] text-ink-3">Each cell: R a trade after costs at that size · t · R a month. Green = solid on its own (+{w.rule.netR}R, t {w.rule.t}+, {w.rule.n}+ trades, {(w.rule as { pool?: number }).pool ?? 50}+ stocks a day, exam profitable). Outlined = the pick. Stocks a day in red: too few to judge.</p>
        </>
      )}
      {w.checkList ? (
        <p className="mt-2 text-[11px] text-ink-2">Rule fixed before the run: {w.checkList.map((c) => `${yes(c.ok)} ${c.label}`).join(' · ')}.</p>
      ) : <p className="mt-2 text-[11px] text-ink-2">
        Rule fixed before the run: {yes(w.checks.floor)} a version clears {rr(w.rule.netR)} a trade, t {w.rule.t}+, {w.rule.n}+ trades · {yes(w.checks.beatsNoise)} its average over the draws beats the control&apos;s best draw · {yes(w.checks.moreTotalR)} more R in total · {yes(w.checks.placeboClean)} the placebo shows no edge.
      </p>}
      {w.goal && (
        <p className="mt-2 text-xs text-ink-2">
          Against the ₹1–1.5 lakh a month goal (in total, not per trade): <span className={`font-bold ${w.goal.perMonth >= 100000 ? 'text-data-green' : ''}`}>₹{w.goal.perMonth.toLocaleString('en-IN')} a month</span> at ₹{(w.goal.position ?? 1_000_000) / 100_000} lakh positions
          {' '}(~₹{(w.goal.riskPerTrade ?? 0).toLocaleString('en-IN')} risk a trade, {w.goal.tradesPerMonth} trades a month)
          {w.goal.positionForGoal ? ` · ₹1 lakh a month needs ~₹${(w.goal.positionForGoal / 100000).toFixed(1)} lakh positions${w.goal.positionForHigh ? `, ₹1.5 lakh ~₹${(w.goal.positionForHigh / 100000).toFixed(1)} lakh` : ''} (bigger orders cost more impact: see the size ladder)` : ' · not profitable at this size'}.
        </p>
      )}
      <p className="mt-1 font-mono text-[11px] text-ink-3">₹250–340 draws: {draws(w.narrowDraws)}<br />Wide draws: {draws(w.wideDraws)}{w.wideMean !== null ? ` (average ${rr(w.wideMean)})` : ''}</p>
    </Card>
  );
}

/** saves the iteration open on the page, every version, as one Markdown file to attach in a chat with Claude */
function DownloadResults({ ml }: { ml: Ml }) {
  const save = () => {
    const blob = new Blob([mlToMarkdown(ml as unknown as ExportMl)], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = exportFileName(ml);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <button onClick={save} className="flex h-10 items-center gap-2 rounded-xl border border-brand-accent px-4 text-xs font-black text-brand-accent">
      Download iteration {ml.iteration} (all versions, .md)
    </button>
  );
}

/** saves every iteration Algo Lab has filed, every run and every version, as one Markdown file (for a review of all of them) */
function DownloadAll() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/algo/export', { cache: 'no-store' });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message ?? `HTTP ${r.status}`);
      const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'algo-lab-all-iterations.md';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await r.blob());
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <button onClick={save} disabled={busy} className="flex h-10 items-center gap-2 rounded-xl border border-brand-accent px-4 text-xs font-black text-brand-accent disabled:opacity-50">
        {busy ? 'Gathering every iteration…' : 'Download every iteration (.md)'}
      </button>
      {err && <p className="text-[11px] text-data-red-text">{err}</p>}
    </div>
  );
}

export default function AlgoPage() {
  const [ml, setMl] = useState<Ml | null | undefined>(undefined);
  const [history, setHistory] = useState<Head[]>([]);
  const [live, setLive] = useState<Live | null>(null);
  const [run, setRun] = useState<string | null>(null); // null until the address is read; '' = the latest
  const [reload, setReload] = useState(0); // a finished wide run: read the iterations again
  const [pick, setPick] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { setRun(new URLSearchParams(window.location.search).get('run') ?? ''); }, []);
  useEffect(() => {
    if (run === null) return;
    setMl(undefined); setErr(''); setPick('');
    fetch(`/api/algo${run ? `?run=${encodeURIComponent(run)}` : ''}`, { cache: 'no-store' }).then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.message ?? `HTTP ${r.status}`);
      setMl(j.ml ? relabelSized(j.ml as Ml) : j.ml); setHistory(j.history ?? []); setLive(j.live ?? null);
    }).catch((e) => setErr((e as Error).message));
  }, [run, reload]);
  const open = (id: string) => {
    window.history.replaceState(null, '', id ? `?run=${encodeURIComponent(id)}` : window.location.pathname);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setRun(id);
  };
  const v2 = ml && ml.v === 2 ? ml : undefined;
  const s = v2 ? v2.strategies.find((x) => x.id === (pick || v2.best)) ?? v2.strategies[0] : undefined;
  return (
    <div className="min-h-screen bg-brand-bg text-ink font-sans pb-24">
      <div className="page-shell pt-6 space-y-4">
        <header className="border-b border-line pb-3">
          <h1 className="text-2xl font-black tracking-tighter">Algo Lab</h1>
          <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-ink-3">Machine learning on every stock, every 10 minutes · trained on the past, tested month by month on what it had not seen</p>
        </header>
        {(history.length > 0 || live) && <Picker history={history} live={live} ml={ml} run={run ?? ''} open={open} />}
        {(ml || history.length > 0) && <div className="flex flex-wrap justify-end gap-2">{ml && <DownloadResults ml={ml} />}<DownloadAll /></div>}
        <RunIterationCard onDone={() => setReload((n) => n + 1)} />
        {err && <p className="text-xs text-data-red-text">{err}</p>}
        {ml === undefined && !err && <p className="flex items-center gap-2 text-xs text-ink-3"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>}
        {ml === null && <Card title="No results yet" sub="Made by the backtest run: press Re-run on My Analysis → My Setups. The model step adds about an hour after the backtest."><span /></Card>}
        {ml && ml.v === 3 && ml.iter31 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter31Card it={ml.iter31} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter29 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter29Card it={ml.iter29} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter28 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter28Card it={ml.iter28} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter27 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter27Card it={ml.iter27} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter26 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter26Card it={ml.iter26} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter25 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter25Card it={ml.iter25} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter24 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter24Card it={ml.iter24} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter23 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter23Card it={ml.iter23} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter22 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter22Card it={ml.iter22} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter21 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter21Card it={ml.iter21} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter20 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter20Card it={ml.iter20} />
          </>
        )}
        {ml && ml.v === 3 && ml.iter19 && (
          <>
            <Card title={`${iterLabel(ml.iteration, ml.runId)}: what changed`} sub={`${ml.period ? `${fmtDate(ml.period.from)} – ${fmtDate(ml.period.to)} · ` : ''}${ml.stocks ?? '–'} stocks · daily candles`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{(ml.changes ?? []).map((c) => <li key={c}>{c}</li>)}</ul>
              {ml.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(ml.code)} (also tagged algo-iter-{ml.iteration}-{ml.runId} on GitHub).</p>}
            </Card>
            <Iter19Card it={ml.iter19} />
          </>
        )}
        {ml && !v2 && ml.v !== 3 && <Card title="This run was made by iteration 1" sub="Press Re-run on My Analysis → My Setups to run iteration 2. Its headline is in the table below."><span /></Card>}
        {v2 && s && (
          <>
            <Card title={`Iteration ${v2.iteration}: what changed`} sub={`${fmtDate(v2.period.from)} – ${fmtDate(v2.period.to)} · ${v2.stocks} stocks · ${v2.rows.toLocaleString('en-IN')} moments (every 10-min close 09:35–14:45) · exam months from ${mon(v2.examFrom)}`}>
              <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{v2.changes.map((c) => <li key={c}>{c}</li>)}</ul>
              {v2.code && <p className="mt-1 text-[11px] text-ink-3">Code version {codeLink(v2.code)} (also tagged algo-iter-{v2.iteration}-{v2.runId} on GitHub).</p>}
              <p className="mt-2 text-[11px] text-ink-3">
                Every trade: entry 1 tick worse than the 10-min close, stops fill 1 tick worse, targets only when traded through, Dhan&apos;s charges at ₹{v2.setup.riskInr} risk.
                Each month: models trained on up to {v2.setup.trainMonths} months before it, the bar to trade set on the {v2.setup.valMonths} months just before (with models that never saw them), then the month traded blind.
                At most one trade per stock a day, {v2.setup.maxPerSide} a side and {v2.setup.maxPerDay} a day. For reference, iteration 1&apos;s tight bracket taken blindly: {rr(v2.baselineTight.long)} long / {rr(v2.baselineTight.short)} short.
              </p>
            </Card>
            <WideCard ml={v2} />
            {v2.iter17 && <Iter17Card it={v2.iter17} onPick={(id) => setPick(id)} />}
            {v2.iter18 && <Iter18Card it={v2.iter18} onPick={(id) => setPick(id)} />}
            {(Array.isArray(v2.untouched) ? v2.untouched : v2.untouched ? [v2.untouched] : []).filter((u) => !v2.wide && !['f1055', 'fCap3', 'fCap2', 'fStrict', 'vAll', 'v3m', 'v5m', 'v7m', 'v10m'].includes(u.id)).map((u) => <UntouchedCard key={u.id} u={u} />)}
            {v2.noise && v2.noise.draws.length > 1 && (
              <Card title="How much is luck in the training?" sub={`The locked strategy trained ${v2.noise.draws.length} times with different random draws (same data, same rules). The spread is the noise: differences smaller than this between iterations mean nothing.`}>
                <p className="text-sm">Decide months: <b className="font-mono">{rr(v2.noise.devMin)} to {rr(v2.noise.devMax)}</b> a trade (average {rr(v2.noise.devMean)}).</p>
                <p className="mt-1 font-mono text-[11px] text-ink-2">{v2.noise.draws.map((d) => `${d.draw}: ${rr(d.devNetR)} (t ${fx(d.devT)}, ${d.devGreen[0]}/${d.devGreen[1]} green)`).join(' · ')}</p>
              </Card>
            )}
            <CapCard ml={v2} />
            <LiquidityCard ml={v2} />
            {v2.strategies.some((x) => x.id === 'fCap2') && <LiveFillsCard ml={v2} />}
            <div className="flex flex-wrap gap-2">
              {v2.strategies.map((x) => (
                <button key={x.id} onClick={() => setPick(x.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-bold ${x.id === s.id ? 'border-brand-accent bg-brand-accent/15 text-brand-accent' : 'border-line text-ink-2'}`}>
                  {x.name} <span className={`font-mono ${tone(x.dev.netR, x.dev.n > 0)}`}>{x.dev.n ? rr(x.dev.netR) : '–'}</span>
                </button>
              ))}
            </div>
            <StrategyView s={s} ml={v2} />
          </>
        )}
        <History history={history} active={live?.iteration ?? null} viewing={ml?.runId} open={open} />
      </div>
    </div>
  );
}
