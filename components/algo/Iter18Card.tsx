"use client";
import React from 'react';
import { Card, rr } from '@/components/setups/parts';

/** Iteration 18's result block (scripts/ml_iter18_exits.py `iter18`) */
interface P { n: number; netR: number; t: number; sumR?: number; monthsGreen?: number; monthsTraded?: number; pass?: boolean | null }
interface Row {
  id: string; arm: string; band: string; bandName: string; entry: string; entryName: string; kind: 'S' | 'X' | 'X0' | 'R'; name: string; dev: P; exam: P; shadow?: P; untouched: P | null;
  gain: number; pairedT: number; examSumR: number; perMonthR: number; draws: Record<string, { n: number; netR: number; t: number }>;
}
interface Action { action: string; name: string; n: number; sumR: number; saved: number; savedN: number; cut: number; cutN: number; wouldWin: number; wouldLose: number }
export interface Iter18 {
  table: Row[];
  verdict: {
    pick: string | null; outcome: string; message: string;
    versions: { id: string; arm: string; kind: string; name: string; gain: number; checks: { label: string; ok: boolean }[]; pass: boolean }[];
    volumePrice: Record<string, { gap: number; credit: boolean }>;
  };
  exits: Record<string, { trades: number; acted: number; byAction: Action[]; byLook: { look: string; n: number; sumR: number }[]; byHalf?: { half: string; trades: number; acted: number; gain: number; right: number; wrong: number }[] }>;
  lean: Record<string, { vpShare: number; top: { f: string; label: string; share: number; vp: boolean }[] } | null>;
  bars?: Record<string, { month: string; bar: number | null }[]>;
  bands?: { band: string; name: string; looks: number }[];
  missingBands?: string[];
}

const TH = 'px-2 py-1.5 text-right';
const HEAD = 'border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3';
const tone = (x: number | null | undefined, on = true) => (!on || x == null ? 'text-ink-3' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const fx = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const pass = (p: boolean | null | undefined) => (p == null ? '–' : p ? 'Pass' : 'Fail');
const KIND: Record<string, string> = { S: 'Held as now', X: 'Dynamic exits', X0: 'Exits, no volume-price', R: 'Random exits (placebo)' };

export function Iter18Card({ it, onPick }: { it: Iter18; onPick?: (id: string) => void }) {
  const v = it.verdict;
  const yes = (ok: boolean) => (ok ? '✓' : '✗');
  const arms = [...new Set(it.table.map((r) => r.arm))];
  const armName = (arm: string) => { const r0 = it.table.find((r) => r.arm === arm); return r0 ? `${r0.bandName} · ${r0.entryName}` : arm; };
  return (
    <>
      <Card title="Iteration 18: do dynamic exits beat a fixed stop and target?" sub="F's entries (iteration 10's recipe) on two price bands; every 10 minutes in a trade the exit model may exit, move to break-even or trail the stop. Decide months, Algo Live's realistic fills, after costs at ₹300 risk. Algo Live is not affected by this run.">
        <p className={`text-sm font-bold ${v.outcome === 'better' ? 'text-data-green' : 'text-data-red-text'}`}>{v.message}</p>
        {!!it.missingBands?.length && <p className="text-xs text-data-red-text">Did not finish: {it.missingBands.join(', ')} (see the GitHub run log).</p>}
        {arms.map((arm) => (
          <div key={arm} className="mt-2 overflow-x-auto">
            <p className="text-[11px] font-black text-ink-1">{armName(arm)}</p>
            <table className="w-full min-w-[820px] text-xs"><thead><tr className={HEAD}>
              <th className="px-2 py-1.5 text-left">Exits</th><th className={TH}>Trades</th><th className={TH}>R / trade</th><th className={TH}>vs holding</th><th className={TH}>Paired t</th>
              <th className={TH}>R / month</th><th className={TH}>Months green</th><th className={TH}>Exam</th><th className={TH}>Untouched</th><th className={TH}>5 draws</th>
            </tr></thead><tbody>
              {it.table.filter((r) => r.arm === arm).map((r) => {
                const draws = Object.values(r.draws).map((d) => d.netR);
                return (
                  <tr key={r.id} onClick={() => onPick?.(r.id)} className={`cursor-pointer border-b border-line/60 font-mono tabular-nums ${v.pick === r.id ? 'bg-data-green/10' : ''}`}>
                    <td className="px-2 py-1.5 font-sans">{KIND[r.kind] ?? r.kind}</td><td className={TH}>{r.dev.n}</td>
                    <td className={`${TH} font-bold ${tone(r.dev.netR, r.dev.n > 0)}`}>{r.dev.n ? rr(r.dev.netR) : '–'}</td>
                    <td className={`${TH} ${r.kind === 'S' ? 'text-ink-3' : tone(r.gain)}`}>{r.kind === 'S' ? '–' : rr(r.gain)}</td>
                    <td className={TH}>{r.kind === 'S' ? '–' : fx(r.pairedT)}</td>
                    <td className={`${TH} ${tone(r.perMonthR)}`}>{fx(r.perMonthR, 2)}</td>
                    <td className={TH}>{r.dev.monthsGreen}/{r.dev.monthsTraded}</td>
                    <td className={TH}>{pass(r.exam.pass)} <span className="text-ink-3">({fx(r.examSumR)}R)</span></td>
                    <td className={`${TH} ${tone(r.untouched?.netR, !!r.untouched?.n)}`}>{r.untouched?.n ? `${rr(r.untouched.netR)} (t ${fx(r.untouched.t)})` : '–'}</td>
                    <td className={TH}>{draws.length ? `${rr(Math.min(...draws))} to ${rr(Math.max(...draws))}` : '–'}</td>
                  </tr>
                );
              })}
            </tbody></table>
          </div>
        ))}
        <p className="text-[11px] text-ink-3">vs holding: R a trade the exits add over the same trades held to stop / target / 15:15; paired t compares each trade with itself. No volume-price: the same exit model without the volume facts, to show what volume adds. Random exits act as often as the dynamic exits, at random moments: the dynamic exits must beat them. Click a row for its full detail below.</p>
      </Card>

      <Card title="The rule, version by version" sub="Fixed before the run. A version passes only if every check holds.">
        <div className="space-y-2">
          {v.versions.map((x) => (
            <p key={x.id} className="text-xs text-ink-2">
              <span className={`font-black ${x.pass ? 'text-data-green' : 'text-ink-1'}`}>{x.name} ({rr(x.gain)} vs holding): </span>
              {x.checks.map((c) => `${yes(c.ok)} ${c.label}`).join(' · ')}
            </p>
          ))}
          {Object.entries(v.volumePrice).map(([arm, x]) => (
            <p key={arm} className="text-xs text-ink-2"><b>Does volume-price help ({armName(arm)})?</b> With it minus without it: {rr(x.gap)} a trade · {x.credit ? 'yes, credited' : 'not proven'}.</p>
          ))}
        </div>
      </Card>

      {Object.keys(it.exits).length > 0 && (
        <Card title="What the exits did, and what happened after" sub="Decide months. Saved: R gained where acting beat holding. Cut: R given up where holding would have done better. Would win / lose: how the same trade ended if held.">
          {Object.entries(it.exits).map(([k, e]) => (
            <div key={k} className="overflow-x-auto">
              <p className="text-[11px] font-black text-ink-1">{it.table.find((r) => r.id === k)?.name ?? k} · acted on {e.acted} of {e.trades} trades</p>
              <table className="w-full min-w-[640px] text-xs"><thead><tr className={HEAD}>
                <th className="px-2 py-1.5 text-left">Action</th><th className={TH}>Trades</th><th className={TH}>Net R</th><th className={TH}>Saved</th><th className={TH}>Cut</th><th className={TH}>Would win</th><th className={TH}>Would lose</th>
              </tr></thead><tbody>
                {e.byAction.map((a) => (
                  <tr key={a.action} className="border-b border-line/60 font-mono tabular-nums">
                    <td className="px-2 py-1.5 font-sans">{a.name}</td><td className={TH}>{a.n}</td>
                    <td className={`${TH} font-bold ${tone(a.sumR, a.n > 0)}`}>{fx(a.sumR)}R</td>
                    <td className={`${TH} text-data-green`}>+{fx(a.saved)}R ({a.savedN})</td><td className={`${TH} text-data-red-text`}>{fx(a.cut)}R ({a.cutN})</td>
                    <td className={TH}>{a.wouldWin}</td><td className={TH}>{a.wouldLose}</td>
                  </tr>
                ))}
              </tbody></table>
              <p className="mt-1 font-mono text-[11px] text-ink-2">When: {e.byLook.filter((b) => b.n).map((b) => `${b.look} ${b.n} (${fx(b.sumR)}R)`).join(' · ') || 'never acted'}</p>
              {!!e.byHalf?.length && <p className="font-mono text-[11px] text-ink-2">Learning, half-year by half-year (gain a trade · right / wrong calls): {e.byHalf.map((h) => `${h.half} ${rr(h.gain)} · ${h.right}/${h.wrong}`).join('  |  ')}</p>}
            </div>
          ))}
        </Card>
      )}

      {Object.entries(it.lean).filter(([k, l]) => /^X\d/.test(k) && !k.startsWith('X0') && l).map(([k, l]) => (
        <Card key={k} title={`What the exit model leans on (${k.endsWith('1000') ? '₹250–1000' : '₹250–340'})`} sub={`Share of the exit models' split gain over the run. Volume-price facts: ${Math.round(l!.vpShare * 100)}% of it.`}>
          <ul className="space-y-0.5 text-xs text-ink-2">
            {l!.top.map((x) => <li key={x.f}><span className="font-mono">{Math.round(x.share * 100)}%</span> {x.label}{x.vp && <span className="ml-1 text-[10px] font-black text-brand-accent">VOLUME</span>}</li>)}
          </ul>
        </Card>
      ))}
    </>
  );
}
