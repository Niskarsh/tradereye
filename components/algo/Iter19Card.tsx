"use client";
import React, { useState } from 'react';
import { Card, rr } from '@/components/setups/parts';

/** Iteration 19's result block (scripts/ml_swing.py `iter19`): swing longs */
interface P { n: number; netR: number; t: number; hit?: number; sumR?: number }
interface Money { inrMonth: number; retMonth: number; sharpe: number; maxDD: number; maxDDPct: number; monthsGreen: number; months: number; capitalFor1L: number | null }
interface Row {
  id: string; setup: string; exit: string; filter: number; name: string; dev: P; exam: P; untouched: P; shadow: P; random: P; vsRandom: number;
  money: Record<string, Money>; examMoney: Money; indexSharpe: number; corr: number | null; corrMonths: number; stable: [number, number];
  checks: { label: string; ok: boolean | null }[]; pass: boolean; tradesPerMonth: number; holdDays: number;
}
interface IP { n: number; netR: number; t: number; sumR: number }
interface Intraday {
  table: { id: string; band: string; bandName: string; name: string; dev: IP; exam: IP; shadow: IP; untouched: IP; draws: Record<string, { dev: number; exam: number }> }[];
  versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean }[];
  verdict: { pick: string | null; outcome: string; message: string };
  control: string; missingBands: string[];
}
export interface Iter19 {
  intraday?: Intraday; intradayMissing?: string;
  table: Row[];
  verdict: { pick: string | null; outcome: string; message: string };
  modes: Record<string, string>; exits: Record<string, string>; setups: Record<string, string>;
  details: Record<string, { latest: [string, string, number, number, number, number, number, number][] }>;
  data: Record<string, unknown>; assumptions: string[]; periods: Record<string, string>;
}

const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const inr = (x: number | null | undefined) => (x == null ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);
const KIND: Record<string, string> = { '-1': 'stop', '1': 'target', '0': 'time' };

/** swingOnly: only the swing cards (iteration 20 re-runs the swing test and shows them under its own title) */
export function Iter19Card({ it, swingOnly = false, titlePrefix = 'Iteration 19, swing' }: { it: Iter19; swingOnly?: boolean; titlePrefix?: string }) {
  const [open, setOpen] = useState<string>(it.verdict.pick ?? '');
  const v = it.verdict;
  const sel = it.table.find((r) => r.id === open);
  const setups = [...new Set(it.table.map((r) => r.setup))];
  const intra = it.intraday;
  return (
    <>
      {!swingOnly && <Card title="Iteration 19, intraday: entry fixes for Algo Live" sub="Algo Live's strategy as now, entries only until 09:55, the ₹250–1000 band, and both. Both ideas were found on the decide months, so only the exam months (May–Oct 2026), the untouched months (Jan–Sep 2022) and the 5 training draws judge them.">
        {!intra && <p className="text-xs text-data-red-text">The intraday part {it.intradayMissing ?? 'is missing'}.</p>}
        {intra && (
          <>
            <p className={`text-sm font-bold ${intra.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{intra.verdict.message}</p>
            {!!intra.missingBands.length && <p className="text-xs text-data-red-text">Did not finish: {intra.missingBands.join(', ')}.</p>}
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[760px] text-xs"><thead><tr className={HEAD}>
                <th className="px-2 py-1.5 text-left">Version</th><th className={TH}>Exam R</th><th className={TH}>Exam trades</th><th className={TH}>Untouched R / trade</th>
                <th className={TH}>Shadow</th><th className={TH}>5 draws (exam)</th><th className={TH}>Decide (seen)</th><th className={TH}>Rule</th>
              </tr></thead><tbody>
                {intra.table.map((r) => {
                  const v = intra.versions.find((x) => x.id === r.id);
                  const ex = Object.values(r.draws).map((d) => d.exam);
                  return (
                    <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${intra.verdict.pick === r.id ? 'bg-data-green/10' : ''}`}>
                      <td className="px-2 py-1.5 font-sans">{r.name}</td>
                      <td className={`${TH} font-bold ${tone(r.exam.sumR, r.exam.n > 0)}`}>{r.exam.n ? `${fx(r.exam.sumR)}R` : '–'}</td><td className={TH}>{r.exam.n}</td>
                      <td className={`${TH} ${tone(r.untouched.netR, r.untouched.n > 0)}`}>{r.untouched.n ? `${rr(r.untouched.netR)} (${r.untouched.n})` : '–'}</td>
                      <td className={TH}>{r.shadow.n ? `${rr(r.shadow.netR)} (${r.shadow.n})` : '–'}</td>
                      <td className={TH}>{ex.length ? `${rr(Math.min(...ex))} to ${rr(Math.max(...ex))}` : '–'}</td>
                      <td className={`${TH} text-ink-3`}>{rr(r.dev.netR)} ({r.dev.n})</td>
                      <td className={TH}>{r.id === intra.control ? 'control' : v?.pass ? 'Pass' : `${v?.checks.filter((c) => !c.ok).length ?? 0} ✗`}</td>
                    </tr>
                  );
                })}
              </tbody></table>
            </div>
            <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{intra.versions.map((x) => <li key={x.id}><b>{x.name}</b>: {x.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}</li>)}</ul>
          </>
        )}
      </Card>}

      <Card title={`${titlePrefix}: a second engine, swing longs`} sub={`Held for days in cash delivery, bought at the next open, Dhan's delivery charges. Decide months ${it.periods.decide}; judged at ${it.modes.cash}. Algo Live is not affected by this run.`}>
        <p className={`text-sm font-bold ${v.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{v.message}</p>
        {setups.map((setup) => (
          <div key={setup} className="mt-2 overflow-x-auto">
            <p className="text-[11px] font-black text-ink-1">{it.setups[setup] ?? setup}</p>
            <table className="w-full min-w-[900px] text-xs"><thead><tr className={HEAD}>
              <th className="px-2 py-1.5 text-left">Exit</th><th className={TH}>Trades</th><th className={TH}>R / trade</th><th className={TH}>t</th><th className={TH}>vs random</th>
              <th className={TH}>₹ / month (₹20k)</th><th className={TH}>with MTF</th><th className={TH}>Worst drop</th><th className={TH}>Sharpe (Nifty)</th>
              <th className={TH}>Exam</th><th className={TH}>Before 2018</th><th className={TH}>Corr. Algo Live</th><th className={TH}>Rule</th>
            </tr></thead><tbody>
              {it.table.filter((r) => r.setup === setup).map((r) => (
                <tr key={r.id} onClick={() => setOpen(r.id)} className={`cursor-pointer border-b border-line/60 font-mono tabular-nums ${r.id === open ? 'bg-brand-accent/10' : ''} ${r.pass ? 'text-data-green' : ''}`}>
                  <td className="px-2 py-1.5 font-sans">{r.exit}{r.filter ? ' · filter' : ''}</td><td className={TH}>{r.dev.n}</td>
                  <td className={`${TH} font-bold ${tone(r.dev.netR, r.dev.n > 0)}`}>{r.dev.n ? rr(r.dev.netR) : '–'}</td><td className={TH}>{fx(r.dev.t)}</td>
                  <td className={`${TH} ${tone(r.vsRandom)}`}>{rr(r.vsRandom)}</td>
                  <td className={`${TH} ${tone(r.money.cash?.inrMonth)}`}>{inr(r.money.cash?.inrMonth)}</td>
                  <td className={`${TH} ${tone(r.money.mtf?.inrMonth)}`}>{inr(r.money.mtf?.inrMonth)}</td>
                  <td className={TH}>{Math.round((r.money.cash?.maxDDPct ?? 0) * 100)}%</td>
                  <td className={TH}>{fx(r.money.cash?.sharpe, 2)} <span className="text-ink-3">({fx(r.indexSharpe, 2)})</span></td>
                  <td className={`${TH} ${tone(r.exam.sumR, r.exam.n > 0)}`}>{r.exam.n ? `${fx(r.exam.sumR)}R (${r.exam.n})` : '–'}</td>
                  <td className={`${TH} ${tone(r.untouched.sumR, r.untouched.n > 0)}`}>{r.untouched.n ? `${rr(r.untouched.netR)} (${r.untouched.n})` : '–'}</td>
                  <td className={TH}>{r.corr == null ? '–' : fx(r.corr, 2)}</td>
                  <td className={TH}>{r.pass ? 'Pass' : `${r.checks.filter((c) => c.ok === false).length} ✗`}</td>
                </tr>
              ))}
            </tbody></table>
          </div>
        ))}
        <p className="text-[11px] text-ink-3">vs random: R a trade over random entries in the same stocks on the same days with the same exit and sizing. Worst drop: deepest fall of realised profit, as a share of ₹20,000. Sharpe in brackets: just holding the Nifty 500. Click a row for its checks and latest trades.</p>
      </Card>

      {sel && (
        <Card title={sel.name} sub={`${sel.tradesPerMonth} trades a month · held ${sel.holdDays} days on average · ₹1 lakh a month needs about ${inr(sel.money.cash?.capitalFor1L)} of capital at this return (${fx((sel.money.cash?.retMonth ?? 0) * 100, 2)}% a month) · at ₹25 lakh: ${inr(sel.money.scale?.inrMonth)} a month`}>
          <ul className="space-y-0.5 text-xs text-ink-2">{sel.checks.map((c) => <li key={c.label}>{c.ok == null ? '–' : c.ok ? '✓' : '✗'} {c.label}{c.ok == null ? ' (not enough data)' : ''}</li>)}</ul>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[620px] text-xs"><thead><tr className={HEAD}>
              <th className="px-2 py-1.5 text-left">Signal day</th><th className="px-2 py-1.5 text-left">Stock</th><th className={TH}>Bought</th><th className={TH}>Sold</th><th className={TH}>Days</th><th className={TH}>Exit</th><th className={TH}>R</th><th className={TH}>₹</th>
            </tr></thead><tbody>
              {(it.details[sel.id]?.latest ?? []).slice().reverse().map((x) => (
                <tr key={`${x[0]}${x[1]}`} className="border-b border-line/60 font-mono tabular-nums">
                  <td className="px-2 py-1.5">{x[0]}</td><td className="px-2 py-1.5 font-sans">{x[1]}</td><td className={TH}>{x[2]}</td><td className={TH}>{x[3]}</td><td className={TH}>{x[4]}</td>
                  <td className={TH}>{KIND[String(x[5])] ?? x[5]}</td><td className={`${TH} ${tone(x[6])}`}>{rr(x[6])}</td><td className={`${TH} ${tone(x[7])}`}>{inr(x[7])}</td>
                </tr>
              ))}
            </tbody></table>
          </div>
        </Card>
      )}

      <Card title="What this test assumes" sub="Read before trusting any number above.">
        <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{it.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
      </Card>
    </>
  );
}
