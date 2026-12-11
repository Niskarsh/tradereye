import type { MlResult, MlStrategy } from './ledger';
import type { I26Row } from './iter26';

/** Algo Lab iteration 29's result (safe to import in the browser): the order inside a close (scripts/ml_iter29.py merge) */
export interface I29Row extends I26Row {
  cap: number;
  /** P by prediction (control), L by list rank, B a blend */
  order: 'P' | 'L' | 'B';
  /** the share of its trades the control at the same cap did not take */
  differs: number;
}
export interface Iter29 {
  iteration: number; changes: string[]; table: I29Row[]; control: string; controls: string[]; draws: string[]; rule?: Record<string, number>;
  /** the winner at each cap ("2", "4"), or null: by prediction stays */
  picks: Record<string, string | null>;
  versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean; drawsBeating: number }[];
  verdict: { pick: string | null; outcome: string; message: string };
  period?: { from: string; to: string }; stocks?: number;
}

export function buildIter29(p: { runId: string; createdAt: number; code: string | null; iteration: number; res: Iter29 }): MlResult & { v: 3; iter29: Iter29; period?: { from: string; to: string }; stocks?: number } {
  const strategies: MlStrategy[] = p.res.table.map((r) => ({
    id: r.id, name: r.name,
    overall: { n: r.all.n, netR: r.all.netR, t: r.all.t, monthsGreen: r.all.monthsGreen, monthsTraded: r.all.months },
    dev: { n: r.dev.n, netR: r.dev.netR, t: r.dev.t }, exam: { n: r.exam.n, netR: r.exam.netR, t: r.exam.t },
  }));
  return { v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: p.res.changes, best: p.res.verdict.pick ?? p.res.control, strategies, period: p.res.period, stocks: p.res.stocks, iter29: p.res };
}
