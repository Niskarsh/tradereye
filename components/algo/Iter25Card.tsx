"use client";
import React from 'react';
import { Card } from '@/components/setups/parts';
import type { Iter25 } from '@/lib/ml/iter25Result';
import type { I23Money } from '@/lib/ml/iter23Result';

/** Iteration 25's result: multi-day B managed seven ways at ₹20,000, and the last intraday pyramid try */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const inr = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const cell = (m?: I23Money | null) => (m && m.n ? `${inr(m.perTrade)} (${m.n})` : '–');

export function Iter25Card({ it }: { it: Iter25 }) {
  const d = it.daily, x = it.intraday;
  return (
    <>
      <Card title="Iteration 25, multi-day: B managed seven ways" sub={d ? `The same entries (one start model on B: 2-unit first stop) for every version, so only the management differs. ${d.candidates.toLocaleString('en-IN')} liquid stock-days.` : ''}>
        {!d && <p className="text-xs text-data-red-text">{it.dailyMissing ?? 'The multi-day part is missing.'}</p>}
        {d && (
          <>
            <p className={`text-sm font-bold ${d.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{d.verdict.message}</p>
            {Object.entries(d.modes).map(([mode, mname]) => (
              <div key={mode} className="mt-3 overflow-x-auto">
                <p className="text-[11px] font-black text-ink-2">{mname}{d.adding[mode] ? ` · adding to winners ${d.adding[mode].works ? 'works here' : 'does not beat one piece / full size here'}` : ''}</p>
                <table className="w-full min-w-[900px] text-xs"><thead><tr className={HEAD}>
                  <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Decide ₹ a trade</th><th className={TH}>t</th><th className={TH}>₹ / month (all)</th>
                  <th className={TH}>Exam</th><th className={TH}>Untouched</th><th className={TH}>Above random</th><th className={TH}>Draws</th><th className={TH}>Held</th><th className={TH}>Rule</th>
                </tr></thead><tbody>
                  {d.table.filter((r) => r.mode === mode).map((r) => (
                    <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${d.verdict.pick === r.id ? 'bg-data-green/10' : ''}`}>
                      <td className="px-2 py-1.5 font-sans">{d.versions[r.version] ?? r.version}</td>
                      <td className={`${TH} ${tone(r.periods.dev.pyramid.perTrade)}`}>{cell(r.periods.dev.pyramid)}</td>
                      <td className={TH}>{fx(r.periods.dev.pyramid.t)}</td>
                      <td className={`${TH} font-bold ${tone(r.periods.all.pyramid.perMonth)}`}>{inr(r.periods.all.pyramid.perMonth)}</td>
                      <td className={`${TH} ${tone(r.periods.exam.pyramid.perTrade, r.periods.exam.pyramid.n > 0)}`}>{cell(r.periods.exam.pyramid)}</td>
                      <td className={`${TH} ${tone(r.periods.untouched.pyramid.perTrade, r.periods.untouched.pyramid.n > 0)}`}>{cell(r.periods.untouched.pyramid)}</td>
                      <td className={TH}>{inr(r.periods.dev.vsRandom.perTrade)} <span className="text-ink-3">t {fx(r.periods.dev.vsRandom.t)}</span></td>
                      <td className={TH}>{Object.values(r.draws).map((v) => inr(v)).join(' · ')}</td>
                      <td className={TH}>{fx(r.holdDays)}d</td>
                      <td className={TH}>{r.version === 'B2-1' || r.version === 'B2-F' ? 'compare' : r.pass ? 'Pass' : `${r.checks.filter((c) => !c.ok).length} ✗`}</td>
                    </tr>
                  ))}
                </tbody></table>
              </div>
            ))}
          </>
        )}
      </Card>
      <Card title="Iteration 25, intraday: the last pyramid try" sub="A unit of ½ the usual daily range; equal adds (H), adds of ½ and ¼ (HD), busy stocks only (HG). ₹1 lakh at 5×, both sides, 09:25–10:55.">
        {!x && <p className="text-xs text-data-red-text">{it.intradayMissing ?? 'The intraday part is missing.'}</p>}
        {x && (
          <>
            <p className={`text-sm font-bold ${x.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{x.verdict.message}</p>
            <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[820px] text-xs"><thead><tr className={HEAD}>
              <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Decide ₹ a trade</th><th className={TH}>t</th><th className={TH}>₹ / month</th><th className={TH}>Exam</th><th className={TH}>Untouched</th><th className={TH}>Above random</th><th className={TH}>Rule</th>
            </tr></thead><tbody>
              {x.table.map((r) => (
                <tr key={r.id} className="border-b border-line/60 font-mono tabular-nums">
                  <td className="px-2 py-1.5 font-sans">{r.name}</td>
                  <td className={`${TH} ${tone(r.dev.pyramid.perTrade)}`}>{cell(r.dev.pyramid)}</td><td className={TH}>{fx(r.dev.pyramid.t)}</td>
                  <td className={`${TH} ${tone(r.all.pyramid.perMonth)}`}>{inr(r.all.pyramid.perMonth)}</td>
                  <td className={TH}>{cell(r.exam.pyramid)}</td><td className={TH}>{cell(r.untouched)}</td>
                  <td className={TH}>{inr(r.dev.vsRandom.perTrade)} <span className="text-ink-3">t {fx(r.dev.vsRandom.t)}</span></td>
                  <td className={TH}>{r.pass ? 'Pass' : `${r.checks.filter((c) => !c.ok).length} ✗`}</td>
                </tr>
              ))}
            </tbody></table></div>
          </>
        )}
      </Card>
    </>
  );
}
