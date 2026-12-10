import type { MlResult, MlStrategy } from './ledger';
import type { I23Block, I23Check, I23IntraRow, I23Money } from './iter23Result';

/**
 * Algo Lab iteration 25's result (safe to import in the browser): multi-day B refined (scripts/ml_iter25.py daily) and the
 * last intraday pyramid try (scripts/ml_iter25.py merge). Money in rupees at Nik's ₹20,000.
 */
export interface I25DailyRow {
  id: string; version: string; mode: string; name: string; periods: Record<'dev' | 'exam' | 'untouched' | 'shadow' | 'all', I23Block>;
  draws: Record<string, number>; checks: I23Check[]; pass: boolean; holdDays: number;
}
export interface I25Daily {
  table: I25DailyRow[]; verdict: { pick: string | null; outcome: string; message: string };
  adding: Record<string, Record<'dev' | 'exam' | 'untouched', { pyramid: number; onePiece: number; fullSize: number }> & { works: boolean }>;
  details: Record<string, [string, string, number, number][]>; modes: Record<string, string>; versions: Record<string, string>;
  periods: Record<string, string>; candidates: number; period?: { from: string; to: string }; stocks?: number;
}
export interface I25Intra {
  table: I23IntraRow[]; verdict: { pick: string | null; outcome: string; message: string }; gate: number | null;
  draws: string[]; period?: { from: string; to: string }; stocks?: number;
}
export interface Iter25 { intraday?: I25Intra; intradayMissing?: string; daily?: I25Daily; dailyMissing?: string }

const CHANGES = [
  'Refines iteration 23. Multi-day: one start model picks B\'s entries (2-unit first stop); every version manages the same entries: as before, one piece, full size at once, a 1.5-unit trail, a 3-unit first stop, adds of ½ and ¼ (Trader Tom\'s decreasing increments), and selling a piece on a climax day.',
  'More trades at ₹20,000: cash one or two at a time, MTF 4× two or three at a time.',
  'Intraday, the last pyramid try: a unit of ½ the usual daily range (iteration 23\'s ¼ lost to charges), equal or decreasing adds, and busy stocks only (relative volume in its top fifth). Rules fixed before the run.',
];

export function buildIter25(p: { runId: string; createdAt: number; code: string | null; iteration: number; intra?: I25Intra; daily?: I25Daily; intradayMissing?: string; dailyMissing?: string }): MlResult & { v: 3; iter25: Iter25; period?: { from: string; to: string }; stocks?: number } {
  const toR = (m: I23Money) => ({ n: m.n, netR: m.perTrade, t: m.t });
  const strategies: MlStrategy[] = [
    ...(p.intra?.table ?? []).map((r) => ({ id: `I${r.id}`, name: r.name, overall: { ...toR(r.all.pyramid), monthsGreen: r.all.pyramid.monthsGreen, monthsTraded: r.all.pyramid.months }, dev: toR(r.dev.pyramid), exam: toR(r.exam.pyramid) })),
    ...(p.daily?.table ?? []).map((r) => ({ id: r.id, name: r.name, overall: { ...toR(r.periods.all.pyramid), monthsGreen: r.periods.all.pyramid.monthsGreen, monthsTraded: r.periods.all.pyramid.months }, dev: toR(r.periods.dev.pyramid), exam: toR(r.periods.exam.pyramid) })),
  ];
  return {
    v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: CHANGES,
    best: p.daily?.verdict.pick ?? (p.intra?.verdict.pick ? `I${p.intra.verdict.pick}` : 'none'), strategies,
    period: p.daily?.period ?? p.intra?.period, stocks: p.daily?.stocks ?? p.intra?.stocks,
    iter25: { intraday: p.intra, intradayMissing: p.intra ? undefined : p.intradayMissing ?? 'The intraday part is missing.', daily: p.daily, dailyMissing: p.daily ? undefined : p.dailyMissing ?? 'The multi-day part is missing.' },
  };
}
