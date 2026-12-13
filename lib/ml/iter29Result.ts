import type { MlResult, MlStrategy } from './ledger';
import type { I23Block, I23Check, I23Money } from './iter23Result';

/**
 * Algo Lab iteration 29's result (safe to import in the browser): iteration 25's multi-day pass confirmed at Nik's ₹20,000,
 * cash first (scripts/ml_iter29.py). MTF rows are a comparison only and never pass.
 */
export interface I29Row {
  id: string; version: string; mode: string; name: string; periods: Record<'dev' | 'exam' | 'untouched' | 'shadow' | 'all', I23Block>;
  draws: Record<string, number>; checks: I23Check[]; pass: boolean; holdDays: number; worstDrop: number; worstDropPct: number; cash: boolean;
}
export interface I29Daily {
  table: I29Row[]; verdict: { pick: string | null; outcome: string; message: string };
  adding: Record<string, Record<'dev' | 'exam' | 'untouched', { pyramid: number; fullSize: number }> & { addsNeeded: boolean }>;
  details: Record<string, [string, string, number, number][]>; modes: Record<string, string>; versions: Record<string, string>;
  mtfStocks: number | null; periods: Record<string, string>; candidates: number; period?: { from: string; to: string }; stocks?: number;
}
export interface Iter29 { daily?: I29Daily; dailyMissing?: string }

const CHANGES = [
  'Confirms iteration 25\'s multi-day pass (B with more room) without a loan: ₹20,000 cash, one, two or three trades at a time. MTF kept only as a comparison (on the stocks Dhan funds, at their own leverage; and iteration 25\'s 4× on every stock) and never picked.',
  'Same entries as iteration 25. Versions: B (control), a 1.5-unit trail, the same bought full size at once (are the adds needed?), a 3-unit first stop, and both together, with and without adds.',
  'Rule fixed before the run: iteration 23\'s five checks plus the worst drop over all months at most ₹6,000 (30% of ₹20,000). Only cash rows can pass.',
];

export function buildIter29(p: { runId: string; createdAt: number; code: string | null; iteration: number; daily?: I29Daily; dailyMissing?: string }): MlResult & { v: 3; iter29: Iter29; period?: { from: string; to: string }; stocks?: number } {
  const toR = (m: I23Money) => ({ n: m.n, netR: m.perTrade, t: m.t });
  const strategies: MlStrategy[] = (p.daily?.table ?? []).map((r) => ({ id: r.id, name: r.name, overall: { ...toR(r.periods.all.pyramid), monthsGreen: r.periods.all.pyramid.monthsGreen, monthsTraded: r.periods.all.pyramid.months }, dev: toR(r.periods.dev.pyramid), exam: toR(r.periods.exam.pyramid) }));
  return {
    v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: CHANGES,
    best: p.daily?.verdict.pick ?? 'none', strategies, period: p.daily?.period, stocks: p.daily?.stocks,
    iter29: { daily: p.daily, dailyMissing: p.daily ? undefined : p.dailyMissing ?? 'The run did not finish.' },
  };
}
