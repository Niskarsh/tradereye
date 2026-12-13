"use client";
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ProgressBar } from '@/components/ui/progress';
import { Card } from '@/components/setups/parts';
import type { RunStatus } from '@/lib/setups/store';
import { I17_ITERATION, I17_QUESTION } from '@/lib/ml/iter17Meta';
import { I18_ITERATION, I18_QUESTION } from '@/lib/ml/iter18Meta';
import { I19_ITERATION, I19_QUESTION } from '@/lib/ml/iter19Meta';
import { I20_ITERATION, I20_QUESTION } from '@/lib/ml/iter20Meta';
import { I21_ITERATION, I21_QUESTION } from '@/lib/ml/iter21Meta';
import { I22_ITERATION, I22_QUESTION } from '@/lib/ml/iter22Meta';
import { I23_ITERATION, I23_QUESTION } from '@/lib/ml/iter23Meta';
import { I24_ITERATION, I24_QUESTION } from '@/lib/ml/iter24Meta';
import { I25_ITERATION, I25_QUESTION } from '@/lib/ml/iter25Meta';
import { I26_ITERATION, I26_QUESTION } from '@/lib/ml/iter26Meta';
import { I27_ITERATION, I27_QUESTION } from '@/lib/ml/iter27Meta';
import { I28_ITERATION, I28_QUESTION } from '@/lib/ml/iter28Meta';
import { I29_ITERATION, I29_QUESTION } from '@/lib/ml/iter29Meta';
import { I30_ITERATION, I30_QUESTION } from '@/lib/ml/iter30Meta';

/** Iterations the Run button can start, newest first. A new iteration goes at the top of this list. */
export const RUNNABLE = [
  { iteration: I30_ITERATION, route: '/api/algo/iter30', question: I30_QUESTION },
  { iteration: I29_ITERATION, route: '/api/algo/iter29', question: I29_QUESTION },
  { iteration: I28_ITERATION, route: '/api/algo/iter28', question: I28_QUESTION },
  { iteration: I27_ITERATION, route: '/api/algo/iter27', question: I27_QUESTION },
  { iteration: I26_ITERATION, route: '/api/algo/iter26', question: I26_QUESTION },
  { iteration: I25_ITERATION, route: '/api/algo/iter25', question: I25_QUESTION },
  { iteration: I24_ITERATION, route: '/api/algo/iter24', question: I24_QUESTION },
  { iteration: I23_ITERATION, route: '/api/algo/iter23', question: I23_QUESTION },
  { iteration: I22_ITERATION, route: '/api/algo/iter22', question: I22_QUESTION },
  { iteration: I21_ITERATION, route: '/api/algo/iter21', question: I21_QUESTION },
  { iteration: I20_ITERATION, route: '/api/algo/iter20', question: I20_QUESTION },
  { iteration: I19_ITERATION, route: '/api/algo/iter19', question: I19_QUESTION },
  { iteration: I18_ITERATION, route: '/api/algo/iter18', question: I18_QUESTION },
  { iteration: I17_ITERATION, route: '/api/algo/iter17', question: I17_QUESTION },
] as const;

type Info = { status: RunStatus | null; active: boolean };

/**
 * One Run card for Algo Lab research runs. It shows the newest iteration; an older one can be picked from the dropdown
 * under "Run an older iteration" (so it is never pressed by mistake). If any of them is running, the card opens on that one;
 * another can be picked and started once the running one's dataset is done (only its download shares Dhan's limit).
 * Research only: Algo Live does not read these results.
 */
export function RunIterationCard({ onDone }: { onDone: () => void }) {
  const { token } = useAuth();
  const [infos, setInfos] = useState<Record<number, Info>>({});
  const [sel, setSel] = useState<number>(RUNNABLE[0].iteration);
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState('');
  const [override, setOverride] = useState(false);
  const cur = RUNNABLE.find((r) => r.iteration === sel) ?? RUNNABLE[0];
  const info = infos[cur.iteration];
  const status = info?.status ?? null, active = !!info?.active;
  const latest = cur.iteration === RUNNABLE[0].iteration;

  const loadOne = useCallback(async (r: (typeof RUNNABLE)[number]): Promise<Info> => {
    const j = await (await fetch(r.route, { cache: 'no-store' })).json();
    return { status: j.status ?? null, active: !!j.active };
  }, []);
  // on open: every runnable iteration's state, and jump to one that is running
  useEffect(() => {
    Promise.all(RUNNABLE.map((r) => loadOne(r).catch(() => ({ status: null, active: false }))))
      .then((all) => {
        setInfos(Object.fromEntries(RUNNABLE.map((r, i) => [r.iteration, all[i]])));
        const running = RUNNABLE.find((r, i) => all[i].active);
        if (running) setSel(running.iteration);
      });
  }, [loadOne]);
  // every running iteration is polled (several can run at once), not just the one picked
  const runningKey = RUNNABLE.filter((r) => infos[r.iteration]?.active).map((r) => r.iteration).join(',');
  useEffect(() => {
    if (!runningKey) return;
    const ids = runningKey.split(',').map(Number);
    const id = setInterval(() => {
      for (const it of ids) {
        const r = RUNNABLE.find((x) => x.iteration === it);
        if (!r) continue;
        loadOne(r).then((i) => { setInfos((m) => ({ ...m, [it]: i })); if (!i.active) onDone(); }).catch(() => {});
      }
    }, 15000);
    return () => clearInterval(id);
  }, [runningKey, loadOne, onDone]);
  const running = RUNNABLE.filter((r) => infos[r.iteration]?.active);

  const start = async (recheck = false) => {
    setStarting(true); setErr('');
    try {
      const r = await fetch(cur.route, { method: 'POST', headers: { 'x-dhan-token': token, 'content-type': 'application/json' }, body: JSON.stringify(recheck ? { recheck } : { override }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message ?? `HTTP ${r.status}`);
      setInfos((m) => ({ ...m, [cur.iteration]: { status: j.status, active: true } }));
    } catch (e) { setErr((e as Error).message); } finally { setStarting(false); }
  };
  // another run blocks a new one only while it is still downloading from Dhan (they would share its request limit); once
  // its status says the dataset is done the rest runs on GitHub alone, so a different iteration may be picked and started
  // (only iterations whose route allows it, 23 on; an older one still waits for any other run to finish)
  const others = RUNNABLE.filter((r) => r.iteration !== cur.iteration && infos[r.iteration]?.active);
  const alongside = cur.iteration >= 23;
  // iterations 27 to 29 use only data already built (no Dhan): nothing blocks them, and they never block another run
  const downloading = cur.iteration === I27_ITERATION || cur.iteration === I28_ITERATION || cur.iteration === I29_ITERATION ? undefined : alongside ? others.find((r) => r.iteration !== I27_ITERATION && r.iteration !== I28_ITERATION && r.iteration !== I29_ITERATION && !/dataset done/i.test(infos[r.iteration]?.status?.phase ?? '')) : others[0];
  const training = alongside && !downloading ? others : [];

  return (
    <Card title={`Run iteration ${cur.iteration}${latest ? '' : ' (older iteration)'}`} sub={`${cur.question} Research only: Algo Live keeps its model, its list and its orders.`}
      right={<button onClick={() => start()} disabled={!token || starting || active || !!downloading} className="flex h-10 items-center gap-2 rounded-xl border border-brand-accent px-4 text-xs font-black text-brand-accent disabled:opacity-40">
        {(starting || active) && <Loader2 className="h-4 w-4 animate-spin" />}{active ? 'Running' : 'Run'}
      </button>}>
      {!latest && <p className="text-xs font-bold text-brand-accent">You picked an older iteration. The newest is {RUNNABLE[0].iteration}.</p>}
      {!active && downloading && <p className="text-xs text-ink-2">{alongside ? `Iteration ${downloading.iteration} is still downloading from Dhan: this one can start once its dataset is done.` : `Iteration ${downloading.iteration} is running: this older iteration waits for it to finish.`}</p>}
      {!active && training.length > 0 && <p className="text-xs text-ink-3">Iteration {training.map((r) => r.iteration).join(', ')} is training on GitHub (no Dhan use): this one can run alongside it.</p>}
      {running.length > 0 && (
        <div className="space-y-2">
          {running.length > 1 && <p className="text-[11px] font-black uppercase tracking-widest text-ink-3">Running now · {running.length}</p>}
          {running.map((r) => {
            const st = infos[r.iteration]?.status;
            return (
              <div key={r.iteration} className="space-y-1">
                <p className="text-xs text-ink-2">{running.length > 1 || r.iteration !== cur.iteration ? <b className="text-ink">Iteration {r.iteration}: </b> : null}{st?.phase ?? 'Starting'}{st?.total ? ` · ${st.done ?? 0} of ${st.total}` : ''}</p>
                <ProgressBar value={st?.total ? (st.done ?? 0) / st.total : undefined} />
              </div>
            );
          })}
        </div>
      )}
      {!active && status?.message && <p className={`text-xs ${status.state === 'failed' ? 'text-data-red-text' : 'text-ink-2'}`}>Last run{status.finishedAt ? ` (${new Date(status.finishedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })})` : ''}: {status.message}</p>}
      {!active && !status?.message && <p className="text-xs text-ink-3">{token ? 'Takes most of a day the first time. Start it in the evening or at a weekend: it stops itself between 08:40 and 11:15 on trading days unless you tick the box below. NSE holidays run at full speed.' : 'Log in on the Dhan login tab first.'}</p>}
      {!active && (
        <label className="mt-2 flex items-start gap-2 text-xs text-ink-2">
          <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} className="mt-0.5 accent-brand-accent" />
          <span>Run during market hours: keeps going 08:40–11:15 at 1 Dhan request a second there (Algo Live keeps the rest), so that stretch is slower. Applies to this run only.</span>
        </label>
      )}
      {!active && cur.iteration === 26 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-2">
          <button onClick={() => start(true)} disabled={!token || starting} className="rounded-lg border border-line px-3 py-1.5 font-bold text-ink disabled:opacity-40">Run the 15:09 exit re-check</button>
          <span>Iteration 26&apos;s last finished run, its C and TP2 trades ridden again out by 15:09. S3 only (no Dhan), a few minutes; the run&apos;s files are kept 2 days.</span>
        </div>
      )}
      {err && <p className="mt-1 text-xs text-data-red-text">{err}</p>}
      <details className="mt-3 text-xs text-ink-3" open={!latest}>
        <summary className="cursor-pointer select-none">Run an older iteration</summary>
        <select value={sel} onChange={(e) => { setSel(Number(e.target.value)); setErr(''); }} disabled={starting}
          className="mt-2 w-full rounded-lg border border-line bg-brand-bg px-3 py-2 text-xs text-ink sm:w-auto">
          {RUNNABLE.map((r, i) => <option key={r.iteration} value={r.iteration}>Iteration {r.iteration}{i === 0 ? ' (newest)' : ''}{infos[r.iteration]?.active ? ' · running' : ''}</option>)}
        </select>

      </details>
    </Card>
  );
}
