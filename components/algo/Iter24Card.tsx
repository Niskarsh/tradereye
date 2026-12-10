"use client";
import React from 'react';
import { Card, rr } from '@/components/setups/parts';
import type { Iter24 } from '@/lib/ml/iter24';

/** Iteration 24's result: the daily list on W (widen the pool, then shrink it to where the edge lives) */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const inr = (x: number | null | undefined) => (x == null ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);

export function Iter24Card({ it }: { it: Iter24 }) {
  return (
    <Card title="Iteration 24: the daily list" sub={`W (iteration 10's setup, every ₹250–1000 stock, ₹300 risk, 2 a day) trading only the day's best 30 / 50 / 100, ranked before the open. The full list averages ${fx(it.stocksPerDay, 0)} stocks a day.`}>
      <p className={`text-sm font-bold ${it.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{it.verdict.message}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[900px] text-xs"><thead><tr className={HEAD}>
          <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Decide R / trade</th><th className={TH}>t</th><th className={TH}>R / month</th>
          <th className={TH}>Exam R / month</th><th className={TH}>Untouched</th><th className={TH}>5 draws (decide)</th><th className={TH}>Deepest drop</th><th className={TH}>₹ / month @ ₹300</th><th className={TH}>Rule</th>
        </tr></thead><tbody>
          {it.table.map((r) => {
            const v = it.versions.find((y) => y.id === r.id);
            return (
              <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${it.verdict.pick === r.id ? 'bg-data-green/10' : ''}`}>
                <td className="px-2 py-1.5 font-sans">{r.name}</td>
                <td className={`${TH} ${tone(r.dev.netR)}`}>{rr(r.dev.netR)} <span className="text-ink-3">({r.dev.n})</span></td>
                <td className={TH}>{fx(r.dev.t)}</td>
                <td className={`${TH} font-bold ${tone(r.all.rMonth)}`}>{fx(r.all.rMonth, 2)}</td>
                <td className={`${TH} ${tone(r.exam.rMonth, r.exam.n > 0)}`}>{r.exam.n ? fx(r.exam.rMonth, 2) : '–'}</td>
                <td className={`${TH} ${tone(r.untouched.netR, r.untouched.n > 0)}`}>{r.untouched.n ? `${rr(r.untouched.netR)} (${r.untouched.n})` : '–'}</td>
                <td className={TH}>{Object.values(r.draws).map((d) => fx(d, 2)).join(' · ') || '–'}</td>
                <td className={TH}>{fx(r.all.maxDD)}R</td>
                <td className={`${TH} ${tone(r.money.perMonth)}`}>{inr(r.money.perMonth)}</td>
                <td className={TH}>{r.id === it.control ? 'control' : r.id.startsWith('R') ? 'random' : v?.pass ? 'Pass' : `${v?.checks.filter((c) => !c.ok).length ?? 0} ✗`}</td>
              </tr>
            );
          })}
        </tbody></table>
      </div>
      <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{it.versions.map((v) => <li key={v.id}><b>{v.name}</b>: {v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}</li>)}</ul>
      {it.weights?.length ? (
        <div className="mt-3">
          <p className="text-[11px] font-black text-ink-2">Where the edge lives: how often W&apos;s short paid that morning, by each daily fact (bottom vs top fifth, decide months)</p>
          <table className="w-full max-w-xl text-[11px]"><thead><tr className={HEAD}><th className="px-1 py-1 text-left">Fact</th><th className={TH}>Bottom fifth</th><th className={TH}>Top fifth</th><th className={TH}>Lift</th></tr></thead>
            <tbody>{it.weights.slice(0, 12).map((w) => (
              <tr key={w.fact} className="border-b border-line/60 font-mono tabular-nums"><td className="px-1 py-1 font-sans">{w.fact}</td>
                <td className={TH}>{(w.low * 100).toFixed(1)}%</td><td className={TH}>{(w.high * 100).toFixed(1)}%</td><td className={`${TH} ${tone(w.lift)}`}>{fx(w.lift, 2)}</td></tr>
            ))}</tbody></table>
        </div>
      ) : null}
    </Card>
  );
}
