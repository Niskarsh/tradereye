import { putJson, type RunStatus, type Store } from '../setups/store';
import { EXIT_BY, replayTrades, type ExitTrade, type ReplayDeps } from './iter26Exit';
import { I27_PER_RISK, I27_RISKS, I27_STATUS_KEY } from './iter27Meta';

/**
 * Algo Lab iteration 27 (scripts/ml-iter27-replay.ts): iteration 26's C and TP2 trades ridden again from S3 out by 15:09
 * at each risk size: the result after that size's charges and the position in rupees (the impact and the capital are
 * worked out in scripts/ml_iter27.py from the position and the stock's turnover).
 */
export const I27_SHORTS = I27_RISKS.flatMap((risk) => I27_PER_RISK.map((k) => ({
  target: k.startsWith('tp2') ? 1 : 0.5, end: EXIT_BY, risk, out: k.endsWith('Pos') ? 'position' as const : 'net' as const,
})));

/** C's and TP2's trades in iteration 26's kept draws ({draw: {strategies, untouched}}) */
export function tradesOfKeep(keep: Record<string, { strategies: { id: string; trades: unknown[][] }[]; untouched?: { id: string; trades: unknown[][] }[] }>): ExitTrade[] {
  const seen = new Map<string, ExitTrade>();
  for (const sh of Object.values(keep)) {
    for (const s of [...sh.strategies, ...(sh.untouched ?? [])]) {
      if (s.id !== 'C' && s.id !== 'TP2') continue;
      for (const t of s.trades) { const x = { day: String(t[0]), sym: String(t[1]), time: String(t[2]) }; seen.set(`${x.sym}|${x.day}|${x.time}`, x); }
    }
  }
  return [...seen.values()].sort((a, b) => (a.day + a.sym + a.time).localeCompare(b.day + b.sym + b.time));
}

export async function runIter27(runId: string, startedAt: number, trades: ExitTrade[], deps: ReplayDeps & { store: Store }) {
  const r = await replayTrades(runId, startedAt, trades, I27_SHORTS, I27_STATUS_KEY, 'Riding iteration 26\'s trades again at each size (S3 only, dataset done)', deps);
  await putJson(deps.store, I27_STATUS_KEY, { runId, state: 'running', phase: 'Sizes compared (S3 only, dataset done): the rule', startedAt, updatedAt: (deps.now ?? Date.now)() } satisfies RunStatus);
  return r;
}
