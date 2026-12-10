import type { MlResult, MlStrategy } from './ledger';
import type { I20Swing } from './iter20';

/**
 * Algo Lab iteration 22's result (safe to import in the browser): what held up across iterations 1-21, combined. Intraday
 * (scripts/ml_iter22.py merge): iteration 10's setup on ₹250-1000 at ₹300 risk and bigger sizes, with and without the
 * week pause, against Algo Live as now. Swing (scripts/ml_iter22.py swing): the results-day volume swing, risk-sized.
 */
export interface I22P { n: number; netR: number; t: number; sumR: number; rMonth: number; maxDD: number; pain: number; worstMonth: number; monthsGreen: number; months: number }
export interface I22Row {
  id: string; base: string; veto: string; universe: string; name: string; desc?: string;
  dev: I22P; exam: I22P; shadow: I22P; all: I22P; untouched: I22P;
  byMonth: Record<string, number>; draws: Record<string, { dev: number; exam: number; devRMonth: number }>;
  money: { riskInr: number; perMonth: number; devPerMonth: number };
}
export interface I22Intraday {
  table: I22Row[];
  versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean; riskInr: number }[];
  verdict: { pick: string | null; size: string | null; outcome: string; message: string };
  control: string; draws: string[]; stopPct: number | null; rule?: Record<string, number>;
  period?: { from: string; to: string }; stocks?: number;
}
export interface Iter22 { intraday?: I22Intraday; intradayMissing?: string; swing?: I20Swing; swingMissing?: string; swingChanges?: string[] }

const CHANGES = [
  'Built from what held up across iterations 1–21: iteration 10\'s setup carries the edge (about +0.09R a trade before costs), costs take about as much at ₹250–340, and ₹250–1000 had about twice the edge before costs.',
  'Intraday: F exactly as Algo Live trades it on ₹250–1000 (every stock, and ₹100 crore+ a day), at ₹300 risk and at ₹1 / ₹3 lakh positions, each with and without sitting out the week after a −3R week; against Algo Live as now; placebo kept.',
  'Swing: the results-day gap on 2× volume and the ML pick, each trade risking 1% of ₹20,000 (the fix for its drawdown); iteration 19\'s rule otherwise unchanged.',
];

export function buildIter22(p: { runId: string; createdAt: number; code: string | null; iteration: number; intra?: I22Intraday; swing?: { iter19?: I20Swing; changes?: string[]; period?: { from: string; to: string }; stocks?: number }; intradayMissing?: string; swingMissing?: string }): MlResult & { v: 3; iter22: Iter22; period?: { from: string; to: string }; stocks?: number } {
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
    iter22: {
      intraday: p.intra, intradayMissing: p.intra ? undefined : p.intradayMissing ?? 'The intraday part is missing.',
      swing, swingMissing: swing ? undefined : p.swingMissing ?? 'The swing part is missing.', swingChanges: p.swing?.changes,
    },
  };
}
