"use client";
import React from 'react';
import { Card, rr } from '@/components/setups/parts';
import type { Iter28 } from '@/lib/ml/iter28';

/** Iteration 28's result: TP2 at 2 (control), 3 and 4 trades a day */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const inr = (x: number) => `₹${Math.round(x).toLocaleString('en-IN')}`;

export function Iter28Card({ it }: { it: Iter28 }) {
  const rule = (id: string) => { if (id === it.control) return 'control'; const v = it.versions.find((y) => y.id === id); return v?.pass ? 'Pass' : `${v?.checks.filter((c) => !c.ok).length ?? 0} ✗`; };
  return (
    <Card title="Iteration 28: TP2 with more trades a day" sub="TP2 (the day's best 50, 2R target) at 2 (control), 3 and 4 trades a day, first come first served. R is in units of a trade's risk; capital at ₹300 risk on the worst day, growing in step with the risk.">
      <p className={`text-sm font-bold ${it.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{it.verdict.message}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[900px] text-xs"><thead><tr className={HEAD}>
          <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Decide R / month</th><th className={TH}>R / trade</th><th className={TH}>t</th><th className={TH}>R / month</th>
          <th className={TH}>Exam R / month</th><th className={TH}>Untouched</th><th className={TH}>5 draws (decide R / month)</th><th className={TH}>Deepest drop</th><th className={TH}>Trades a day</th><th className={TH}>Capital at ₹300</th><th className={TH}>Rule</th>
        </tr></thead><tbody>
          {it.table.map((r) => (
            <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${it.verdict.pick === r.id ? 'bg-data-green/10' : ''}`}>
              <td className="px-2 py-1.5 font-sans">{r.name}</td>
              <td className={`${TH} ${tone(r.dev.rMonth)}`}>{fx(r.dev.rMonth)} <span className="text-ink-3">({r.dev.n})</span></td>
              <td className={TH}>{rr(r.dev.netR)}</td>
              <td className={TH}>{fx(r.dev.t, 1)}</td>
              <td className={`${TH} font-bold ${tone(r.all.rMonth)}`}>{fx(r.all.rMonth)}</td>
              <td className={`${TH} ${tone(r.exam.rMonth, r.exam.n > 0)}`}>{r.exam.n ? fx(r.exam.rMonth) : '–'}</td>
              <td className={`${TH} ${tone(r.untouched.netR, r.untouched.n > 0)}`}>{r.untouched.n ? `${rr(r.untouched.netR)} (${r.untouched.n})` : '–'}</td>
              <td className={TH}>{Object.values(r.draws).map((d) => fx(d)).join(' · ') || '–'}</td>
              <td className={TH}>{fx(r.all.maxDD, 1)}R</td>
              <td className={TH}>{fx(r.perDay.mean, 1)} (max {r.perDay.max})</td>
              <td className={TH}>{inr(r.capitalPer300)}</td>
              <td className={TH}>{rule(r.id)}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
      <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{it.versions.map((v) => <li key={v.id}><b>{v.name}</b>: {v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}</li>)}</ul>
    </Card>
  );
}
