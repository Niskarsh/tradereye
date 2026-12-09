"use client";
import React from 'react';
import { Card, rr } from '@/components/setups/parts';
import type { Iter21 } from '@/lib/ml/iter21';

/** Iteration 21's result: iteration 10 with the short's entry moved up by the charges (same signals, stop, target, quantity) */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const pct = (x: number | null | undefined) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const inr = (x: number | null | undefined) => (x == null ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);

export function Iter21Card({ it }: { it: Iter21 }) {
  return (
    <>
      <Card title="Iteration 21: entry moved up by the charges" sub="Iteration 10's signals, stop, target and quantity, but the short is a limit order placed higher so iteration 10's entry becomes break-even after costs. An order that never fills counts as 0R. Judged on R a month over all signals.">
        <p className={`text-sm font-bold ${it.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{it.verdict.message}</p>
        <p className="mt-1 text-xs text-ink-2">{it.selection.message}</p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[980px] text-xs"><thead><tr className={HEAD}>
            <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Filled</th><th className={TH}>R / filled trade</th>
            <th className={TH}>R / month (all)</th><th className={TH}>Decide R / month</th><th className={TH}>Exam R / month</th><th className={TH}>Untouched</th>
            <th className={TH}>Iter 10 on filled</th><th className={TH}>Iter 10 on missed</th><th className={TH}>Deepest drop</th><th className={TH}>₹ / month @ ₹300</th><th className={TH}>Rule</th>
          </tr></thead><tbody>
            {it.table.map((r) => {
              const v = it.versions.find((x) => x.id === r.id);
              return (
                <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${it.verdict.pick === r.id ? 'bg-data-green/10' : ''}`}>
                  <td className="px-2 py-1.5 font-sans">{r.name}</td>
                  <td className={TH}>{pct(r.all.fillRate)} <span className="text-ink-3">({r.all.fills})</span></td>
                  <td className={`${TH} ${tone(r.all.rFill)}`}>{rr(r.all.rFill)}</td>
                  <td className={`${TH} font-bold ${tone(r.all.rMonth)}`}>{fx(r.all.rMonth, 2)}</td>
                  <td className={`${TH} ${tone(r.dev.rMonth)}`}>{fx(r.dev.rMonth, 2)}</td>
                  <td className={`${TH} ${tone(r.exam.rMonth, r.exam.signals > 0)}`}>{r.exam.signals ? fx(r.exam.rMonth, 2) : '–'}</td>
                  <td className={`${TH} ${tone(r.untouched.rMonth, r.untouched.signals > 0)}`}>{r.untouched.signals ? fx(r.untouched.rMonth, 2) : '–'}</td>
                  <td className={TH}>{r.id === it.control ? '–' : rr(r.all.filledCtrl)}</td>
                  <td className={`${TH} ${r.all.missedCtrl != null && r.all.filledCtrl != null && r.all.missedCtrl > r.all.filledCtrl ? 'font-bold text-data-red-text' : ''}`}>{r.id === it.control ? '–' : r.all.missed ? rr(r.all.missedCtrl) : '–'}</td>
                  <td className={TH}>{fx(r.all.maxDD)}R</td>
                  <td className={TH}>{inr(r.money.perMonth300)}</td>
                  <td className={TH}>{r.id === it.control ? 'control' : v?.pass ? 'Pass' : `${v?.checks.filter((c) => !c.ok).length ?? 0} ✗`}</td>
                </tr>
              );
            })}
          </tbody></table>
        </div>
        <p className="text-[11px] text-ink-3">R / filled trade always looks better (the entry is higher by construction); R / month over all signals is what pays. &quot;Iter 10 on missed&quot; in red: the orders that never filled were iteration 10&apos;s better trades. Charges per trade: {fx(it.check.cTicks.median, 0)} ticks (median; {fx(it.check.cTicks.p10, 0)}–{fx(it.check.cTicks.p90, 0)}) at ₹300 risk. {it.check.simSame} of {it.check.signals} signals simulated exactly as the walk-forward scored them{it.check.missing ? `; ${it.check.missing} had no entry record` : ''}.</p>
        <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{it.versions.map((x) => <li key={x.id}><b>{x.name}</b>: {x.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}</li>)}</ul>
      </Card>
    </>
  );
}
