"use client";
import React from 'react';
import { Card, rr } from '@/components/setups/parts';
import type { Iter26 } from '@/lib/ml/iter26';

/** Iteration 26's result: refining W on the daily list (control C = iteration 24's L50) */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const inr = (x: number | null | undefined) => (x == null ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);

export function Iter26Card({ it }: { it: Iter26 }) {
  const rule = (id: string) => {
    if (id === it.control) return 'control';
    if (id === it.reference) return 'reference';
    const v = it.versions.find((y) => y.id === id);
    return v?.pass ? 'Pass' : `${v?.checks.filter((c) => !c.ok).length ?? 0} ✗`;
  };
  return (
    <Card title={it.check ? 'Iteration 26: the 15:09 exit re-check' : 'Iteration 26: refining W on the daily list'} sub={it.check ? `15:09 re-check: iteration 26's C and TP2 trades ridden again with the last exit at 15:09. The 15:15 ride redone matched the run on ${(it.check.matched * 100).toFixed(1)}% of ${it.check.trades} trades.` : `Control C: W on the day's best 50 (iteration 24), flat ₹300. Sizing was tested on ${it.stages.base}, the streak cuts on ${it.stages.sizing}. R is in ₹300 units (a 1.5× trade that hits its stop is −1.5R).`}>
      <p className={`text-sm font-bold ${it.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{it.verdict.message}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[980px] text-xs"><thead><tr className={HEAD}>
          <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Decide R / month</th><th className={TH}>t</th><th className={TH}>R / month</th>
          <th className={TH}>Exam R / month</th><th className={TH}>Untouched</th><th className={TH}>5 draws (decide R / month)</th><th className={TH}>Deepest drop</th><th className={TH}>Avg size</th><th className={TH}>₹ / month</th><th className={TH}>Rule</th>
        </tr></thead><tbody>
          {it.table.map((r) => (
            <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${it.verdict.pick === r.id ? 'bg-data-green/10' : ''}`}>
              <td className="px-2 py-1.5 font-sans">{r.name}</td>
              <td className={`${TH} ${tone(r.dev.rMonth)}`}>{fx(r.dev.rMonth, 2)} <span className="text-ink-3">({r.dev.n})</span></td>
              <td className={TH}>{fx(r.dev.t)}</td>
              <td className={`${TH} font-bold ${tone(r.all.rMonth)}`}>{fx(r.all.rMonth, 2)}</td>
              <td className={`${TH} ${tone(r.exam.rMonth, r.exam.n > 0)}`}>{r.exam.n ? fx(r.exam.rMonth, 2) : '–'}</td>
              <td className={`${TH} ${tone(r.untouched.netR, r.untouched.n > 0)}`}>{r.untouched.n ? `${rr(r.untouched.netR)} (${r.untouched.n})` : '–'}</td>
              <td className={TH}>{Object.values(r.draws).map((d) => fx(d, 2)).join(' · ') || '–'}</td>
              <td className={TH}>{fx(r.all.maxDD)}R</td>
              <td className={TH}>{r.size ? `${fx(r.size.mean, 2)}× (max ${fx(r.size.max, 2)}×)` : '1×'}</td>
              <td className={`${TH} ${tone(r.money.perMonth)}`}>{inr(r.money.perMonth)}</td>
              <td className={TH}>{rule(r.id)}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
      <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{it.versions.map((v) => <li key={v.id}><b>{v.name}</b>: {v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}</li>)}</ul>
    </Card>
  );
}
