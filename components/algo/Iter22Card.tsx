"use client";
import React from 'react';
import { Card, rr } from '@/components/setups/parts';
import type { Iter22 } from '@/lib/ml/iter22';
import { Iter19Card, type Iter19 } from '@/components/algo/Iter19Card';

/** Iteration 22's result: what held up across iterations 1-21, combined (intraday on ₹250-1000, and the results-day swing) */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const inr = (x: number | null | undefined) => (x == null ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);

export function Iter22Card({ it }: { it: Iter22 }) {
  const x = it.intraday;
  return (
    <>
      <Card title="Iteration 22: what held up, combined" sub="Iteration 10's setup exactly as Algo Live trades it, on ₹250–1000 (every stock, and ₹100 crore+ a day) at ₹300 risk and bigger positions, with and without sitting out the week after a −3R week, against Algo Live as now.">
        {!x && <p className="text-xs text-data-red-text">{it.intradayMissing ?? 'The intraday part is missing.'}</p>}
        {x && (
          <>
            <p className={`text-sm font-bold ${x.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{x.verdict.message}</p>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[980px] text-xs"><thead><tr className={HEAD}>
                <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Decide R / trade</th><th className={TH}>t</th><th className={TH}>R / month</th>
                <th className={TH}>Exam R / month</th><th className={TH}>Untouched</th><th className={TH}>5 draws (decide)</th><th className={TH}>Deepest drop</th>
                <th className={TH}>Risk a trade</th><th className={TH}>₹ / month</th><th className={TH}>Rule</th>
              </tr></thead><tbody>
                {x.table.map((r) => {
                  const v = x.versions.find((y) => y.id === r.id);
                  return (
                    <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${x.verdict.pick === r.id ? 'bg-data-green/10' : ''}`}>
                      <td className="px-2 py-1.5 font-sans">{r.name}</td>
                      <td className={`${TH} ${tone(r.dev.netR)}`}>{rr(r.dev.netR)} <span className="text-ink-3">({r.dev.n})</span></td>
                      <td className={TH}>{fx(r.dev.t)}</td>
                      <td className={`${TH} font-bold ${tone(r.all.rMonth)}`}>{fx(r.all.rMonth, 2)}</td>
                      <td className={`${TH} ${tone(r.exam.rMonth, r.exam.n > 0)}`}>{r.exam.n ? fx(r.exam.rMonth, 2) : '–'}</td>
                      <td className={`${TH} ${tone(r.untouched.netR, r.untouched.n > 0)}`}>{r.untouched.n ? `${rr(r.untouched.netR)} (${r.untouched.n})` : '–'}</td>
                      <td className={TH}>{Object.values(r.draws).map((d) => fx(d.dev, 2)).join(' · ') || '–'}</td>
                      <td className={TH}>{fx(r.all.maxDD)}R</td>
                      <td className={TH}>{inr(r.money.riskInr)}</td>
                      <td className={`${TH} ${tone(r.money.perMonth)}`}>{inr(r.money.perMonth)}</td>
                      <td className={TH}>{r.base === x.control ? (r.veto ? '' : 'control') : r.base === 'placebo' ? 'placebo' : v?.pass ? 'Pass' : `${v?.checks.filter((c) => !c.ok).length ?? 0} ✗`}</td>
                    </tr>
                  );
                })}
              </tbody></table>
            </div>
            <p className="text-[11px] text-ink-3">After costs at each version&apos;s size. R / month counts every month, traded or not. Bigger positions pay big-position charges and the market impact of the order; their rupees use a typical stop of {fx(x.stopPct, 2)}% of the price.</p>
            <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{x.versions.map((v) => <li key={v.id}><b>{v.name}</b>: {v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}</li>)}</ul>
          </>
        )}
      </Card>
      {it.swing ? <Iter19Card it={it.swing as unknown as Iter19} swingOnly titlePrefix="Iteration 22, swing (results-day volume, risk-sized)" />
        : <Card title="Iteration 22, swing"><p className="text-xs text-data-red-text">{it.swingMissing ?? 'The swing part is missing.'}</p></Card>}
    </>
  );
}
