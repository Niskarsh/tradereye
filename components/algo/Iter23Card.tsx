"use client";
import React from 'react';
import { Card } from '@/components/setups/parts';
import type { I23Block, I23Money, I23Weight, Iter23 } from '@/lib/ml/iter23Result';

/** Iteration 23's result: the move-first search at ₹20,000, intraday and multi-day */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const inr = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));

function Money({ m }: { m?: I23Money }) {
  if (!m) return <td className={TH}>–</td>;
  return <td className={`${TH} ${tone(m.perMonth)}`}>{inr(m.perMonth)} <span className="text-ink-3">({m.n})</span></td>;
}

function Weights({ title, rows }: { title: string; rows?: I23Weight[] }) {
  if (!rows?.length) return null;
  return (
    <div className="min-w-[260px] flex-1">
      <p className="text-[11px] font-black text-ink-2">{title}</p>
      <table className="w-full text-[11px]"><thead><tr className={HEAD}><th className="px-1 py-1 text-left">Fact</th><th className={TH}>Bottom fifth</th><th className={TH}>Top fifth</th><th className={TH}>Lift</th></tr></thead>
        <tbody>{rows.slice(0, 10).map((w) => (
          <tr key={w.fact} className="border-b border-line/60 font-mono tabular-nums"><td className="px-1 py-1 font-sans">{w.fact}</td>
            <td className={TH}>{(w.low * 100).toFixed(1)}%</td><td className={TH}>{(w.high * 100).toFixed(1)}%</td><td className={`${TH} ${tone(w.lift)}`}>{fx(w.lift, 2)}</td></tr>
        ))}</tbody></table>
    </div>
  );
}

function Block({ name, b, checks }: { name: string; b: Record<string, I23Block>; checks?: { label: string; ok: boolean }[] }) {
  const parts: [string, string][] = [['dev', 'Decide'], ['exam', 'Exam'], ['untouched', 'Untouched'], ['shadow', 'Shadow']];
  return (
    <>
      {parts.filter(([k]) => b[k]).map(([k, label]) => (
        <tr key={k} className="border-b border-line/60 font-mono tabular-nums">
          <td className="px-2 py-1.5 font-sans">{k === 'dev' ? <b>{name}</b> : ''} <span className="text-ink-3">{label}</span></td>
          <td className={`${TH} ${tone(b[k].pyramid.perTrade)}`}>{inr(b[k].pyramid.perTrade)} <span className="text-ink-3">t {fx(b[k].pyramid.t)}</span></td>
          <Money m={b[k].pyramid} /><Money m={b[k].onePiece} /><Money m={b[k].fullSize} /><Money m={b[k].candleTrail ?? b[k].tenDayLowTrail} />
          <td className={TH}>{inr(b[k].randomPerTrade)}</td>
          <td className={TH}>{k === 'dev' && checks ? (checks.every((c) => c.ok) ? 'Pass' : `${checks.filter((c) => !c.ok).length} ✗`) : ''}</td>
        </tr>
      ))}
    </>
  );
}

const HEADER = (
  <tr className={HEAD}><th className="px-2 py-1.5 text-left">Version · period</th><th className={TH}>₹ a trade (pyramid)</th><th className={TH}>₹ / month: pyramid</th>
    <th className={TH}>One piece</th><th className={TH}>Full size at once</th><th className={TH}>Other trail</th><th className={TH}>Random, ₹ a trade</th><th className={TH}>Rule</th></tr>
);

export function Iter23Card({ it }: { it: Iter23 }) {
  const x = it.intraday, d = it.daily;
  return (
    <>
      <Card title="Iteration 23, intraday: the move-first search" sub="₹20,000 at 5× (₹1 lakh), both sides, ₹250–1000 stocks, entries 09:25–10:55. Ranked by what the pyramid made (2 adds at most, stops to break-even first, then a 1-unit trail; out by 15:09). Every amount after Dhan's charges.">
        {!x && <p className="text-xs text-data-red-text">{it.intradayMissing ?? 'The intraday part is missing.'}</p>}
        {x && (
          <>
            <p className={`text-sm font-bold ${x.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{x.verdict.message}</p>
            <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[900px] text-xs"><thead>{HEADER}</thead><tbody>
              {x.table.map((r) => <Block key={r.id} name={r.name} b={{ dev: r.dev, exam: r.exam, shadow: r.shadow, ...(r.untouched ? { untouched: { pyramid: r.untouched, randomPerTrade: null, vsRandom: { perTrade: 0, t: 0 } } } : {}) }} checks={r.checks} />)}
            </tbody></table></div>
            <p className="text-[11px] text-ink-3">&quot;Other trail&quot; = the pyramid with its stop under the last completed 10-min candle instead of 1 unit behind the best price. Moves (2+ units before the 1-unit give-back): {Object.entries(x.moveRate ?? {}).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}%`).join(' · ')} of moments.</p>
            <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{x.table.map((r) => <li key={r.id}><b>{r.id}</b>: {r.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')} {r.addingWorks == null ? '' : `· adding to winners ${r.addingWorks ? 'works' : 'does not beat one piece / full size'} here`}</li>)}</ul>
            <div className="mt-2 flex flex-wrap gap-4">{Object.entries(x.weights ?? {}).map(([k, w]) => <Weights key={k} title={`What came before a move (${k})`} rows={w} />)}</div>
          </>
        )}
      </Card>
      <Card title="Iteration 23, multi-day: the move-first search" sub={d ? `Delivery longs on every liquid NSE stock (${d.candidates.toLocaleString('en-IN')} stock-days). ${d.modes.cash}; ${d.modes.mtf}. Unit = the usual daily range.` : ''}>
        {!d && <p className="text-xs text-data-red-text">{it.dailyMissing ?? 'The multi-day part is missing.'}</p>}
        {d && (
          <>
            <p className={`text-sm font-bold ${d.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{d.verdict.message}</p>
            <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[900px] text-xs"><thead>{HEADER}</thead><tbody>
              {d.table.map((r) => <Block key={r.id} name={r.name} b={r.periods} checks={r.checks} />)}
            </tbody></table></div>
            <p className="text-[11px] text-ink-3">&quot;Other trail&quot; = under the lowest low of the 10 sessions before. Moves: A {(d.moveRate.A * 100).toFixed(1)}%, B {(d.moveRate.B * 100).toFixed(1)}% of stock-days; a move&apos;s size (units): median {fx(d.moveSize['0.5'])}, top quarter {fx(d.moveSize['0.75'])}, top tenth {fx(d.moveSize['0.9'])}.</p>
            <p className="mt-2 text-xs font-bold text-ink-2">The end: {d.end.message}</p>
            <div className="mt-2 flex flex-wrap gap-4">
              <Weights title="What came before a move (A)" rows={d.weights.A} />
              <Weights title="What came before a move (B)" rows={d.weights.B} />
              <Weights title="What the day a move peaked looked like" rows={d.end.facts} />
            </div>
          </>
        )}
      </Card>
    </>
  );
}
