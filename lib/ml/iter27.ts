import type { MlResult, MlStrategy } from './ledger';
import type { I26Row } from './iter26';

/** Algo Lab iteration 27's result (safe to import in the browser): how far TP2 scales (scripts/ml_iter27.py merge) */
export interface I27Row extends I26Row {
  risk: number; version: 'C' | 'TP2';
  /** the capital the day's positions need at 5× margin: the most any day needed, and 95% of days */
  capital: { max: number; p95: number };
  /** each order against the stock's daily turnover (a share: 0.001 = 0.1%) */
  orderShare: { median: number | null; max: number | null };
}
export interface Iter27 {
  iteration: number; changes: string[]; table: I27Row[]; risks: number[]; draws: string[];
  versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean; drawsBeating: number }[];
  verdict: { pick: string | null; outcome: string; message: string; fitsToday: number | null };
  period?: { from: string; to: string }; stocks?: number;
}

export function buildIter27(p: { runId: string; createdAt: number; code: string | null; iteration: number; res: Iter27 }): MlResult & { v: 3; iter27: Iter27; period?: { from: string; to: string }; stocks?: number } {
  const strategies: MlStrategy[] = p.res.table.map((r) => ({
    id: r.id, name: r.name,
    overall: { n: r.all.n, netR: r.all.netR, t: r.all.t, monthsGreen: r.all.monthsGreen, monthsTraded: r.all.months },
    dev: { n: r.dev.n, netR: r.dev.netR, t: r.dev.t }, exam: { n: r.exam.n, netR: r.exam.netR, t: r.exam.t },
  }));
  return { v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: p.res.changes, best: p.res.verdict.pick ?? 'TP2-300', strategies, period: p.res.period, stocks: p.res.stocks, iter27: p.res };
}
