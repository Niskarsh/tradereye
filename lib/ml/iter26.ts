import type { MlResult, MlStrategy } from './ledger';
import type { I22P } from './iter22';
import type { I24Weight } from './iter24';

/** Algo Lab iteration 26's result (safe to import in the browser): refining W on the daily list (scripts/ml_iter26.py merge) */
export interface I26Row {
  id: string; name: string; desc?: string; sizeCheck?: boolean; dev: I22P; exam: I22P; shadow: I22P; all: I22P; untouched: I22P;
  byMonth: Record<string, number>; draws: Record<string, number>; money: { perMonth: number };
  /** sized versions: average size (1 = ₹300), the largest, and the share of trades at less than 1x */
  size?: { mean: number; max: number; half: number };
}
export interface Iter26 {
  table: I26Row[];
  versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean; drawsBeating: number }[];
  verdict: { pick: string | null; outcome: string; message: string };
  /** which version each step built on: the base for sizing, the sizing the streak cuts used, the streak version that passed */
  stages: { base: string; sizing: string; streak: string | null };
  weights?: I24Weight[] | null; stocksPerDay?: number; control: string; reference?: string; draws: string[]; rule?: Record<string, number>;
  period?: { from: string; to: string }; stocks?: number;
  /** the 15:09 re-check (scripts/ml_iter26_exit.py): its own description, and how many trades the 15:15 ride redone matched */
  changes?: string[]; check?: { matched: number; trades: number };
}

const CHANGES = [
  'Built on iteration 24: W (iteration 10\'s setup on ₹250–1000, ₹300 risk, 2 a day) on the day\'s best 50 is the control C: about the same edge as the full list, a much smaller pool to score at each close.',
  'R50: the same list with its label clip widened from ±1.5R to ±3R, so stocks whose shorts run far count fully. SC / SR: the first trade of the day any of the 50, the second only a top-20 stock. TP2 / TP3: C\'s same model with the target at 2R / 3R (1 / 1.5 usual daily ranges); the stop stays 1R.',
  'Sizing on the best of those: A never above ₹300 (rank 1–30 1×, 31–50 0.75×), B up to ₹450 (rank 1–10 1.5×, 11–30 1×, 31–50 0.75×); by morning rank, by signal strength (thirds of how far it cleared its bar, cut on earlier months only) or both.',
  'Losing streaks on the best sizing: half size while the last 20 / 10 / 5 trades (from earlier days) are net negative. Rule fixed before the run, each against C.',
];

export function buildIter26(p: { runId: string; createdAt: number; code: string | null; iteration: number; res: Iter26 }): MlResult & { v: 3; iter26: Iter26; period?: { from: string; to: string }; stocks?: number } {
  const strategies: MlStrategy[] = p.res.table.map((r) => ({
    id: r.id, name: r.name,
    overall: { n: r.all.n, netR: r.all.netR, t: r.all.t, monthsGreen: r.all.monthsGreen, monthsTraded: r.all.months },
    dev: { n: r.dev.n, netR: r.dev.netR, t: r.dev.t }, exam: { n: r.exam.n, netR: r.exam.netR, t: r.exam.t },
  }));
  return { v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: p.res.changes ?? CHANGES, best: p.res.verdict.pick ?? p.res.control, strategies, period: p.res.period, stocks: p.res.stocks, iter26: p.res };
}
