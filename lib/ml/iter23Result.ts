import type { MlResult, MlStrategy } from './ledger';

/**
 * Algo Lab iteration 23's result (safe to import in the browser): the move-first search, intraday (scripts/ml_iter23.py
 * merge) and multi-day (scripts/ml_iter23.py daily). Money is in rupees at Nik's ₹20,000.
 */
export interface I23Money { n: number; perTrade: number; t: number; sum: number; perMonth: number; hit: number; maxDD: number; worstMonth: number; monthsGreen: number; months: number }
export interface I23Block { pyramid: I23Money; onePiece?: I23Money; fullSize?: I23Money; candleTrail?: I23Money; tenDayLowTrail?: I23Money; randomPerTrade: number | null; vsRandom: { perTrade: number; t: number } }
export interface I23Check { label: string; ok: boolean }
export interface I23Weight { fact: string; base: number; low: number; high: number; lift: number }
export interface I23IntraRow {
  id: string; name: string; desc?: string; dev: I23Block; exam: I23Block; shadow: I23Block; all: I23Block; untouched: I23Money | null;
  draws: Record<string, number>; checks: I23Check[]; pass: boolean; addingWorks: boolean | null; trailBetter: boolean | null; byMonth: Record<string, number>;
  facts?: [string, number][] | null;
}
export interface I23Intra {
  table: I23IntraRow[]; verdict: { pick: string | null; outcome: string; message: string };
  weights?: Record<string, I23Weight[]>; moveRate?: Record<string, number>; moveSize?: Record<string, Record<string, number>>;
  draws: string[]; period?: { from: string; to: string }; stocks?: number;
}
export interface I23DailyRow {
  id: string; version: string; mode: string; name: string; periods: Record<'dev' | 'exam' | 'untouched' | 'shadow' | 'all', I23Block>;
  draws: Record<string, number>; checks: I23Check[]; pass: boolean; addingWorks: boolean | null; holdDays: number;
}
export interface I23End {
  message: string; facts: I23Weight[]; better: boolean; pick?: number; moves?: number;
  rules: { thr: number; actedOn: number; dev: { learnedEnd: number; trail: number; trades: number }; exam: { learnedEnd: number; trail: number; trades: number }; untouched: { learnedEnd: number; trail: number; trades: number } }[];
}
export interface I23Daily {
  table: I23DailyRow[]; verdict: { pick: string | null; outcome: string; message: string };
  weights: Record<string, I23Weight[]>; moveRate: Record<string, number>; moveSize: Record<string, number>; end: I23End;
  details: Record<string, [string, string, number, number, number][]>; modes: Record<string, string>; periods: Record<string, string>;
  candidates: number; period?: { from: string; to: string }; stocks?: number;
}
export interface Iter23 { intraday?: I23Intra; intradayMissing?: string; daily?: I23Daily; dailyMissing?: string }

const CHANGES = [
  'From zero, no setup named: every move a trailing stop could ride (2 units or more, no cap), what came before its start and what marked its end. A unit is ¼ of the usual daily range intraday, the whole usual daily range on daily candles.',
  'The trade: a first piece, at most 2 adds (+1 and +2 units), every stop to break-even before the first add, then a 1-unit trail to the end. A: first stop 1 unit away; B: 2 units ("never a unit against first" dropped).',
  'Nik\'s ₹20,000 only: intraday ₹1 lakh at 5× (both sides, ₹250–1000 stocks); multi-day delivery longs on every liquid NSE stock, ₹20,000 cash one trade at a time (MTF 4× beside it). Against random moments, one piece, and full size at once; rules fixed before the run.',
];

export function buildIter23(p: { runId: string; createdAt: number; code: string | null; iteration: number; intra?: I23Intra; daily?: I23Daily; intradayMissing?: string; dailyMissing?: string }): MlResult & { v: 3; iter23: Iter23; period?: { from: string; to: string }; stocks?: number } {
  const toR = (m: I23Money) => ({ n: m.n, netR: m.perTrade, t: m.t });
  const strategies: MlStrategy[] = [
    ...(p.intra?.table ?? []).map((r) => ({ id: `I${r.id}`, name: r.name, overall: { ...toR(r.all.pyramid), monthsGreen: r.all.pyramid.monthsGreen, monthsTraded: r.all.pyramid.months }, dev: toR(r.dev.pyramid), exam: toR(r.exam.pyramid) })),
    ...(p.daily?.table ?? []).map((r) => ({ id: r.id, name: r.name, overall: { ...toR(r.periods.all.pyramid), monthsGreen: r.periods.all.pyramid.monthsGreen, monthsTraded: r.periods.all.pyramid.months }, dev: toR(r.periods.dev.pyramid), exam: toR(r.periods.exam.pyramid) })),
  ];
  return {
    v: 3, iteration: p.iteration, runId: p.runId, createdAt: p.createdAt, code: p.code, changes: CHANGES,
    best: p.intra?.verdict.pick ? `I${p.intra.verdict.pick}` : p.daily?.verdict.pick ?? 'none', strategies,
    period: p.daily?.period ?? p.intra?.period, stocks: p.daily?.stocks ?? p.intra?.stocks,
    iter23: {
      intraday: p.intra, intradayMissing: p.intra ? undefined : p.intradayMissing ?? 'The intraday part is missing.',
      daily: p.daily, dailyMissing: p.daily ? undefined : p.dailyMissing ?? 'The multi-day part is missing.',
    },
  };
}
