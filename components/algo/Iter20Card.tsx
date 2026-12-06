"use client";
import React from 'react';
import { Card, rr } from '@/components/setups/parts';
import type { Iter20 } from '@/lib/ml/iter20';
import { Iter19Card, type Iter19 } from '@/components/algo/Iter19Card';

/** Iteration 20's result: is selectivity the answer (intraday, on iteration 10), and the swing test on corrected data */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const inr = (x: number | null | undefined) => (x == null ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);

export function Iter20Card({ it }: { it: Iter20 }) {
  const intra = it.intraday;
  const score = intra?.score;
  return (
    <>
      <Card title="Iteration 20: is selectivity the answer?" sub="Algo Live as now (iteration 10) against stricter bars set on the 3 months before (never filled first-come; at most 2 a day) and two day-level vetoes. Same models: only how picky it is changes.">
        {!intra && <p className="text-xs text-data-red-text">{it.intradayMissing ?? 'The intraday part is missing.'}</p>}
        {intra && (
          <>
            <p className={`text-sm font-bold ${intra.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{intra.verdict.message}</p>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[980px] text-xs"><thead><tr className={HEAD}>
                <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Trades / week</th><th className={TH}>Decide R / trade</th><th className={TH}>t</th>
                <th className={TH}>Exam R / trade</th><th className={TH}>Untouched</th><th className={TH}>Shadow</th><th className={TH}>5 draws (exam)</th>
                <th className={TH}>R / month</th><th className={TH}>Deepest drop</th><th className={TH}>R per R of drop</th><th className={TH}>₹ / month, same drop</th><th className={TH}>Rule</th>
              </tr></thead><tbody>
                {intra.table.map((r) => {
                  const v = intra.versions.find((x) => x.id === r.id);
                  const ex = Object.values(r.draws).filter((d) => d.examN > 0).map((d) => d.exam);
                  return (
                    <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${intra.verdict.pick === r.id ? 'bg-data-green/10' : ''}`}>
                      <td className="px-2 py-1.5 font-sans">{r.name}</td>
                      <td className={TH}>{fx(r.all.perWeek)}</td>
                      <td className={`${TH} font-bold ${tone(r.dev.netR, r.dev.n > 0)}`}>{rr(r.dev.netR)} <span className="text-ink-3">({r.dev.n})</span></td>
                      <td className={TH}>{fx(r.dev.t)}</td>
                      <td className={`${TH} ${tone(r.exam.netR, r.exam.n > 0)}`}>{r.exam.n ? `${rr(r.exam.netR)} (${r.exam.n})` : '–'}</td>
                      <td className={`${TH} ${tone(r.untouched.netR, r.untouched.n > 0)}`}>{r.untouched.n ? `${rr(r.untouched.netR)} (${r.untouched.n})` : '–'}</td>
                      <td className={TH}>{r.shadow.n ? `${rr(r.shadow.netR)} (${r.shadow.n})` : '–'}</td>
                      <td className={TH}>{ex.length ? `${rr(Math.min(...ex))} to ${rr(Math.max(...ex))}` : '–'}</td>
                      <td className={`${TH} ${tone(r.all.rMonth)}`}>{fx(r.all.rMonth, 2)}</td>
                      <td className={TH}>{fx(r.all.maxDD)}R</td>
                      <td className={`${TH} font-bold`}>{fx(r.all.pain, 2)}</td>
                      <td className={TH}>{inr(r.money.samePainPerMonth)}{r.money.samePainRisk ? <span className="text-ink-3"> @ {inr(r.money.samePainRisk)}</span> : null}</td>
                      <td className={TH}>{r.id === intra.control ? 'control' : v?.pass ? 'Pass' : `${v?.checks.filter((c) => !c.ok).length ?? 0} ✗`}</td>
                    </tr>
                  );
                })}
              </tbody></table>
            </div>
            <p className="text-[11px] text-ink-3">R per R of drop: all R made ÷ the deepest fall along the way (higher = more money for the same pain). ₹ / month, same drop: what it makes if risk a trade is set so its deepest fall equals Algo Live as now&apos;s at ₹300 (risk a trade in grey).</p>
            <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{intra.versions.map((x) => <li key={x.id}><b>{x.name}</b>: {x.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}</li>)}</ul>
          </>
        )}
      </Card>

      {score && (
        <Card title="Does a higher score mean a better trade?" sub="Algo Live as now's own trades in fifths by how far the model's score cleared that month's bar (cut on the decide months). 'Unseen' is the exam, shadow and untouched months together: the model never saw them.">
          <p className={`text-sm font-bold ${score.works ? 'text-data-green' : 'text-data-red-text'}`}>{score.message}</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-xs"><thead><tr className={HEAD}>
              <th className="px-2 py-1.5 text-left">Fifth</th><th className={TH}>Score ÷ bar</th><th className={TH}>Decide R / trade</th><th className={TH}>Unseen R / trade</th>
            </tr></thead><tbody>
              {score.rows.map((q) => (
                <tr key={q.fifth} className="border-b border-line/60 font-mono tabular-nums">
                  <td className="px-2 py-1.5 font-sans">{q.fifth === 1 ? '1 (weakest)' : q.fifth === 5 ? '5 (strongest)' : q.fifth}</td>
                  <td className={TH}>{q.from == null ? `< ${fx(q.to, 2)}` : q.to == null ? `${fx(q.from, 2)}+` : `${fx(q.from, 2)}–${fx(q.to, 2)}`}</td>
                  <td className={`${TH} ${tone(q.dev.netR, q.dev.n > 0)}`}>{rr(q.dev.netR)} ({q.dev.n})</td>
                  <td className={`${TH} font-bold ${tone(q.unseen.netR, q.unseen.n > 0)}`}>{q.unseen.n ? `${rr(q.unseen.netR)} (${q.unseen.n})` : '–'}</td>
                </tr>
              ))}
            </tbody></table>
          </div>
          <p className="text-[11px] text-ink-3">Strongest minus weakest on unseen months: {rr(score.spread)} · {score.stepsUp} of 4 steps up · rank correlation {fx(score.rank, 2)} on {score.unseenTrades} unseen trades.</p>
        </Card>
      )}

      {it.swing ? <Iter19Card it={it.swing as unknown as Iter19} swingOnly titlePrefix="Iteration 20, swing (iteration 19 on corrected data)" />
        : <Card title="Iteration 20, swing"><p className="text-xs text-data-red-text">{it.swingMissing ?? 'The swing part is missing.'}</p></Card>}
    </>
  );
}
