"use client";
import React from 'react';
import { Card } from '@/components/setups/parts';
import type { Iter29 } from '@/lib/ml/iter29Result';
import type { I23Money } from '@/lib/ml/iter23Result';

/** Iteration 29's result: iteration 25's multi-day pass at ₹20,000, cash first; MTF only as a comparison */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const inr = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const cell = (m?: I23Money | null) => (m && m.n ? `${inr(m.perTrade)} (${m.n})` : '–');

export function Iter29Card({ it }: { it: Iter29 }) {
  const d = it.daily;
  return (
    <Card title="Iteration 29: B with more room at ₹20,000, without a loan" sub={d ? `Same entries as iteration 25 for every version. Only cash rows can pass; MTF is a comparison${d.mtfStocks != null ? ` (${d.mtfStocks.toLocaleString('en-IN')} stocks Dhan funds today)` : ''}.` : ''}>
      {!d && <p className="text-xs text-data-red-text">{it.dailyMissing ?? 'The run did not finish.'}</p>}
      {d && (
        <>
          <p className={`text-sm font-bold ${d.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{d.verdict.message}</p>
          {Object.entries(d.modes).map(([mode, mname]) => (
            <div key={mode} className="mt-3 overflow-x-auto">
              <p className="text-[11px] font-black text-ink-2">{mname}{mode.startsWith('mtf') ? ' · comparison only' : ''}</p>
              <table className="w-full min-w-[900px] text-xs"><thead><tr className={HEAD}>
                <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Decide ₹ a trade</th><th className={TH}>t</th><th className={TH}>₹ / month (all)</th>
                <th className={TH}>Worst drop</th><th className={TH}>Exam</th><th className={TH}>Untouched</th><th className={TH}>Above random</th><th className={TH}>Held</th><th className={TH}>Rule</th>
              </tr></thead><tbody>
                {d.table.filter((r) => r.mode === mode).map((r) => (
                  <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${d.verdict.pick === r.id ? 'bg-data-green/10' : ''}`}>
                    <td className="px-2 py-1.5 font-sans">{d.versions[r.version] ?? r.version}</td>
                    <td className={`${TH} ${tone(r.periods.dev.pyramid.perTrade)}`}>{cell(r.periods.dev.pyramid)}</td>
                    <td className={TH}>{fx(r.periods.dev.pyramid.t)}</td>
                    <td className={`${TH} font-bold ${tone(r.periods.all.pyramid.perMonth)}`}>{inr(r.periods.all.pyramid.perMonth)}</td>
                    <td className={`${TH} ${r.worstDrop > 6000 ? 'text-data-red-text' : ''}`}>{inr(r.worstDrop)} ({fx(r.worstDropPct, 0)}%)</td>
                    <td className={`${TH} ${tone(r.periods.exam.pyramid.perTrade, r.periods.exam.pyramid.n > 0)}`}>{cell(r.periods.exam.pyramid)}</td>
                    <td className={`${TH} ${tone(r.periods.untouched.pyramid.perTrade, r.periods.untouched.pyramid.n > 0)}`}>{cell(r.periods.untouched.pyramid)}</td>
                    <td className={TH}>{inr(r.periods.dev.vsRandom.perTrade)} <span className="text-ink-3">t {fx(r.periods.dev.vsRandom.t)}</span></td>
                    <td className={TH}>{fx(r.holdDays)}d</td>
                    <td className={TH}>{!r.cash ? (r.checks.every((c) => c.ok) ? 'meets' : `${r.checks.filter((c) => !c.ok).length} ✗`) : r.pass ? 'Pass' : `${r.checks.filter((c) => !c.ok).length} ✗`}</td>
                  </tr>
                ))}
              </tbody></table>
            </div>
          ))}
        </>
      )}
    </Card>
  );
}
