"use client";
import React from 'react';
import { Card, rr } from '@/components/setups/parts';
import type { Iter31 } from '@/lib/ml/iter31';

/** Iteration 31's result: does the score know, and does sizing by it beat full size every time */
const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const pc = (x: number | null | undefined) => (x == null ? '–' : `${Math.round(x * 100)}%`);

export function Iter31Card({ it }: { it: Iter31 }) {
  const rule = (id: string) => { if (id === it.control) return 'control'; const v = it.versions.find((y) => y.id === id); return v?.pass ? 'Pass' : `${v?.checks.filter((c) => !c.ok).length ?? 0} ✗`; };
  return (
    <Card title="Iteration 31: position size by confidence" sub="TP2 at 4 a day, the same trades at different sizes, never above your max risk. Smaller sizes always make less in all, so what counts is R made per R risked and what it would make at full size's deepest drop.">
      <p className={`text-sm font-bold ${it.verdict.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{it.verdict.message}</p>
      <p className="mt-3 text-xs font-bold">Does a higher score win more? <span className={it.score.knows ? 'text-data-green' : 'text-data-red-text'}>{it.score.knows ? 'Yes' : 'Not reliably'}</span></p>
      <div className="mt-1 overflow-x-auto">
        <table className="w-full max-w-xl text-xs"><thead><tr className={HEAD}><th className="px-2 py-1.5 text-left">Score</th><th className={TH}>Trades</th><th className={TH}>Won</th><th className={TH}>R / trade</th></tr></thead><tbody>
          {[...it.score.rows].reverse().map((r) => (
            <tr key={r.fifth} className="border-b border-line/60 font-mono tabular-nums">
              <td className="px-2 py-1.5 font-sans">{r.fifth === 5 ? 'Highest fifth' : r.fifth === 1 ? 'Lowest fifth' : `Fifth ${r.fifth}`}</td>
              <td className={TH}>{r.n}</td><td className={TH}>{pc(r.win)}</td><td className={`${TH} ${tone(r.netR)}`}>{r.netR == null ? '–' : rr(r.netR)}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[960px] text-xs"><thead><tr className={HEAD}>
          <th className="px-2 py-1.5 text-left">Sizing</th><th className={TH}>Average size</th><th className={TH}>R per R risked (decide)</th><th className={TH}>Beats random</th><th className={TH}>Exam</th><th className={TH}>Untouched</th>
          <th className={TH}>R / month</th><th className={TH}>Deepest drop</th><th className={TH}>R / month at the same drop</th><th className={TH}>5 draws (R per R risked)</th><th className={TH}>Rule</th>
        </tr></thead><tbody>
          {it.table.map((r) => (
            <tr key={r.id} className={`border-b border-line/60 font-mono tabular-nums ${it.verdict.pick === r.id ? 'bg-data-green/10' : ''}`}>
              <td className="px-2 py-1.5 font-sans">{r.name}</td>
              <td className={TH}>{r.size ? `${fx(r.size.mean)}×` : '1×'}</td>
              <td className={`${TH} ${tone(r.perRisked.dev)}`}>{fx(r.perRisked.dev, 3)}</td>
              <td className={TH}>{pc(r.twins)}</td>
              <td className={`${TH} ${tone(r.perRisked.exam, r.exam.n > 0)}`}>{r.exam.n ? fx(r.perRisked.exam, 3) : '–'}</td>
              <td className={`${TH} ${tone(r.perRisked.untouched)}`}>{fx(r.perRisked.untouched, 3)}</td>
              <td className={`${TH} ${tone(r.all.rMonth)}`}>{fx(r.all.rMonth)}</td>
              <td className={TH}>{fx(r.all.maxDD, 1)}R</td>
              <td className={`${TH} font-bold ${tone(r.atSameDrop)}`}>{fx(r.atSameDrop)}</td>
              <td className={TH}>{Object.values(r.draws).map((d) => fx(d, 3)).join(' · ') || '–'}</td>
              <td className={TH}>{rule(r.id)}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
      <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{it.versions.map((v) => <li key={v.id}><b>{v.name}</b>: {v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}</li>)}</ul>
    </Card>
  );
}
