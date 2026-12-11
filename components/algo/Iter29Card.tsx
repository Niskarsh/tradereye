"use client";
import React from 'react';
import { Card, rr } from '@/components/setups/parts';
import type { Iter29 } from '@/lib/ml/iter29';

/** Iteration 28's result: TP2 at 2 (control), 3 and 4 trades a day */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));

export function Iter29Card({ it }: { it: Iter29 }) {
  const rule = (id: string) => { if (it.controls.includes(id)) return 'control'; const v = it.versions.find((y) => y.id === id); return v?.pass ? 'Pass' : `${v?.checks.filter((c) => !c.ok).length ?? 0} ✗`; };
  return (
    <Card title="Iteration 29: which stock gets a slot" sub="TP2 at 2 and at 4 a day: when more stocks clear the bar at a close than there are free slots, taken by prediction (control), by the morning list's rank, or by a blend. R is in units of a trade's risk.">
      <p className={`text-sm font-bold ${it.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{it.verdict.message}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[900px] text-xs"><thead><tr className={HEAD}>
          <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Decide R / month</th><th className={TH}>R / trade</th><th className={TH}>t</th><th className={TH}>R / month</th>
          <th className={TH}>Exam R / month</th><th className={TH}>Untouched</th><th className={TH}>5 draws (decide R / month)</th><th className={TH}>Deepest drop</th><th className={TH}>Trades a day</th><th className={TH}>Trades differing</th><th className={TH}>Rule</th>
        </tr></thead><tbody>
          {it.table.map((r) => (
            <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${Object.values(it.picks).includes(r.id) ? 'bg-data-green/10' : ''}`}>
              <td className="px-2 py-1.5 font-sans">{r.name}</td>
              <td className={`${TH} ${tone(r.dev.rMonth)}`}>{fx(r.dev.rMonth)} <span className="text-ink-3">({r.dev.n})</span></td>
              <td className={TH}>{rr(r.dev.netR)}</td>
              <td className={TH}>{fx(r.dev.t, 1)}</td>
              <td className={`${TH} font-bold ${tone(r.all.rMonth)}`}>{fx(r.all.rMonth)}</td>
              <td className={`${TH} ${tone(r.exam.rMonth, r.exam.n > 0)}`}>{r.exam.n ? fx(r.exam.rMonth) : '–'}</td>
              <td className={`${TH} ${tone(r.untouched.netR, r.untouched.n > 0)}`}>{r.untouched.n ? `${rr(r.untouched.netR)} (${r.untouched.n})` : '–'}</td>
              <td className={TH}>{Object.values(r.draws).map((d) => fx(d)).join(' · ') || '–'}</td>
              <td className={TH}>{fx(r.all.maxDD, 1)}R</td>
              <td className={TH}>{r.cap}</td>
              <td className={TH}>{(r.differs * 100).toFixed(1)}%</td>
              <td className={TH}>{rule(r.id)}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
      <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{it.versions.map((v) => <li key={v.id}><b>{v.name}</b>: {v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}</li>)}</ul>
    </Card>
  );
}
