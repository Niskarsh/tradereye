import type { MlResult, MlStrategy } from './ledger';
import type { I26Row } from './iter26';

/** Algo Lab iteration 28's result (safe to import in the browser): TP2 at 2, 3 and 4 a day (scripts/ml_iter28.py merge) */
export interface I28Row extends I26Row {
  cap: number;
  /** trades a day on the days it traded: average and most */
  perDay: { mean: number; max: number };
  /** the capital the worst day needs at ₹300 risk (iteration 27: about ₹4,900 a trade); it grows in step with the risk */
  capitalPer300: number;
}
export interface Iter28 {
  iteration: number; changes: string[]; table: I28Row[]; control: string; draws: string[]; rule?: Record<string, number>;
  versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean; drawsBeating: number }[];
  verdict: { pick: string | null; outcome: string; message: string };
  period?: { from: string; to: string }; stocks?: number;
}

export function buildIter28(p: { runId: string; createdAt: number; code: string | null; iteration: number; res: Iter28 }): MlResult & { v: 3; iter28: Iter28; period?: { from: string; to: string }; stocks?: number } {
  const strategies: MlStrategy[] = p.res.table.map((r) => ({
    id: r.id, name: r.name,
    overall: { n: r.all.n, netR: r.all.netR, t: r.all.t, monthsGreen: r.all.monthsGreen, monthsTraded: r.all.months },
    dev: { n: r.dev.n, netR: r.dev.netR, t: r.dev.t }, exam: { n: r.exam.n, netR: r.exam.netR, t: r.exam.t },
  }));
  return { v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: p.res.changes, best: p.res.verdict.pick ?? p.res.control, strategies, period: p.res.period, stocks: p.res.stocks, iter28: p.res };
}
