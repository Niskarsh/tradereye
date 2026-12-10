"use client";
import React from 'react';
import { Card } from '@/components/setups/parts';
import type { Iter27 } from '@/lib/ml/iter27';

/** Iteration 27's result: how far TP2 scales (charges, market impact and capital at each risk size; C alongside) */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const inr = (x: number | null | undefined) => (x == null ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);
const pct = (x: number | null | undefined) => (x == null ? '–' : `${(x * 100).toFixed(x < 0.001 ? 3 : 2)}%`);

export function Iter27Card({ it }: { it: Iter27 }) {
  const rule = (id: string) => { const v = it.versions.find((y) => y.id === id); return v ? (v.pass ? 'Pass' : `${v.checks.filter((c) => !c.ok).length} ✗`) : 'C (same size)'; };
  return (
    <Card title="Iteration 27: how far TP2 scales" sub="Iteration 26's very trades, out by 15:09, at each risk size with that size's charges, the market impact of the order and the capital the day's positions need (5× margin). R is in units of that size's risk.">
      <p className={`text-sm font-bold ${it.verdict.outcome === 'scales' ? 'text-data-green' : 'text-data-red-text'}`}>{it.verdict.message}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[980px] text-xs"><thead><tr className={HEAD}>
          <th className="px-2 py-1.5 text-left">Size · version</th><th className={TH}>Decide R / month</th><th className={TH}>R / month</th><th className={TH}>Exam R / month</th>
          <th className={TH}>5 draws (decide R / month)</th><th className={TH}>Deepest drop</th><th className={TH}>₹ / month</th><th className={TH}>Capital (max · 95% of days)</th><th className={TH}>Order vs turnover (median · max)</th><th className={TH}>Rule</th>
        </tr></thead><tbody>
          {it.table.map((r) => (
            <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${it.verdict.pick === r.id ? 'bg-data-green/10' : ''} ${r.version === 'C' ? 'text-ink-3' : ''}`}>
              <td className="px-2 py-1.5 font-sans">{r.name}</td>
              <td className={`${TH} ${tone(r.dev.rMonth)}`}>{fx(r.dev.rMonth)} <span className="text-ink-3">({r.dev.n})</span></td>
              <td className={`${TH} font-bold ${tone(r.all.rMonth)}`}>{fx(r.all.rMonth)}</td>
              <td className={`${TH} ${tone(r.exam.rMonth, r.exam.n > 0)}`}>{r.exam.n ? fx(r.exam.rMonth) : '–'}</td>
              <td className={TH}>{Object.values(r.draws).map((d) => fx(d)).join(' · ') || '–'}</td>
              <td className={TH}>{fx(r.all.maxDD, 1)}R</td>
              <td className={`${TH} ${tone(r.money.perMonth)}`}>{inr(r.money.perMonth)}</td>
              <td className={TH}>{inr(r.capital.max)} · {inr(r.capital.p95)}</td>
              <td className={TH}>{pct(r.orderShare.median)} · {pct(r.orderShare.max)}</td>
              <td className={TH}>{rule(r.id)}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
      <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{it.versions.map((v) => <li key={v.id}><b>{v.name}</b>: {v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}</li>)}</ul>
    </Card>
  );
}
