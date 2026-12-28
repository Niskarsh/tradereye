"use client";
import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Card } from '@/components/setups/parts';
import type { GapRow, GapTotals, MeVsAlgoRow, MeVsAlgoTotals } from '@/lib/algoLive/meVsAlgo';
import { rowKey } from '@/lib/algoLive/meVsAlgoKey';

const NEEDED = 20;
const inr = (x: number | null) => (x === null ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : ''}₹${Math.abs(Math.round(x)).toLocaleString('en-IN')}`);
const tone = (x: number | null) => (x === null || x === 0 ? '' : x > 0 ? 'text-data-green' : 'text-data-red-text');
const TH = 'px-2 py-1.5 text-right';

/** Me vs Algo: what the algo proposed, what he did, what the untouched bracket did (lib/algoLive/meVsAlgo.ts) */
export function MeVsAlgoCard({ token }: { token: string | null | undefined }) {
  const [d, setD] = useState<{ rows: MeVsAlgoRow[]; totals: MeVsAlgoTotals; gaps?: GapRow[]; gapTotals?: GapTotals } | null>(null);
  const [err, setErr] = useState('');
  const load = () => {
    setErr('');
    fetch('/api/algo/me-vs-algo', { headers: { 'x-dhan-token': token ?? '' }, cache: 'no-store' }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message ?? `HTTP ${r.status}`);
      setD(j);
    }).catch((e) => setErr((e as Error).message));
  };
  useEffect(load, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  const [saving, setSaving] = useState('');
  // leave a trade out of the totals (not his doing, e.g. a stop that did not work) or count it again
  const toggle = async (r: MeVsAlgoRow) => {
    let reason = '';
    if (!r.excluded) {
      const x = window.prompt(`Leave ${r.symbol} (${r.date.slice(5)}) out of Me vs Algo? Why (shown next to it):`, 'Stop did not work: not my doing');
      if (x === null) return;
      reason = x;
    }
    const k = rowKey(r);
    setSaving(k); setErr('');
    try {
      const res = await fetch('/api/algo/me-vs-algo', { method: 'POST', headers: { 'x-dhan-token': token ?? '', 'Content-Type': 'application/json' }, body: JSON.stringify({ key: k, exclude: !r.excluded, reason }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.message ?? `HTTP ${res.status}`);
      load();
    } catch (e) { setErr((e as Error).message); } finally { setSaving(''); }
  };
  const t = d?.totals;
  return (
    <Card title="Me vs Algo" sub="Every Algo Live trade: what it proposed, what you did, and what would have happened if you had left the stop and target alone. After charges. Where you stepped in, the untouched result uses the backtest's fill rules, so it is an estimate; a trade you left alone shows your real result (difference ₹0). Out by 15:09 (Dhan squares off at 15:10). Leave out a trade that went wrong for a reason that was not you: it stays listed but not in the totals.">
      <button className="w-fit rounded-lg border px-3 py-1.5 text-xs font-bold" onClick={load}>Refresh</button>
      {err && <p className="text-xs text-data-red-text">{err}</p>}
      {!d && !err && <p className="flex items-center gap-2 text-xs text-ink-3"><Loader2 className="h-4 w-4 animate-spin" />Reading trades…</p>}
      {t && (
        <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div><p className="text-[10px] uppercase tracking-widest text-ink-3">You</p><p className={`font-mono font-bold ${tone(t.myInr)}`}>{inr(t.myInr)}</p></div>
          <div><p className="text-[10px] uppercase tracking-widest text-ink-3">Untouched</p><p className={`font-mono font-bold ${tone(t.planInr)}`}>{inr(t.planInr)}</p></div>
          <div><p className="text-[10px] uppercase tracking-widest text-ink-3">Your difference</p><p className={`font-mono font-bold ${tone(t.diffInr)}`}>{inr(t.diffInr)}</p></div>
          <div><p className="text-[10px] uppercase tracking-widest text-ink-3">You stepped in</p><p className="font-mono font-bold">{t.steppedIn} of {t.closed} <span className="text-[11px] font-normal text-ink-3">({t.helped} helped, {t.hurt} hurt{t.unclear ? `, ${t.unclear} unclear` : ''})</span></p></div>
        </div>
      )}
      {t && t.excluded > 0 && <p className="text-[11px] text-ink-3">{t.excluded} trade{t.excluded === 1 ? '' : 's'} left out of these totals.</p>}
      {t && t.steppedIn < NEEDED && <p className="text-xs text-ink-2">Too few yet to judge your exits: {t.steppedIn} of {NEEDED} trades where you stepped in.</p>}
      {d && d.rows.length > 0 && (
        <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-xs"><thead><tr className="border-b border-line text-[10px] font-black uppercase tracking-widest text-ink-3">
          <th className="px-2 py-1.5 text-left">Day</th><th className="px-2 py-1.5 text-left">Stock</th><th className={TH}>Entry</th><th className={TH}>Stop</th><th className={TH}>Target</th>
          <th className={TH}>You got out</th><th className={TH}>Best move</th><th className={TH}>Untouched</th><th className={TH}>You</th><th className={TH}>Untouched ₹</th><th className={TH}>Difference</th><th className={TH}></th>
        </tr></thead><tbody>
          {d.rows.map((r) => (
            <tr key={`${r.date}-${r.symbol}-${r.time}`} className={`border-b border-line/60 font-mono tabular-nums ${r.excluded ? 'opacity-50' : ''}`}>
              <td className="px-2 py-1.5">{r.date.slice(5)} {r.time}</td><td className="px-2 py-1.5 font-sans font-bold">{r.symbol}{r.askedQty && r.qty < r.askedQty ? <span className="block text-[10px] font-normal text-ink-3">{r.qty} of {r.askedQty} filled</span> : null}</td>
              <td className={TH}>{r.entry.toFixed(2)}</td><td className={TH}>{r.stop.toFixed(2)}</td><td className={TH}>{r.target.toFixed(2)}</td>
              <td className={TH}>{r.myExit !== null ? `${r.myExit.toFixed(2)}${r.myTime ? ` · ${r.myTime}` : ''} · ${r.myHow}` : r.myHow}{r.lastStop !== null && Math.abs(r.lastStop - r.stop) > 0.01 ? ` · stop moved to ${r.lastStop.toFixed(2)}` : ''}</td>
              <td className={TH}>{r.peakPct !== null ? `${r.peakPct}% to target${r.peakTime ? ` · ${r.peakTime}` : ''}` : '–'}</td>
              <td className={TH}>{r.note ?? (r.planOutcome ? `${r.planOutcome === 'OPEN' ? 'still open' : r.planOutcome} · ${r.planTime}` : '–')}
                {r.throughTicks !== null && <span className="block text-[10px] text-ink-3">{r.throughTicks} tick{r.throughTicks === 1 ? '' : 's'} past target</span>}
                {r.fillDoubt && <span className="block text-[10px] text-brand-accent">fill uncertain{r.ifNoFill ? `; if not filled: ${r.ifNoFill.outcome === 'OPEN' ? 'still open' : r.ifNoFill.outcome} · ${r.ifNoFill.time}${r.ifNoFill.inr !== null ? ` · ${inr(r.ifNoFill.inr)}` : ''}` : ''}</span>}</td>
              <td className={`${TH} ${tone(r.myInr)}`}>{inr(r.myInr)}</td><td className={`${TH} ${tone(r.planInr)}`}>{inr(r.planInr)}</td>
              <td className={`${TH} font-bold ${r.fillDoubt ? 'text-ink-3' : tone(r.diffInr)}`}>{inr(r.diffInr)}{r.fillDoubt ? ' ?' : ''}
                {r.planIsMine && <span className="block text-[10px] font-normal text-ink-3">left alone</span>}
                {r.excluded && <span className="block text-[10px] font-normal text-ink-3">left out: {r.excluded}</span>}</td>
              <td className={TH}><button className="rounded border px-2 py-0.5 font-sans text-[10px] font-bold" disabled={saving === rowKey(r)} onClick={() => toggle(r)}>{saving === rowKey(r) ? '…' : r.excluded ? 'Count it' : 'Leave out'}</button></td>
            </tr>
          ))}
        </tbody></table></div>
      )}
      {d && !d.rows.length && <p className="text-xs text-ink-3">No filled Algo Live orders yet.</p>}
      {d?.gaps && <Gaps rows={d.gaps} t={d.gapTotals} />}
    </Card>
  );
}

/** the shares the no-chase entry did not get, and what they would have made (an estimate): is the rule saving or costing? */
function Gaps({ rows, t }: { rows: GapRow[]; t?: GapTotals }) {
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-xs font-bold">Fills missed</p>
      <p className="text-[11px] text-ink-3">The entry never sells more than a tenth of the usual daily range under the close; what finds no buyer there at once is cancelled by the app, not by you. This is what those shares would have made with the stop and target left alone, after charges. An estimate: a missed trade is taken as sold at the close, a price it could not get.</p>
      {!rows.length ? <p className="text-xs text-ink-3">None recorded.</p> : (
        <>
          {t && t.judged > 0 && <p className="text-xs text-ink-2">{t.missed} missed, {t.part} part filled. The missing shares would have made <b className={tone(t.inr)}>{inr(t.inr)}</b> ({t.winners} winner{t.winners === 1 ? '' : 's'}, {t.losers} loser{t.losers === 1 ? '' : 's'}).{t.judged < NEEDED ? ` Too few to judge the rule: ${t.judged} of ${NEEDED}.` : ''}</p>}
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={`${r.date}-${r.symbol}-${r.time}`} className="rounded-lg border border-line p-2 text-xs">
                <p className="flex flex-wrap justify-between gap-x-3"><span><b>{r.symbol}</b> <span className="font-mono text-ink-3">{r.date.slice(5)} {r.time}</span></span><b className={`font-mono ${tone(r.inr)}`}>{inr(r.inr)}</b></p>
                <p className="text-ink-2">{r.kind === 'missed' ? `None of ${r.asked} shares filled` : `${r.filled} of ${r.asked} shares filled`} · close {r.close.toFixed(2)}{r.limit !== null ? ` · lowest it would sell ${r.limit.toFixed(2)}` : ''}{r.low !== null ? ` · that minute's range ${r.low.toFixed(2)}–${r.high!.toFixed(2)}` : ''}</p>
                <p className="text-ink-3">{r.note ?? (r.outcome ? `Left alone: ${r.outcome === 'OPEN' ? 'still open' : r.outcome}${r.outTime ? ` · ${r.outTime}` : ''}` : 'No candles for it yet')}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
