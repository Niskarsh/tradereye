import type { MlResult, MlStrategy } from './ledger';
import type { I26Row } from './iter26';

/** Algo Lab iteration 31's result (safe to import in the browser): position size by confidence (scripts/ml_iter31.py merge) */
export interface I31Row extends I26Row {
  /** R made per R put at risk: did the bigger sizes go on the better trades */
  perRisked: { dev: number; exam: number; all: number; untouched: number | null };
  /** the share of 1000 random deals of the same sizes it beats (null: the control) */
  twins: number | null;
  /** R a month if the max risk were raised until its deepest drop is the control's */
  atSameDrop: number;
}
export interface Iter31 {
  iteration: number; changes: string[]; table: I31Row[]; control: string; draws: string[]; rule?: Record<string, number>;
  /** does a higher score win more? the control's trades in fifths by score */
  score: { rows: { fifth: number; n: number; netR: number | null; win: number | null }[]; corr: number; t: number; knows: boolean; message: string };
  versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean; drawsBeating: number }[];
  verdict: { pick: string | null; outcome: string; message: string };
  period?: { from: string; to: string }; stocks?: number;
}

export function buildIter31(p: { runId: string; createdAt: number; code: string | null; iteration: number; res: Iter31 }): MlResult & { v: 3; iter31: Iter31; period?: { from: string; to: string }; stocks?: number } {
  const strategies: MlStrategy[] = p.res.table.map((r) => ({
    id: r.id, name: r.name,
    overall: { n: r.all.n, netR: r.all.netR, t: r.all.t, monthsGreen: r.all.monthsGreen, monthsTraded: r.all.months },
    dev: { n: r.dev.n, netR: r.dev.netR, t: r.dev.t }, exam: { n: r.exam.n, netR: r.exam.netR, t: r.exam.t },
  }));
  return { v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: p.res.changes, best: p.res.verdict.pick ?? p.res.control, strategies, period: p.res.period, stocks: p.res.stocks, iter31: p.res };
}
