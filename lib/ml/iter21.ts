import type { MlResult, MlStrategy } from './ledger';

/**
 * Algo Lab iteration 21's result (safe to import in the browser): iteration 10 with the short's entry moved up by the
 * charges (scripts/ml_iter21.py merge). Every number is R of iteration 10's own risk; a signal whose order never filled
 * counts as 0R.
 */
export interface I21P {
  signals: number; fills: number; fillRate: number; rFill: number; sumR: number; rMonth: number; t: number; hit: number;
  maxDD: number; pain: number; worstMonth: number; monthsGreen: number; months: number;
  /** iteration 10's R a trade on the signals this version filled / missed */
  filledCtrl: number | null; missedCtrl: number | null; missed: number;
}
export interface I21Row {
  id: string; name: string; desc?: string;
  dev: I21P; exam: I21P; shadow: I21P; all: I21P; untouched: I21P;
  byMonth: Record<string, number>;
  draws: Record<string, { examRMonth: number; examSignals: number; devRMonth: number }>;
  money: { perMonth300: number };
}
export interface Iter21 {
  table: I21Row[];
  versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean; drawsBeating: number }[];
  verdict: { pick: string | null; outcome: string; message: string };
  selection: { rows: { id: string; filledCtrl: number; missedCtrl: number; missed: number; fillRate: number }[]; message: string };
  check: { signals: number; missing: number; simSame: number; cTicks: { median: number | null; p10: number | null; p90: number | null } };
  control: string; draws: string[]; rule?: Record<string, number>;
  period?: { from: string; to: string }; stocks?: number;
}

const CHANGES = [
  'Built on iteration 10 (Algo Live as now): same models, bars and signals; stop, target and quantity unchanged.',
  'The short is a limit order placed higher than iteration 10\'s market entry: by this trade\'s charges in ticks (iteration 10\'s entry becomes the true break-even after costs), by half of that, by 2 and by 4 ticks; each waiting 10, 20 or 30 minutes, cancelled if price reaches the target first.',
  'An order that never fills is no trade (0R), its slot not reused. Judged on R a month over all signals, and on whether the missed orders were iteration 10\'s winners.',
];

export function buildIter21(p: { runId: string; createdAt: number; code: string | null; iteration: number; res: Iter21 }): MlResult & { v: 3; iter21: Iter21; period?: { from: string; to: string }; stocks?: number } {
  const strategies: MlStrategy[] = p.res.table.map((r) => ({
    id: r.id, name: r.name,
    overall: { n: r.all.fills, netR: r.all.rFill, t: r.all.t, monthsGreen: r.all.monthsGreen, monthsTraded: r.all.months },
    dev: { n: r.dev.fills, netR: r.dev.rFill, t: r.dev.t }, exam: { n: r.exam.fills, netR: r.exam.rFill, t: r.exam.t },
  }));
  return {
    v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: CHANGES,
    best: p.res.verdict.pick ?? 'N1055', strategies, period: p.res.period, stocks: p.res.stocks, iter21: p.res,
  };
}
