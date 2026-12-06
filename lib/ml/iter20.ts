import type { MlResult, MlStrategy } from './ledger';

/**
 * Algo Lab iteration 20's result (safe to import in the browser): the intraday selectivity test (scripts/ml_iter20.py merge)
 * and iteration 19's swing test re-run on corrected data (scripts/ml_iter20.py swing), filed together as one iteration.
 */
export interface I20P { n: number; netR: number; t: number; sumR: number; hit?: number; maxDD?: number; pain?: number; rMonth?: number; worstMonth?: number; monthsGreen?: number; months?: number; perWeek?: number; maxPerDay?: number }
export interface I20Row {
  id: string; base: string; veto: string; name: string; desc?: string;
  dev: I20P; exam: I20P; shadow: I20P; all: I20P; untouched: I20P; standAside: number;
  byMonth: Record<string, number>; draws: Record<string, { exam: number; examN: number; dev: number }>;
  money: { perMonth300: number; samePainRisk: number | null; samePainPerMonth: number | null };
}
export interface I20Score {
  cuts: number[]; rows: { fifth: number; from: number | null; to: number | null; dev: I20P; unseen: I20P }[];
  spread: number | null; stepsUp: number; rank: number | null; works: boolean; message: string; unseenTrades: number;
}
export interface I20Intraday {
  table: I20Row[];
  versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean; drawsBeating: number }[];
  verdict: { pick: string | null; outcome: string; message: string };
  control: string; score: I20Score | null; draws: string[]; vetoes: { monthStop: number; weekStop: number };
  period?: { from: string; to: string }; stocks?: number; rule?: Record<string, number>;
}
/** the swing block: iteration 19's shape (components/algo/Iter19Card.tsx reads it) */
export type I20Swing = { verdict: { pick: string | null; outcome: string; message: string }; [k: string]: unknown };
export interface Iter20 { intraday?: I20Intraday; intradayMissing?: string; swing?: I20Swing; swingMissing?: string; swingChanges?: string[] }

const CHANGES = [
  'Intraday, built on iteration 10 (Algo Live as now): is selectivity the answer? Same models and facts; stricter bars set on the 3 months before (~5 and ~3 trades a week, never more than 2 a day, never filled first-come), and two day-level vetoes (stop for the month at −4R; sit out the week after a −3R week).',
  'Score check: Algo Live as now\'s trades in fifths by how far the score cleared the bar, judged on months the model never saw.',
  'Swing: iteration 19 re-run on corrected daily data (2015–2018 had come back dated 2025–2028; 1,064 stocks had been dropped when one piece failed; splits and bonuses are now evened out).',
];

export function buildIter20(p: { runId: string; createdAt: number; code: string | null; iteration: number; intra?: I20Intraday & { changes?: string[] }; swing?: { iter19?: I20Swing; changes?: string[]; period?: { from: string; to: string }; stocks?: number }; intradayMissing?: string; swingMissing?: string }): MlResult & { v: 3; iter20: Iter20; period?: { from: string; to: string }; stocks?: number } {
  const strategies: MlStrategy[] = (p.intra?.table ?? []).map((r) => ({
    id: r.id, name: r.name,
    overall: { n: r.all.n, netR: r.all.netR, t: r.all.t, monthsGreen: r.all.monthsGreen, monthsTraded: r.all.months },
    dev: { n: r.dev.n, netR: r.dev.netR, t: r.dev.t }, exam: { n: r.exam.n, netR: r.exam.netR, t: r.exam.t },
  }));
  const swing = p.swing?.iter19;
  return {
    v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: CHANGES,
    best: p.intra?.verdict.pick ?? 'N1055', strategies,
    period: p.intra?.period ?? p.swing?.period, stocks: p.intra?.stocks ?? p.swing?.stocks,
    iter20: {
      intraday: p.intra, intradayMissing: p.intra ? undefined : p.intradayMissing ?? 'The intraday part is missing.',
      swing, swingMissing: swing ? undefined : p.swingMissing ?? 'The swing part is missing.', swingChanges: p.swing?.changes,
    },
  };
}
