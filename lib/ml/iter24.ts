import type { MlResult, MlStrategy } from './ledger';
import type { I22P } from './iter22';

/** Algo Lab iteration 24's result (safe to import in the browser): the daily list on W (scripts/ml_iter24.py merge) */
export interface I24Row {
  id: string; name: string; desc?: string; dev: I22P; exam: I22P; shadow: I22P; all: I22P; untouched: I22P;
  byMonth: Record<string, number>; draws: Record<string, number>; money: { perMonth: number };
}
export interface I24Weight { fact: string; base: number; low: number; high: number; lift: number }
export interface Iter24 {
  table: I24Row[];
  versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean; drawsBeating: number }[];
  verdict: { pick: string | null; outcome: string; message: string };
  weights?: I24Weight[] | null; stocksPerDay?: number; control: string; draws: string[]; rule?: Record<string, number>;
  period?: { from: string; to: string }; stocks?: number;
}

const CHANGES = [
  'Built on iteration 22\'s pick, W (iteration 10\'s setup on every ₹250–1000 stock, ₹300 risk, 2 a day): widen the pool to find where the edge lives, then shrink it.',
  'Before each day every stock is scored on facts known before the open (daily candles to yesterday, today\'s gap): a walk-forward model of how good W\'s short was on it that morning. W trades only the day\'s best 30, 50 or 100; its models, bars and cap unchanged.',
  'Against W on the full list and a random list of 50; rule fixed before the run.',
];

export function buildIter24(p: { runId: string; createdAt: number; code: string | null; iteration: number; res: Iter24 }): MlResult & { v: 3; iter24: Iter24; period?: { from: string; to: string }; stocks?: number } {
  const strategies: MlStrategy[] = p.res.table.map((r) => ({
    id: r.id, name: r.name,
    overall: { n: r.all.n, netR: r.all.netR, t: r.all.t, monthsGreen: r.all.monthsGreen, monthsTraded: r.all.months },
    dev: { n: r.dev.n, netR: r.dev.netR, t: r.dev.t }, exam: { n: r.exam.n, netR: r.exam.netR, t: r.exam.t },
  }));
  return { v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: CHANGES, best: p.res.verdict.pick ?? 'W', strategies, period: p.res.period, stocks: p.res.stocks, iter24: p.res };
}
