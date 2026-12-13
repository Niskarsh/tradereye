import { relabelSized } from './sized';
import type { Iter20 } from './iter20';
import type { Iter21 } from './iter21';
import type { Iter22 } from './iter22';
import type { I23Block, I23Weight, Iter23 } from './iter23Result';
import type { Iter24 } from './iter24';
import type { Iter25 } from './iter25Result';
import type { Iter26 } from './iter26';
import type { Iter27 } from './iter27';
import type { Iter28 } from './iter28';
import type { Iter29 } from './iter29';
import type { Iter30 } from './iter30Result';
/**
 * One Algo Lab iteration as a Markdown file, for pasting into a chat with Claude: everything the Algo Lab page shows for
 * every version (not only the one open on screen). Built from the same JSON the page loads, so nothing new is fetched.
 * Layout: header, what changed, verdict (if any), the floor x cap grids (if any), ONE summary table of all versions
 * (one row each, ids in the first column), then a section per version (### id).
 */

/* The page's types are richer; only what is printed here is described, all optional, so an older iteration still exports. */
type Num = number | null | undefined;
interface S { n?: number; hit?: number; netR?: number; gross?: number; sumR?: number; inr?: number; t?: number }
interface P extends S { monthsGreen?: number; monthsTraded?: number; monthsTotal?: number; maxDrawdownR?: number; inrPerMonth?: number; pass?: boolean | null; from?: string }
interface Strat {
  id: string; name: string; desc?: string;
  baseline?: { long?: number; short?: number; longGross?: number; shortGross?: number };
  overall?: P; dev?: P; exam?: P; shadow?: P | null;
  ic?: { mean?: Num; positive?: number; months?: number };
  daily?: { tradingDays?: number; daysWithTrades?: number; perTradedDay?: number; maxPerDay?: number; at0935?: number; greenDays?: number; worstDayR?: number; bestDayR?: number; worstWeekR?: number; greenWeeks?: number } | null;
  money?: { basis?: 'size' | 'own'; riskInr?: number; sizeLabel?: string; stopPct?: number; position?: number; maxPerDay?: number; margin?: number; tradesPerMonth?: number; perTrade?: number; perMonth?: number; capital?: number; pct?: number; worstMonth?: number; bestMonth?: number; maxDrawdownR?: number } | null;
  costs?: { name: string; dev?: S; devMonths?: [number, number]; exam?: S }[] | null;
  bySide?: { long?: S; short?: S }; byHour?: (S & { hour: string })[];
  months?: (S & { month: string; ic?: Num; note?: string; exam?: boolean })[];
  importance?: { label: string; share: number }[];
  liked?: { side: string; label: string; z: number; taken: number; all: number }[];
  recent?: { day: string; sym: string; time: string; side: string; pred: number; net: number }[];
  bands?: (S & { band: string })[] | null;
  /** (iteration 15) decide-month R by the third of the market's 20-day move; days that lost 2R / 3R+ */
  regime?: { cuts?: number[] | null; low?: { n: number; netR: number | null }; mid?: { n: number; netR: number | null }; high?: { n: number; netR: number | null }; examHotShare?: number | null } | null;
  badDays?: { days: number; le2: number; le3: number } | null;
  /** (iteration 16) rupees from its own positions */
  inr?: { perMonth: number; examPerMonth: number; avgPosition: number | null; avgRisk: number | null; capital: number } | null;
  nsCheck?: { base: string; decide: { months: number; n: number; sumR: number; rupees: number }; exam: { months: number; n: number; sumR: number; rupees: number } } | null;
}
interface Untouched { id: string; name?: string; from?: string; to?: string; overall?: P }
interface Noise { strategy: string; devMin: number; devMax: number; devMean: number; draws?: { draw: string; devNetR: number; devT: number }[] }
interface Cell { id: string; size: number; floor: number | 'aware'; cap: number; n: number; netR: number; t: number; rPerMonth: number; tradesPerMonth: number; exam: boolean; pool: number | null; solid: boolean; candidate: boolean; gate?: boolean; inrPerMonth?: number }
interface Block { size: number; gate: boolean; cells: number; strong: number; examOk: number; holds: boolean; best: string | null; inrPerMonth: number | null }
/** (iteration 17) scripts/ml_iter17_layers.py's block; only what is printed here */
interface I17P { n: number; netR: number; t: number; monthsGreen?: number; monthsTraded?: number; pass?: boolean | null }
interface I17Check { cases: number; stocks: number; maxShare: number | null; quarters: [number, number] | null; looMin: number | null; total: number; pass: boolean }
export interface ExportIter17 {
  table: { id: string; version: string; be: number; name: string; dev: I17P; exam: I17P; shadow?: I17P; untouched: (I17P & { lessons?: string[] }) | null; draws: Record<string, { n: number; netR: number; sizeR: number }>; atSize: { dev: I17P; exam: I17P } }[];
  placeboC?: { name: string; dev: I17P } | null; placebo?: { dev: I17P } | null; oldFills?: { dev: I17P; exam: I17P } | null;
  lessons?: Record<string, { final: Record<string, I17Check>; active: { month: string; active: string[] }[] }>;
  losses?: Record<string, Record<string, number>>;
  verdict: { message: string; outcome: string; versions: { id: string; name: string; gain: number; checks: { label: string; ok: boolean }[]; pass: boolean }[]; breakEven: { id: string; version: string; at: number; dev: number; exam: number; untouched: number | null; pass: boolean }[]; placeboClean?: boolean; placeboCGap?: number | null };
  data?: { sectors?: { ok: boolean; source?: string; indices?: string[]; missingIndustries?: string[]; stockDaysWithSector?: number; stockDays?: number; error?: string }; results?: { ok: boolean; meetings?: number; stocks?: number; flaggedStockDays?: number; error?: string } };
  structureFacts?: Record<string, { inTop15: { label: string; share: number }[] }>;
}
/** (iteration 18) scripts/ml_iter18_exits.py's block; only what is printed here */
interface I18Row { id: string; arm: string; kind: string; name: string; dev: I17P & { sumR?: number }; exam: I17P; shadow?: I17P; untouched: I17P | null; gain: number; pairedT: number; examSumR: number; perMonthR: number; draws: Record<string, { n: number; netR: number; t: number }> }
interface I18Action { action: string; name: string; n: number; sumR: number; saved: number; savedN: number; cut: number; cutN: number; wouldWin: number; wouldLose: number }
export interface ExportIter18 {
  table: I18Row[];
  verdict: { message: string; outcome: string; pick: string | null; versions: { id: string; name: string; gain: number; checks: { label: string; ok: boolean }[]; pass: boolean }[]; volumePrice: Record<string, { gap: number; credit: boolean }> };
  exits?: Record<string, { trades: number; acted: number; byAction: I18Action[]; byLook: { look: string; n: number; sumR: number }[]; byHalf?: { half: string; trades: number; acted: number; gain: number; right: number; wrong: number }[] }>;
  missingBands?: string[];
  bars?: Record<string, { month: string; bar: number | null }[]>;
  lean?: Record<string, { vpShare: number; top: { f: string; label: string; share: number; vp: boolean }[] } | null>;
  settings?: { trainMonths: number; minTrainMonths: number; barMonths: number; bars: number[]; maxLooks: number };
  looks?: number;
}
/** (iteration 19) scripts/ml_swing.py's block; only what is printed here */
interface I19P { n: number; netR: number; t: number; sumR?: number }
interface I19Money { inrMonth: number; retMonth: number; sharpe: number; maxDDPct: number; monthsGreen: number; months: number; capitalFor1L: number | null }
export interface ExportIter19 {
  table: { id: string; name: string; dev: I19P; exam: I19P; untouched: I19P; shadow: I19P; random: I19P; vsRandom: number; money: Record<string, I19Money>; indexSharpe: number; corr: number | null; corrMonths: number; stable: [number, number]; checks: { label: string; ok: boolean | null }[]; pass: boolean; tradesPerMonth: number; holdDays: number }[];
  verdict: { message: string; outcome: string; pick: string | null };
  modes: Record<string, string>; data: Record<string, unknown>; assumptions: string[]; periods: Record<string, string>;
  details?: Record<string, { byMonth?: Record<string, number>; latest?: (string | number)[][] }>;
  intraday?: {
    table: { id: string; name: string; dev: I19P; exam: I19P; shadow: I19P; untouched: I19P; draws: Record<string, { dev: number; exam: number }>; months?: { month: string; n: number; sumR: number }[] }[];
    versions: { id: string; name: string; checks: { label: string; ok: boolean }[]; pass: boolean }[];
    verdict: { message: string; outcome: string; pick: string | null }; control: string; missingBands: string[];
  };
  intradayMissing?: string;
}
export interface ExportMl {
  iteration: number; iter17?: ExportIter17; iter18?: ExportIter18; iter19?: ExportIter19; iter20?: Iter20; iter21?: Iter21; iter22?: Iter22; iter23?: Iter23; iter24?: Iter24; iter25?: Iter25; iter26?: Iter26; iter27?: Iter27; iter28?: Iter28; iter29?: Iter29; iter30?: Iter30; runId: string; code?: string | null; createdAt: number; changes?: string[];
  period?: { from: string; to: string }; examFrom?: string; rows?: number; stocks?: number; days?: number; narrowStocks?: number;
  setup?: { maxPerDay?: number; maxPerSide?: number; riskInr?: number; trainMonths?: number; valMonths?: number };
  best?: string; locked?: string; strategies: Strat[];
  untouched?: Untouched | Untouched[] | null; noiseAll?: Noise[]; shadowFrom?: string;
  wide?: {
    outcome: string; message: string; checkList?: { label: string; ok: boolean }[];
    pick?: { id: string; name: string } | null; control?: { id: string; name: string } | null;
    narrowDraws?: { shard: string; netR: number }[]; wideDraws?: { shard: string; netR: number }[]; wideMean?: number | null;
    goal?: { perMonth: number; positionForGoal: number | null; positionForHigh?: number | null; riskPerTrade?: number; tradesPerMonth: number; position?: number } | null;
    grid?: Cell[]; pools?: Record<string, number>; blocks?: Block[];
    liquidity?: { id: string; bp: number | null; floor: number; gate: boolean; n: number; netR: number; t: number; exam: boolean; pool: number | null; inrPerMonth: number; inrExamPerMonth: number; avgPosition: number | null; avgRisk: number | null; capital: number; drawMean: number | null; solid: boolean; neighboursOk: number; winner: boolean }[];
    standAside?: { twin: string; drop: boolean; message: string } | null;
  };
}

/**
 * How many rows of each long list go into the file. Infinity = everything the page has (the default: every iteration's
 * results have been read in full so far). Lower one only if a file gets too big to attach.
 */
export const EXPORT_LIMITS = { recentTrades: Infinity, importance: Infinity, liked: Infinity };

const f = (x: Num, d = 2) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
const r = (x: Num) => (x == null || !Number.isFinite(x) ? '–' : `${x >= 0 ? '+' : ''}${x.toFixed(2)}R`);
const pct = (x: Num) => (x == null || !Number.isFinite(x) ? '–' : `${Math.round(x * 100)}%`);
const inr = (x: Num) => (x == null || !Number.isFinite(x) ? '–' : `${x < 0 ? '-' : ''}₹${Math.abs(Math.round(x)).toLocaleString('en-IN')}`);
const cell = (s: unknown) => String(s ?? '–').replace(/\|/g, '/').replace(/\n/g, ' ');
const table = (head: string[], rows: unknown[][]) =>
  [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((x) => `| ${x.map(cell).join(' | ')} |`)].join('\n');
const examText = (e: P | undefined) => (!e ? '–' : e.pass === true ? 'Pass' : e.pass === false ? 'Fail' : e.n ? `${r(e.netR)} (${e.n})` : '–');
const green = (p: P | undefined) => (p?.monthsTraded ? `${p.monthsGreen}/${p.monthsTraded}` : '–');

/** iteration 17: every version against the control, the rule, the lessons, the data behind C and D */
function iter17Md(it: ExportIter17): string {
  const v = it.verdict, a = it.table.find((x) => x.id === 'A');
  const parts: string[] = [`## Verdict (rule fixed before the run)\n**${v.outcome}**: ${v.message}`];
  parts.push('## Every version (decide months, realistic fills, after costs at ₹300 risk)\n' + table(
    ['id', 'Version', 'Trades', 'R/trade', 't', 'vs A', 'Months green', 'Exam', 'Untouched', 'Draws', '₹10 lakh R/trade', 'Shadow'],
    it.table.map((x) => [x.id, x.name, x.dev.n, r(x.dev.netR), f(x.dev.t, 1), x.id === 'A' || !a ? '–' : r(x.dev.netR - a.dev.netR), green(x.dev), examText(x.exam),
      x.untouched?.n ? `${r(x.untouched.netR)} (t ${f(x.untouched.t, 1)}, ${x.untouched.n})${x.untouched.lessons ? ` lessons: ${x.untouched.lessons.join(', ') || 'none'}` : ''}` : '–',
      Object.entries(x.draws).map(([k, d]) => `${k} ${r(d.netR)}`).join(', '), r(x.atSize.dev.netR), x.shadow?.n ? `${r(x.shadow.netR)} (${x.shadow.n})` : '–']),
  ));
  parts.push('## The rule, version by version\n' + v.versions.map((x) => `- **${x.id}** (${r(x.gain)} vs A, ${x.pass ? 'PASS' : 'fail'}): ${x.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'));
  parts.push('## Break-even after costs (difference vs no move, same version)\n' + table(['id', 'Version', 'At', 'Decide', 'Exam', 'Untouched', 'Passes'],
    v.breakEven.map((x) => [x.id, x.version, `${x.at}%`, r(x.dev), r(x.exam), r(x.untouched), x.pass ? 'yes' : 'no'])));
  const pl: string[] = [];
  if (it.placeboC) pl.push(`- C from random lines: ${r(it.placeboC.dev.netR)} (t ${f(it.placeboC.dev.t, 1)}, ${it.placeboC.dev.n} trades); C beats it by ${r(v.placeboCGap)}`);
  if (it.placebo) pl.push(`- Shuffled-outcome placebo: ${r(it.placebo.dev.netR)} (t ${f(it.placebo.dev.t, 1)}, ${it.placebo.dev.n} trades) · ${v.placeboClean ? 'clean' : 'NOT clean'}`);
  if (it.oldFills) pl.push(`- Control at iteration 10's old fills: ${r(it.oldFills.dev.netR)} (t ${f(it.oldFills.dev.t, 1)}) · exam ${examText(it.oldFills.exam)}`);
  if (pl.length) parts.push('## Placebos and the old fills\n' + pl.join('\n'));
  for (const [k, L] of Object.entries(it.lessons ?? {})) {
    parts.push(`## Lessons from losses: ${k}\n` + table(['Lesson', 'Trades changed', 'Stocks', 'Top stock share', 'Quarters +', 'Best stock out', 'Net R added', 'Months acting', 'Passes'],
      Object.entries(L.final).map(([name, c]) => [name, c.cases, c.stocks, pct(c.maxShare), c.quarters ? `${c.quarters[0]}/${c.quarters[1]}` : '–', c.looMin ?? '–', c.total,
        `${L.active.filter((m) => m.active.includes(name)).length}/${L.active.length}`, c.pass ? 'yes' : 'no'])));
  }
  if (it.losses && Object.keys(it.losses).length) {
    const kinds = [...new Set(Object.values(it.losses).flatMap((x) => Object.keys(x)))].sort();
    parts.push('## How the trades ended (decide months)\nfast = stopped within 30 min · nearTarget = reached 70%+ of the target, then stopped · drift = losing at 15:15 · shock = a 3+ ATR candle against it\n\n' + table(['Version', ...kinds], Object.entries(it.losses).map(([k, x]) => [k, ...kinds.map((q) => x[q] ?? 0)])));
  }
  const d = it.data, lines: string[] = [];
  if (d?.sectors) lines.push(`- Sector: ${d.sectors.ok ? `${d.sectors.source ? `industries from ${d.sectors.source}; ` : ''}${d.sectors.indices?.join(', ')}; ${d.sectors.stockDaysWithSector} of ${d.sectors.stockDays} stock-days${d.sectors.missingIndustries?.length ? `; no index for ${d.sectors.missingIndustries.join(', ')}` : ''}` : `not available (${d.sectors.error})`}`);
  if (d?.results) lines.push(`- Results days: ${d.results.ok ? `${d.results.meetings} meetings, ${d.results.stocks} companies, ${d.results.flaggedStockDays} stock-days skipped` : `not available (${d.results.error}); D ran on the sector alone`}`);
  for (const [k, x] of Object.entries(it.structureFacts ?? {})) lines.push(`- New facts in ${k}'s top 15: ${x.inTop15.map((y) => `${y.label} ${pct(y.share)}`).join(' · ') || 'none'}`);
  if (lines.length) parts.push('## Data behind C and D\n' + lines.join('\n'));
  return parts.join('\n\n');
}

/** iteration 18: every entry / exit version against holding as now, the rule, what the exits did, what they leaned on */
function iter18Md(it: ExportIter18): string {
  const v = it.verdict;
  const parts: string[] = [`## Verdict (rule fixed before the run)\n**${v.outcome}**: ${v.message}${it.missingBands?.length ? `\n\nDid not finish: ${it.missingBands.join(', ')}` : ''}`];
  parts.push('## Every version (decide months, realistic fills, after costs at ₹300 risk)\nids: A / T / N = every stock / wider-range half / narrower-range half; 340 / 1000 = the ₹250–340 / ₹250–1000 band; S = held to stop / target / 15:15 as now · X = dynamic exits · X0 = dynamic exits without the volume-price facts · R = random exits at X\'s rate (placebo)\n\n' + table(
    ['id', 'Version', 'Trades', 'R/trade', 't', 'vs holding', 'paired t', 'R/month', 'Months green', 'Exam', 'Exam R', 'Untouched', 'Draws', 'Shadow'],
    it.table.map((x) => [x.id, x.name, x.dev.n, r(x.dev.netR), f(x.dev.t, 1), x.kind === 'S' ? '–' : r(x.gain), x.kind === 'S' ? '–' : f(x.pairedT, 1), f(x.perMonthR, 2), green(x.dev),
      examText(x.exam), f(x.examSumR, 1), x.untouched?.n ? `${r(x.untouched.netR)} (t ${f(x.untouched.t, 1)}, ${x.untouched.n})` : '–',
      Object.entries(x.draws).map(([k, d]) => `${k} ${r(d.netR)}`).join(', '), x.shadow?.n ? `${r(x.shadow.netR)} (${x.shadow.n})` : '–']),
  ));
  parts.push('## The rule, version by version\n' + v.versions.map((x) => `- **${x.id}** (${r(x.gain)} vs holding, ${x.pass ? 'PASS' : 'fail'}): ${x.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n')
    + '\n' + Object.entries(v.volumePrice ?? {}).map(([arm, x]) => `- Volume-price on ${arm}: X − X0 = ${r(x.gap)} · ${x.credit ? 'credited' : 'not credited'}`).join('\n'));
  for (const [k, e] of Object.entries(it.exits ?? {})) {
    parts.push(`## What the exits did: ${k} (decide months, ${e.acted} of ${e.trades} trades acted)\nsaved = R gained on trades where acting beat holding · cut = R lost where holding would have done better · would win / lose = how holding would have ended\n\n`
      + table(['Action', 'Trades', 'Net R', 'Saved', 'Saved (n)', 'Cut', 'Cut (n)', 'Would win', 'Would lose'],
        e.byAction.map((a) => [a.name, a.n, f(a.sumR, 1), f(a.saved, 1), a.savedN, f(a.cut, 1), a.cutN, a.wouldWin, a.wouldLose]))
      + '\n\n' + table(['When it acted', 'Trades', 'Net R'], e.byLook.map((b) => [b.look, b.n, f(b.sumR, 1)]))
      + (e.byHalf?.length ? '\n\nLearning, half-year by half-year (all trades of that half):\n\n' + table(['Half', 'Trades', 'Acted', 'Gain a trade vs holding', 'Right calls', 'Wrong calls'], e.byHalf.map((h) => [h.half, h.trades, h.acted, r(h.gain), h.right, h.wrong])) : ''));
  }
  for (const [k, l] of Object.entries(it.lean ?? {})) {
    if (!l) continue;
    parts.push(`## What the ${k} exit models leaned on (share of split gain; volume-price ${pct(l.vpShare)})\n` + table(['Fact', 'Share', 'Volume-price'], l.top.map((x) => [x.label, pct(x.share), x.vp ? 'yes' : ''])));
  }
  for (const [k, b] of Object.entries(it.bars ?? {})) parts.push(`## Bar to act, month by month: ${k}\n` + b.map((x) => `${x.month} ${x.bar == null ? 'never' : f(x.bar, 2)}`).join(' · '));
  if (it.settings) parts.push(`## Settings\nExit models learn from up to ${it.settings.trainMonths} months before (act from ${it.settings.minTrainMonths}), ${it.settings.maxLooks.toLocaleString('en-IN')} looks per model; the bar is set on the version's own trades of the ${it.settings.barMonths} months before, from ${it.settings.bars.join(' / ')}R${it.looks ? `; ${it.looks.toLocaleString('en-IN')} looks in the dataset` : ''}.`);
  return parts.join('\n\n');
}

/** iteration 19 (swing longs): its own report, nothing intraday in it */
function iter19Md(raw: ExportMl, it: ExportIter19, swingOnly = false): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  const inr = (x: number | null | undefined) => (x == null ? '–' : `₹${Math.round(x).toLocaleString('en-IN')}`);
  const parts = [
    swingOnly ? '' : `# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`,
    `${swingOnly ? '## Swing data\n' : `- Run: ${when} UTC · code ${raw.code ?? '–'}\n`}- Data: ${it.data?.from ? `${it.data.from} to ${it.data.to}` : raw.period ? `${raw.period.from} to ${raw.period.to}` : '–'} · daily candles · periods: untouched ${it.periods.untouched}, decide ${it.periods.decide}, exam ${it.periods.exam}, shadow ${it.periods.shadow}\n- Data notes: ${JSON.stringify(it.data)}`,
    swingOnly ? '' : '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n'),
    swingOnly ? '' : it.intraday
      ? `## Intraday: entry fixes for Algo Live (judged on exam + untouched months and the draws only)\n**${it.intraday.verdict.outcome}**: ${it.intraday.verdict.message}${it.intraday.missingBands.length ? `\n\nDid not finish: ${it.intraday.missingBands.join(', ')}` : ''}\n\n`
        + table(['id', 'Version', 'Exam R', 'Exam trades', 'Exam R/trade', 'Untouched', 'Shadow', 'Draws (exam R/trade)', 'Decide (seen)', 'Rule'],
          it.intraday.table.map((x) => {
            const v = it.intraday!.versions.find((y) => y.id === x.id);
            return [x.id, x.name, f(x.exam.sumR ?? 0, 1), x.exam.n, r(x.exam.netR), x.untouched.n ? `${r(x.untouched.netR)} (t ${f(x.untouched.t, 1)}, ${x.untouched.n})` : '–',
              x.shadow.n ? `${r(x.shadow.netR)} (${x.shadow.n})` : '–', Object.entries(x.draws).map(([k, d]) => `${k} ${r(d.exam)}`).join(', '), `${r(x.dev.netR)} (t ${f(x.dev.t, 1)}, ${x.dev.n})`,
              x.id === it.intraday!.control ? 'control' : v?.pass ? 'PASS' : 'fail'];
          }))
        + '\n\n' + it.intraday.versions.map((x) => `- **${x.id}**: ${x.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n')
        + '\n\n' + it.intraday.table.map((x) => `- ${x.id} by month: ${(x.months ?? []).filter((m) => m.n).map((m) => `${m.month} ${f(m.sumR, 1)}R`).join(' · ')}`).join('\n')
      : `## Intraday\nThe intraday part ${it.intradayMissing ?? 'is missing'}.`,
    `## Swing verdict (rule fixed before the run)\n**${it.verdict.outcome}**: ${it.verdict.message}`,
    `## Swing: every version (decide months, after costs, ${it.modes.cash ?? ''})\n` + table(
      ['id', 'Trades', 'R/trade', 't', 'vs random', '₹/month', '₹/month MTF', '₹/month at ₹25L', 'Worst drop', 'Sharpe (Nifty)', 'Exam', 'Before 2018', 'Shadow', 'Corr. Algo Live', 'Stable', 'Trades/mo', 'Hold days', 'Rule'],
      it.table.map((x) => [x.id, x.dev.n, r(x.dev.netR), f(x.dev.t, 1), r(x.vsRandom), inr(x.money.cash?.inrMonth), inr(x.money.mtf?.inrMonth), inr(x.money.scale?.inrMonth),
        pct(x.money.cash?.maxDDPct ?? 0), `${f(x.money.cash?.sharpe, 2)} (${f(x.indexSharpe, 2)})`, x.exam.n ? `${f(x.exam.sumR ?? 0, 1)}R (${x.exam.n})` : '–',
        x.untouched.n ? `${r(x.untouched.netR)} (${x.untouched.n})` : '–', x.shadow.n ? `${r(x.shadow.netR)} (${x.shadow.n})` : '–',
        x.corr == null ? `– (${x.corrMonths} months)` : f(x.corr, 2), `${x.stable[0]}/${x.stable[1]}`, x.tradesPerMonth, x.holdDays, x.pass ? 'PASS' : 'fail']),
    ),
    '## The rule, version by version\n' + it.table.map((x) => `- **${x.id}** (${x.pass ? 'PASS' : 'fail'}): ${x.checks.map((c) => `${c.ok == null ? '–' : c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'),
  ];
  for (const [id, d] of Object.entries(it.details ?? {})) {
    if (!d.byMonth || !it.table.find((x) => x.id === id && (x.pass || id === it.verdict.pick))) continue;
    parts.push(`## ${id}: ₹ by month (realised, ₹20,000 cash)\n` + Object.entries(d.byMonth).map(([m, v]) => `${m} ${inr(v)}`).join(' · '));
  }
  parts.push('## Assumptions\n' + it.assumptions.map((a) => `- ${a}`).join('\n'));
  return parts.filter(Boolean).join('\n\n') + '\n';
}

/** iteration 20: the selectivity test on iteration 10, then the swing test on corrected data */
function iter20Md(raw: ExportMl, it: Iter20): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  const parts = [
    `# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`,
    `- Run: ${when} UTC · code ${raw.code ?? '–'}${it.intraday?.period ? `\n- Intraday data: ${it.intraday.period.from} to ${it.intraday.period.to} · ${it.intraday.stocks ?? '–'} stocks (₹250–340) · draws: ${it.intraday.draws.join(', ')}` : ''}`,
    '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n'),
  ];
  const x = it.intraday;
  if (!x) parts.push(`## Intraday\n${it.intradayMissing ?? 'missing'}`);
  else {
    parts.push(`## Intraday verdict (rule fixed before the run)\n**${x.verdict.outcome}**: ${x.verdict.message}`);
    if (x.score) {
      parts.push(`## Score check: does a higher score mean a better trade?\n${x.score.message}\n\n` + table(['Fifth', 'Score ÷ bar', 'Decide R/trade', 'Unseen R/trade'],
        x.score.rows.map((q) => [q.fifth, q.from == null ? `< ${f(q.to)}` : q.to == null ? `${f(q.from)}+` : `${f(q.from)}–${f(q.to)}`, `${r(q.dev.netR)} (${q.dev.n})`, q.unseen.n ? `${r(q.unseen.netR)} (${q.unseen.n})` : '–']))
        + `\n\nStrongest minus weakest (unseen): ${r(x.score.spread)} · ${x.score.stepsUp} of 4 steps up · rank correlation ${f(x.score.rank)} on ${x.score.unseenTrades} unseen trades.`);
    }
    parts.push('## Intraday: every version (after costs, ₹300 risk unless said)\n' + table(
      ['id', 'Version', 'Trades/week', 'Max/day', 'Decide R/trade', 't', 'Exam R/trade', 'Untouched', 'Shadow', 'Draws (exam R/trade)', 'R/month', 'Worst month', 'Deepest drop', 'R per R of drop', '₹/month at ₹300', '₹/month same drop', 'Months bar stood aside', 'Rule'],
      x.table.map((y) => {
        const v = x.versions.find((z) => z.id === y.id);
        return [y.id, y.name, f(y.all.perWeek), y.all.maxPerDay ?? '–', `${r(y.dev.netR)} (${y.dev.n})`, f(y.dev.t, 1), y.exam.n ? `${r(y.exam.netR)} (${y.exam.n})` : '–',
          y.untouched.n ? `${r(y.untouched.netR)} (t ${f(y.untouched.t, 1)}, ${y.untouched.n})` : '–', y.shadow.n ? `${r(y.shadow.netR)} (${y.shadow.n})` : '–',
          Object.entries(y.draws).map(([k, d]) => `${k} ${r(d.exam)}`).join(', '), f(y.all.rMonth), `${f(y.all.worstMonth, 1)}R`, `${f(y.all.maxDD, 1)}R`, f(y.all.pain),
          inr(y.money.perMonth300), y.money.samePainPerMonth == null ? '–' : `${inr(y.money.samePainPerMonth)} (risk ${inr(y.money.samePainRisk)})`, y.standAside,
          y.id === x.control ? 'control' : v?.pass ? 'PASS' : 'fail'];
      })));
    parts.push('## The rule, version by version\n' + x.versions.map((v) => `- **${v.id}** (${v.pass ? 'PASS' : 'fail'}): ${v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'));
    parts.push('## Intraday R by month\n' + x.table.map((y) => `- ${y.id}: ${Object.entries(y.byMonth).map(([m, v]) => `${m} ${f(v, 1)}R`).join(' · ')}`).join('\n'));
  }
  if (it.swing) parts.push(iter19Md(raw, it.swing as unknown as ExportIter19, true).replace('## Swing verdict', '## Swing (iteration 19 on corrected data) verdict'));
  else parts.push(`## Swing\n${it.swingMissing ?? 'missing'}`);
  return parts.join('\n\n') + '\n';
}

/** iteration 21: iteration 10 with the entry moved up by the charges */
function iter21Md(raw: ExportMl, x: Iter21): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  const pc = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v * 100)}%`);
  return [
    `# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`,
    `- Run: ${when} UTC · code ${raw.code ?? '–'}${x.period ? `\n- Data: ${x.period.from} to ${x.period.to} · ${x.stocks ?? '–'} stocks (₹250–340) · draws: ${x.draws.join(', ')}` : ''}`,
    '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n'),
    `## Verdict (rule fixed before the run)\n**${x.verdict.outcome}**: ${x.verdict.message}`,
    `## Were the missed orders the winners?\n${x.selection.message}`,
    `## Check\n- ${x.check.simSame} of ${x.check.signals} signals simulated exactly as the walk-forward scored them; ${x.check.missing} without an entry record\n- Charges per trade at ₹300 risk: median ${f(x.check.cTicks.median, 0)} ticks (10th–90th percentile ${f(x.check.cTicks.p10, 0)}–${f(x.check.cTicks.p90, 0)})`,
    '## Every version (R of iteration 10\'s risk, after costs; an unfilled order = 0R)\n' + table(
      ['id', 'Version', 'Filled', 'R/filled trade', 'R/month all', 'Decide R/month', 'Exam R/month', 'Untouched R/month', 'Shadow R/month', 'Iter 10 on filled', 'Iter 10 on missed', 'Deepest drop', 'R per R of drop', 'Worst month', '₹/month at ₹300', 'Draws (exam R/month)', 'Rule'],
      x.table.map((y) => {
        const v = x.versions.find((z) => z.id === y.id);
        return [y.id, y.name, `${pc(y.all.fillRate)} (${y.all.fills}/${y.all.signals})`, r(y.all.rFill), f(y.all.rMonth), f(y.dev.rMonth), y.exam.signals ? f(y.exam.rMonth) : '–',
          y.untouched.signals ? `${f(y.untouched.rMonth)} (${y.untouched.signals})` : '–', y.shadow.signals ? f(y.shadow.rMonth) : '–',
          y.id === x.control ? '–' : r(y.all.filledCtrl), y.id === x.control || !y.all.missed ? '–' : r(y.all.missedCtrl),
          `${f(y.all.maxDD, 1)}R`, f(y.all.pain), `${f(y.all.worstMonth, 1)}R`, inr(y.money.perMonth300),
          Object.entries(y.draws).map(([k, d]) => `${k} ${f(d.examRMonth)}`).join(', '), y.id === x.control ? 'control' : v?.pass ? 'PASS' : 'fail'];
      })),
    '## The rule, version by version\n' + x.versions.map((v) => `- **${v.id}** (${v.pass ? 'PASS' : 'fail'}): ${v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'),
    '## R by month\n' + x.table.map((y) => `- ${y.id}: ${Object.entries(y.byMonth).map(([m, v]) => `${m} ${f(v, 1)}R`).join(' · ')}`).join('\n'),
  ].join('\n\n') + '\n';
}

/** iteration 22: what held up across iterations 1-21, combined */
function iter22Md(raw: ExportMl, it: Iter22): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  const x = it.intraday;
  const parts = [
    `# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`,
    `- Run: ${when} UTC · code ${raw.code ?? '–'}${x?.period ? `\n- Intraday data: ${x.period.from} to ${x.period.to} · ${x.stocks ?? '–'} stocks (₹250–1000) · draws: ${x.draws.join(', ')} · typical stop ${f(x.stopPct, 2)}% of price` : ''}`,
    '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n'),
  ];
  if (!x) parts.push(`## Intraday\n${it.intradayMissing ?? 'missing'}`);
  else {
    parts.push(`## Intraday verdict (rule fixed before the run)\n**${x.verdict.outcome}**: ${x.verdict.message}`);
    parts.push('## Intraday: every version (after costs at its own size)\n' + table(
      ['id', 'Version', 'Decide R/trade', 't', 'Decide R/month', 'R/month all', 'Exam R/month', 'Exam R/trade', 'Untouched', 'Shadow', 'Draws (decide R/trade)', 'Worst month', 'Deepest drop', 'R per R of drop', 'Risk a trade', '₹/month', 'Rule'],
      x.table.map((y) => {
        const v = x.versions.find((z) => z.id === y.id);
        return [y.id, y.name, `${r(y.dev.netR)} (${y.dev.n})`, f(y.dev.t, 1), f(y.dev.rMonth), f(y.all.rMonth), y.exam.n ? f(y.exam.rMonth) : '–', y.exam.n ? `${r(y.exam.netR)} (${y.exam.n})` : '–',
          y.untouched.n ? `${r(y.untouched.netR)} (t ${f(y.untouched.t, 1)}, ${y.untouched.n})` : '–', y.shadow.n ? `${r(y.shadow.netR)} (${y.shadow.n})` : '–',
          Object.entries(y.draws).map(([k, d]) => `${k} ${r(d.dev)}`).join(', '), `${f(y.all.worstMonth, 1)}R`, `${f(y.all.maxDD, 1)}R`, f(y.all.pain),
          inr(y.money.riskInr), inr(y.money.perMonth), y.base === x.control ? (y.veto ? '–' : 'control') : y.base === 'placebo' ? 'placebo' : v?.pass ? 'PASS' : 'fail'];
      })));
    parts.push('## The rule, version by version\n' + x.versions.map((v) => `- **${v.id}** (${v.pass ? 'PASS' : 'fail'}): ${v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'));
    parts.push('## Intraday R by month\n' + x.table.map((y) => `- ${y.id}: ${Object.entries(y.byMonth).map(([m, v]) => `${m} ${f(v, 1)}R`).join(' · ')}`).join('\n'));
  }
  if (it.swing) parts.push(iter19Md(raw, it.swing as unknown as ExportIter19, true).replace('## Swing verdict', '## Swing (results-day volume, risk-sized) verdict'));
  else parts.push(`## Swing\n${it.swingMissing ?? 'missing'}`);
  return parts.join('\n\n') + '\n';
}

/** iteration 23: the move-first search at ₹20,000 */
function iter23Md(raw: ExportMl, it: Iter23): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  const money = (b?: { perTrade: number; perMonth: number; t: number; n: number }) => (b ? `${inr(b.perTrade)}/trade (t ${f(b.t, 1)}, ${b.n}) · ${inr(b.perMonth)}/month` : '–');
  const blockRows = (name: string, periods: Record<string, I23Block | undefined>) => Object.entries(periods).filter(([, b]) => b).map(([k, b]) => [name, k,
    money(b!.pyramid), b!.onePiece ? inr(b!.onePiece.perMonth) : '–', b!.fullSize ? inr(b!.fullSize.perMonth) : '–', inr((b!.candleTrail ?? b!.tenDayLowTrail)?.perMonth),
    b!.randomPerTrade == null ? '–' : inr(b!.randomPerTrade), `${inr(b!.vsRandom.perTrade)} (t ${f(b!.vsRandom.t, 1)})`]);
  const head = ['Version', 'Period', 'Pyramid', 'One piece ₹/month', 'Full size ₹/month', 'Other trail ₹/month', 'Random ₹/trade', 'Above random'];
  const wt = (title: string, w?: I23Weight[]) => (w?.length ? `### ${title}\n` + table(['Fact', 'Move rate, bottom fifth', 'Top fifth', 'Lift'], w.map((x) => [x.fact, `${(x.low * 100).toFixed(2)}%`, `${(x.high * 100).toFixed(2)}%`, f(x.lift, 2)])) : '');
  const parts = [`# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`, `- Run: ${when} UTC · code ${raw.code ?? '–'}`, '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n')];
  const x = it.intraday;
  if (!x) parts.push(`## Intraday\n${it.intradayMissing ?? 'missing'}`);
  else {
    parts.push(`## Intraday verdict (rule fixed before the run)\n**${x.verdict.outcome}**: ${x.verdict.message}`);
    parts.push(`- Data: ${x.period?.from ?? '–'} to ${x.period?.to ?? '–'} · ${x.stocks ?? '–'} stocks · draws: ${x.draws.join(', ')} · moves: ${Object.entries(x.moveRate ?? {}).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}%`).join(', ')}`);
    parts.push('## Intraday: every version (₹ at ₹20,000, after charges)\n' + table(head, x.table.flatMap((r) => blockRows(r.id, { dev: r.dev, exam: r.exam, shadow: r.shadow }))));
    parts.push('## Intraday: untouched months, draws, the rule\n' + x.table.map((r) => `- **${r.id}** (${r.pass ? 'PASS' : 'fail'}${r.addingWorks == null ? '' : `; adding ${r.addingWorks ? 'works' : 'does not beat one piece / full size'}`}${r.trailBetter != null ? `; candle trail ${r.trailBetter ? 'beats' : 'does not beat'} the 1-unit trail` : ''}): untouched ${r.untouched ? money(r.untouched) : '–'} · draws ${Object.entries(r.draws).map(([k, v]) => `${k} ${inr(v)}`).join(', ')} · ${r.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'));
    parts.push('## Intraday: what came before a move\n' + Object.entries(x.weights ?? {}).map(([k, w]) => wt(k, w)).join('\n\n'));
    parts.push('## Intraday ₹ by month (pyramid)\n' + x.table.map((r) => `- ${r.id}: ${Object.entries(r.byMonth).map(([m, v]) => `${m} ${inr(v)}`).join(' · ')}`).join('\n'));
  }
  const d = it.daily;
  if (!d) parts.push(`## Multi-day\n${it.dailyMissing ?? 'missing'}`);
  else {
    parts.push(`## Multi-day verdict (rule fixed before the run)\n**${d.verdict.outcome}**: ${d.verdict.message}`);
    parts.push(`- Data: ${d.period?.from ?? '–'} to ${d.period?.to ?? '–'} · ${d.stocks ?? '–'} stocks · ${d.candidates.toLocaleString('en-IN')} liquid stock-days · periods: ${Object.entries(d.periods).map(([k, v]) => `${k} ${v}`).join(', ')} · moves: A ${(d.moveRate.A * 100).toFixed(1)}%, B ${(d.moveRate.B * 100).toFixed(1)}% · move size (units) ${Object.entries(d.moveSize).map(([q, v]) => `${q}: ${v}`).join(', ')}`);
    parts.push('## Multi-day: every version (₹ at ₹20,000, after charges)\n' + table(head, d.table.flatMap((r) => blockRows(r.id, r.periods as unknown as Record<string, I23Block>))));
    parts.push('## Multi-day: draws, the rule\n' + d.table.map((r) => `- **${r.id}** (${r.pass ? 'PASS' : 'fail'}${r.addingWorks == null ? '' : `; adding ${r.addingWorks ? 'works' : 'does not beat one piece / full size'}`}; held ${r.holdDays} days): draws ${Object.entries(r.draws).map(([k, v]) => `${k} ${inr(v)}`).join(', ')} · ${r.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'));
    parts.push(`## Multi-day: the end\n${d.end.message}\n\n` + (d.end.rules?.length ? table(['Bar', 'Trades acted on', 'Decide: learned end', 'Decide: trail', 'Exam: learned end', 'Exam: trail', 'Untouched: learned end', 'Untouched: trail'],
      d.end.rules.map((r) => [r.thr, r.actedOn, inr(r.dev.learnedEnd), inr(r.dev.trail), inr(r.exam.learnedEnd), inr(r.exam.trail), inr(r.untouched.learnedEnd), inr(r.untouched.trail)])) : '') + '\n\n' + wt('What the day a move peaked looked like', d.end.facts));
    parts.push('## Multi-day: what came before a move\n' + wt('A', d.weights.A) + '\n\n' + wt('B', d.weights.B));
    parts.push('## Multi-day: the latest trades (cash A)\n' + table(['Signal day', 'Stock', '₹', 'Days held', 'Run (units)'], (d.details['DA-cash'] ?? []).map((r) => r)));
  }
  return parts.join('\n\n') + '\n';
}

/** iteration 24: the daily list on W */
function iter24Md(raw: ExportMl, x: Iter24): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  return [
    `# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`,
    `- Run: ${when} UTC · code ${raw.code ?? '–'}${x.period ? `\n- Data: ${x.period.from} to ${x.period.to} · ${x.stocks ?? '–'} stocks (₹250–1000) · ${x.stocksPerDay ?? '–'} on the full list a day · draws: ${x.draws.join(', ')}` : ''}`,
    '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n'),
    `## Verdict (rule fixed before the run)\n**${x.verdict.outcome}**: ${x.verdict.message}`,
    '## Every version (R after costs, ₹300 risk)\n' + table(
      ['id', 'Version', 'Decide R/trade', 't', 'Decide R/month', 'R/month all', 'Exam R/month', 'Exam R/trade', 'Untouched', 'Shadow', 'Draws (decide R/trade)', 'Worst month', 'Deepest drop', '₹/month', 'Rule'],
      x.table.map((y) => {
        const v = x.versions.find((z) => z.id === y.id);
        return [y.id, y.name, `${r(y.dev.netR)} (${y.dev.n})`, f(y.dev.t, 1), f(y.dev.rMonth), f(y.all.rMonth), y.exam.n ? f(y.exam.rMonth) : '–', y.exam.n ? `${r(y.exam.netR)} (${y.exam.n})` : '–',
          y.untouched.n ? `${r(y.untouched.netR)} (t ${f(y.untouched.t, 1)}, ${y.untouched.n})` : '–', y.shadow.n ? `${r(y.shadow.netR)} (${y.shadow.n})` : '–',
          Object.entries(y.draws).map(([k, d]) => `${k} ${r(d)}`).join(', '), `${f(y.all.worstMonth, 1)}R`, `${f(y.all.maxDD, 1)}R`, inr(y.money.perMonth),
          y.id === x.control ? 'control' : y.id.startsWith('R') ? 'random list' : v?.pass ? 'PASS' : 'fail'];
      })),
    '## The rule, version by version\n' + x.versions.map((v) => `- **${v.id}** (${v.pass ? 'PASS' : 'fail'}): ${v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'),
    x.weights?.length ? '## Where the edge lives (daily facts; how often W\'s short paid that morning, bottom vs top fifth, decide months)\n' + table(['Fact', 'Bottom fifth', 'Top fifth', 'Lift'], x.weights.map((w) => [w.fact, `${(w.low * 100).toFixed(1)}%`, `${(w.high * 100).toFixed(1)}%`, f(w.lift, 2)])) : '',
    '## R by month\n' + x.table.map((y) => `- ${y.id}: ${Object.entries(y.byMonth).map(([m, v]) => `${m} ${f(v, 1)}R`).join(' · ')}`).join('\n'),
  ].filter(Boolean).join('\n\n') + '\n';
}

/** iteration 25: multi-day B managed seven ways; the last intraday pyramid try */
function iter25Md(raw: ExportMl, it: Iter25): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  const m = (b?: { perTrade: number; t: number; n: number; perMonth: number } | null) => (b && b.n ? `${inr(b.perTrade)}/trade (t ${f(b.t, 1)}, ${b.n}) · ${inr(b.perMonth)}/month` : '–');
  const parts = [`# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`, `- Run: ${when} UTC · code ${raw.code ?? '–'}`, '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n')];
  const d = it.daily;
  if (!d) parts.push(`## Multi-day\n${it.dailyMissing ?? 'missing'}`);
  else {
    parts.push(`## Multi-day verdict (rule fixed before the run)\n**${d.verdict.outcome}**: ${d.verdict.message}`);
    parts.push(`- Data: ${d.period?.from ?? '–'} to ${d.period?.to ?? '–'} · ${d.stocks ?? '–'} stocks · ${d.candidates.toLocaleString('en-IN')} liquid stock-days · periods: ${Object.entries(d.periods).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    parts.push('## Multi-day: every version and way to hold ₹20,000 (same entries)\n' + table(['id', 'Version', 'Way to hold ₹20,000', 'Decide', 'Exam', 'Untouched', 'Shadow', 'All', 'Above random (decide)', 'Draws (decide ₹/trade)', 'Held', 'Rule'],
      d.table.map((r) => [r.id, d.versions[r.version] ?? r.version, d.modes[r.mode] ?? r.mode, m(r.periods.dev.pyramid), m(r.periods.exam.pyramid), m(r.periods.untouched.pyramid), m(r.periods.shadow.pyramid), m(r.periods.all.pyramid),
        `${inr(r.periods.dev.vsRandom.perTrade)} (t ${f(r.periods.dev.vsRandom.t, 1)})`, Object.entries(r.draws).map(([k, v]) => `${k} ${inr(v)}`).join(', '), `${f(r.holdDays, 1)}d`,
        r.version === 'B2-1' || r.version === 'B2-F' ? 'comparison' : r.pass ? 'PASS' : 'fail'])));
    parts.push('## Multi-day: does adding help? (B against one piece and full size, ₹ a month)\n' + table(['Way to hold', 'Decide: pyramid', 'one piece', 'full size', 'Exam: pyramid', 'one piece', 'full size', 'Untouched: pyramid', 'one piece', 'full size', 'Works'],
      Object.entries(d.adding).map(([k, a]) => [d.modes[k] ?? k, inr(a.dev.pyramid), inr(a.dev.onePiece), inr(a.dev.fullSize), inr(a.exam.pyramid), inr(a.exam.onePiece), inr(a.exam.fullSize), inr(a.untouched.pyramid), inr(a.untouched.onePiece), inr(a.untouched.fullSize), a.works ? 'yes' : 'no'])));
    parts.push('## Multi-day: the rule, version by version\n' + d.table.filter((r) => r.version !== 'B2-1' && r.version !== 'B2-F').map((r) => `- **${r.id}** (${r.pass ? 'PASS' : 'fail'}): ${r.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'));
    for (const [k, rows] of Object.entries(d.details)) parts.push(`## Multi-day: the latest trades (${k})\n` + table(['Signal day', 'Stock', '₹', 'Days held'], rows));
  }
  const x = it.intraday;
  if (!x) parts.push(`## Intraday\n${it.intradayMissing ?? 'missing'}`);
  else {
    parts.push(`## Intraday verdict (rule fixed before the run)\n**${x.verdict.outcome}**: ${x.verdict.message}\n\n- Busy-stock bar (relative volume, top fifth of the first 12 months): ${f(x.gate, 2)} · draws: ${x.draws.join(', ')}`);
    parts.push('## Intraday: every version\n' + table(['id', 'Version', 'Decide', 'Exam', 'Shadow', 'Untouched', 'Above random (decide)', 'One piece ₹/month (decide)', 'Full size ₹/month (decide)', '1.5-unit trail ₹/month (decide)', 'Draws', 'Rule'],
      x.table.map((r) => [r.id, r.name, m(r.dev.pyramid), m(r.exam.pyramid), m(r.shadow.pyramid), m(r.untouched), `${inr(r.dev.vsRandom.perTrade)} (t ${f(r.dev.vsRandom.t, 1)})`,
        inr(r.dev.onePiece?.perMonth), inr(r.dev.fullSize?.perMonth), inr(r.dev.candleTrail?.perMonth), Object.entries(r.draws).map(([k, v]) => `${k} ${inr(v)}`).join(', '), r.pass ? 'PASS' : 'fail'])));
    parts.push('## Intraday: the rule\n' + x.table.map((r) => `- **${r.id}** (${r.pass ? 'PASS' : 'fail'}): ${r.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'));
  }
  return parts.join('\n\n') + '\n';
}

/** iteration 26: refining W on the daily list */
function iter26Md(raw: ExportMl, x: Iter26): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  const rule = (id: string) => {
    if (id === x.control) return 'control';
    if (id === x.reference) return 'reference';
    return x.versions.find((z) => z.id === id)?.pass ? 'PASS' : 'fail';
  };
  return [
    `# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`,
    `- Run: ${when} UTC · code ${raw.code ?? '–'}${x.period ? `\n- Data: ${x.period.from} to ${x.period.to} · ${x.stocks ?? '–'} stocks (₹250–1000) · ${x.stocksPerDay ?? '–'} on the full list a day · draws: ${x.draws.join(', ')}` : ''}`,
    '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n'),
    `## Verdict (rule fixed before the run)\n**${x.verdict.outcome}**: ${x.verdict.message}\n\n${x.check ? `- Check: the 15:15 ride redone matched the run on ${(x.check.matched * 100).toFixed(1)}% of ${x.check.trades} trades` : `- Sizing tested on: ${x.stages.base} · streak cuts on: ${x.stages.sizing} · streak version that passed: ${x.stages.streak ?? 'none'}`}`,
    '## Every version (R of ₹300 after costs; a 1.5x trade that hits its stop is -1.5R)\n' + table(
      ['id', 'Version', 'Decide R/month', 'Decide R/trade', 't', 'R/month all', 'Exam R/month', 'Untouched', 'Shadow', 'Draws (decide R/month)', 'Worst month', 'Deepest drop', 'Avg size', '₹/month', 'Rule'],
      x.table.map((y) => [y.id, y.name, `${f(y.dev.rMonth)} (${y.dev.n})`, r(y.dev.netR), f(y.dev.t, 1), f(y.all.rMonth), y.exam.n ? `${f(y.exam.rMonth)} (${y.exam.n})` : '–',
        y.untouched.n ? `${r(y.untouched.netR)} (t ${f(y.untouched.t, 1)}, ${y.untouched.n})` : '–', y.shadow.n ? `${r(y.shadow.netR)} (${y.shadow.n})` : '–',
        Object.entries(y.draws).map(([k, d]) => `${k} ${f(d)}`).join(', '), `${f(y.all.worstMonth, 1)}R`, `${f(y.all.maxDD, 1)}R`,
        y.size ? `${f(y.size.mean)}x (max ${f(y.size.max)}x, below 1x ${Math.round(y.size.half * 100)}%)` : '1x', inr(y.money.perMonth), rule(y.id)])),
    '## The rule, version by version\n' + x.versions.map((v) => `- **${v.id}** (${v.pass ? 'PASS' : 'fail'}): ${v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'),
    x.weights?.length ? '## Where the edge lives (daily facts; how often W\'s short paid that morning, bottom vs top fifth, decide months)\n' + table(['Fact', 'Bottom fifth', 'Top fifth', 'Lift'], x.weights.map((w) => [w.fact, `${(w.low * 100).toFixed(1)}%`, `${(w.high * 100).toFixed(1)}%`, f(w.lift, 2)])) : '',
    '## R by month\n' + x.table.map((y) => `- ${y.id}: ${Object.entries(y.byMonth).map(([m, v]) => `${m} ${f(v, 1)}R`).join(' · ')}`).join('\n'),
  ].filter(Boolean).join('\n\n') + '\n';
}

/** iteration 27: how far TP2 scales */
function iter27Md(raw: ExportMl, x: Iter27): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  const pc = (v: number | null) => (v == null ? '–' : `${(v * 100).toFixed(3)}%`);
  return [
    `# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`,
    `- Run: ${when} UTC · code ${raw.code ?? '–'}${x.period ? `\n- Data: ${x.period.from} to ${x.period.to} · ${x.stocks ?? '–'} stocks (₹250–1000) · draws: ${x.draws.join(', ')}` : ''}`,
    '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n'),
    `## Verdict (rule fixed before the run)\n**${x.verdict.outcome}**: ${x.verdict.message}`,
    '## Every size (R of that size\'s risk, after its charges and market impact, out by 15:09)\n' + table(
      ['id', 'Version', 'Decide R/month', 'Decide R/trade', 't', 'R/month all', 'Exam R/month', 'Untouched', 'Draws (decide R/month)', 'Worst month', 'Deepest drop', '₹/month', 'Capital max', 'Capital 95% of days', 'Order vs turnover (median / max)', 'Rule'],
      x.table.map((y) => [y.id, y.name, `${f(y.dev.rMonth)} (${y.dev.n})`, r(y.dev.netR), f(y.dev.t, 1), f(y.all.rMonth), y.exam.n ? `${f(y.exam.rMonth)} (${y.exam.n})` : '–',
        y.untouched.n ? `${r(y.untouched.netR)} (t ${f(y.untouched.t, 1)}, ${y.untouched.n})` : '–', Object.entries(y.draws).map(([k, d]) => `${k} ${f(d)}`).join(', '),
        `${f(y.all.worstMonth, 1)}R`, `${f(y.all.maxDD, 1)}R`, inr(y.money.perMonth), inr(y.capital.max), inr(y.capital.p95), `${pc(y.orderShare.median)} / ${pc(y.orderShare.max)}`,
        x.versions.find((v) => v.id === y.id)?.pass ? 'PASS' : y.version === 'C' ? 'C' : 'fail'])),
    '## The rule, size by size\n' + x.versions.map((v) => `- **${v.id}** (${v.pass ? 'PASS' : 'fail'}): ${v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'),
    '## R by month\n' + x.table.map((y) => `- ${y.id}: ${Object.entries(y.byMonth).map(([m, v]) => `${m} ${f(v, 1)}R`).join(' · ')}`).join('\n'),
  ].filter(Boolean).join('\n\n') + '\n';
}

/** iteration 28: TP2 with more trades a day */
function iter28Md(raw: ExportMl, x: Iter28): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  return [
    `# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`,
    `- Run: ${when} UTC · code ${raw.code ?? '–'}${x.period ? `\n- Data: ${x.period.from} to ${x.period.to} · ${x.stocks ?? '–'} stocks (₹250–1000) · draws: ${x.draws.join(', ')}` : ''}`,
    '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n'),
    `## Verdict (rule fixed before the run)\n**${x.verdict.outcome}**: ${x.verdict.message}`,
    '## Every version (R of a trade\'s risk, after costs)\n' + table(
      ['id', 'Version', 'Decide R/month', 'Decide R/trade', 't', 'R/month all', 'Exam R/month', 'Untouched', 'Shadow', 'Draws (decide R/month)', 'Worst month', 'Deepest drop', 'Trades a day (mean / max)', 'Capital at ₹300 (worst day)', 'Rule'],
      x.table.map((y) => [y.id, y.name, `${f(y.dev.rMonth)} (${y.dev.n})`, r(y.dev.netR), f(y.dev.t, 1), f(y.all.rMonth), y.exam.n ? `${f(y.exam.rMonth)} (${y.exam.n})` : '–',
        y.untouched.n ? `${r(y.untouched.netR)} (t ${f(y.untouched.t, 1)}, ${y.untouched.n})` : '–', y.shadow.n ? `${r(y.shadow.netR)} (${y.shadow.n})` : '–',
        Object.entries(y.draws).map(([k, d]) => `${k} ${f(d)}`).join(', '), `${f(y.all.worstMonth, 1)}R`, `${f(y.all.maxDD, 1)}R`, `${f(y.perDay.mean, 1)} / ${y.perDay.max}`, inr(y.capitalPer300),
        y.id === x.control ? 'control' : x.versions.find((v) => v.id === y.id)?.pass ? 'PASS' : 'fail'])),
    '## The rule, version by version\n' + x.versions.map((v) => `- **${v.id}** (${v.pass ? 'PASS' : 'fail'}): ${v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'),
    '## R by month\n' + x.table.map((y) => `- ${y.id}: ${Object.entries(y.byMonth).map(([m, v]) => `${m} ${f(v, 1)}R`).join(' · ')}`).join('\n'),
  ].filter(Boolean).join('\n\n') + '\n';
}

/** iteration 29: the order inside a close */
function iter29Md(raw: ExportMl, x: Iter29): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  return [
    `# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`,
    `- Run: ${when} UTC · code ${raw.code ?? '–'}${x.period ? `\n- Data: ${x.period.from} to ${x.period.to} · ${x.stocks ?? '–'} stocks (₹250–1000) · draws: ${x.draws.join(', ')}` : ''}`,
    '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n'),
    `## Verdict (rule fixed before the run)\n**${x.verdict.outcome}**: ${x.verdict.message}`,
    '## Every version (R of a trade\'s risk, after costs)\n' + table(
      ['id', 'Version', 'Decide R/month', 'Decide R/trade', 't', 'R/month all', 'Exam R/month', 'Untouched', 'Shadow', 'Draws (decide R/month)', 'Worst month', 'Deepest drop', 'Trades differing from by prediction', 'Rule'],
      x.table.map((y) => [y.id, y.name, `${f(y.dev.rMonth)} (${y.dev.n})`, r(y.dev.netR), f(y.dev.t, 1), f(y.all.rMonth), y.exam.n ? `${f(y.exam.rMonth)} (${y.exam.n})` : '–',
        y.untouched.n ? `${r(y.untouched.netR)} (t ${f(y.untouched.t, 1)}, ${y.untouched.n})` : '–', y.shadow.n ? `${r(y.shadow.netR)} (${y.shadow.n})` : '–',
        Object.entries(y.draws).map(([k, d]) => `${k} ${f(d)}`).join(', '), `${f(y.all.worstMonth, 1)}R`, `${f(y.all.maxDD, 1)}R`, `${(y.differs * 100).toFixed(1)}%`,
        x.controls.includes(y.id) ? 'control' : x.versions.find((v) => v.id === y.id)?.pass ? 'PASS' : 'fail'])),
    '## The rule, version by version\n' + x.versions.map((v) => `- **${v.id}** (${v.pass ? 'PASS' : 'fail'}): ${v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'),
    '## R by month\n' + x.table.map((y) => `- ${y.id}: ${Object.entries(y.byMonth).map(([m, v]) => `${m} ${f(v, 1)}R`).join(' · ')}`).join('\n'),
  ].filter(Boolean).join('\n\n') + '\n';
}

/** iteration 30: iteration 25's multi-day pass at ₹20,000, cash first; MTF a comparison */
function iter30Md(raw: ExportMl, it: Iter30): string {
  const when = new Date(raw.createdAt).toISOString().slice(0, 16).replace('T', ' ');
  const m = (b?: { perTrade: number; t: number; n: number; perMonth: number } | null) => (b && b.n ? `${inr(b.perTrade)}/trade (t ${f(b.t, 1)}, ${b.n}) · ${inr(b.perMonth)}/month` : '–');
  const parts = [`# Algo Lab iteration ${raw.iteration} — run ${raw.runId}`, `- Run: ${when} UTC · code ${raw.code ?? '–'}`, '## What changed\n' + (raw.changes ?? []).map((c) => `- ${c}`).join('\n')];
  const d = it.daily;
  if (!d) return parts.concat(`## Result\n${it.dailyMissing ?? 'missing'}`).join('\n\n') + '\n';
  parts.push(`## Verdict (rule fixed before the run; only cash can pass)\n**${d.verdict.outcome}**: ${d.verdict.message}`);
  parts.push(`- Data: ${d.period?.from ?? '–'} to ${d.period?.to ?? '–'} · ${d.stocks ?? '–'} stocks · ${d.candidates.toLocaleString('en-IN')} liquid stock-days · MTF-funded stocks today: ${d.mtfStocks ?? 'list not read'} · periods: ${Object.entries(d.periods).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  parts.push('## Every version and way to hold ₹20,000 (same entries)\n' + table(['id', 'Version', 'Way to hold ₹20,000', 'Decide', 'Exam', 'Untouched', 'Shadow', 'All', 'Worst drop', 'Worst month', 'Above random (decide)', 'Draws (decide ₹/trade)', 'Held', 'Rule'],
    d.table.map((r) => [r.id, d.versions[r.version] ?? r.version, d.modes[r.mode] ?? r.mode, m(r.periods.dev.pyramid), m(r.periods.exam.pyramid), m(r.periods.untouched.pyramid), m(r.periods.shadow.pyramid), m(r.periods.all.pyramid),
      `${inr(r.worstDrop)} (${f(r.worstDropPct, 0)}%)`, inr(r.periods.all.pyramid.worstMonth), `${inr(r.periods.dev.vsRandom.perTrade)} (t ${f(r.periods.dev.vsRandom.t, 1)})`,
      Object.entries(r.draws).map(([k, v]) => `${k} ${inr(v)}`).join(', '), `${f(r.holdDays, 1)}d`, !r.cash ? (r.checks.every((c) => c.ok) ? 'meets (MTF, comparison)' : 'fail (MTF, comparison)') : r.pass ? 'PASS' : 'fail'])));
  parts.push('## Are the adds needed? (with adds against full size at once, ₹ a month)\n' + table(['Version · way to hold', 'Decide: adds', 'full size', 'Exam: adds', 'full size', 'Untouched: adds', 'full size', 'Adds needed'],
    Object.entries(d.adding).map(([k, a]) => [k, inr(a.dev.pyramid), inr(a.dev.fullSize), inr(a.exam.pyramid), inr(a.exam.fullSize), inr(a.untouched.pyramid), inr(a.untouched.fullSize), a.addsNeeded ? 'yes' : 'no'])));
  parts.push('## The rule, version by version\n' + d.table.map((r) => `- **${r.id}** (${r.cash ? (r.pass ? 'PASS' : 'fail') : 'MTF, comparison'}): ${r.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join(' · ')}`).join('\n'));
  for (const [k, rows] of Object.entries(d.details)) parts.push(`## The latest trades (${k})\n` + table(['Signal day', 'Stock', '₹', 'Days held'], rows));
  return parts.join('\n\n') + '\n';
}

export function mlToMarkdown(raw: ExportMl): string {
  if (raw.iter30) return iter30Md(raw, raw.iter30);
  if (raw.iter29) return iter29Md(raw, raw.iter29);
  if (raw.iter28) return iter28Md(raw, raw.iter28);
  if (raw.iter27) return iter27Md(raw, raw.iter27);
  if (raw.iter26) return iter26Md(raw, raw.iter26);
  if (raw.iter25) return iter25Md(raw, raw.iter25);
  if (raw.iter24) return iter24Md(raw, raw.iter24);
  if (raw.iter23) return iter23Md(raw, raw.iter23);
  if (raw.iter22) return iter22Md(raw, raw.iter22);
  if (raw.iter21) return iter21Md(raw, raw.iter21);
  if (raw.iter20) return iter20Md(raw, raw.iter20);
  if (raw.iter19) return iter19Md(raw, raw.iter19);
  const ml = relabelSized(raw); // sized versions: money and labels at their own size (lib/ml/sized.ts)
  const out: string[] = [];
  const un = Array.isArray(ml.untouched) ? ml.untouched : ml.untouched ? [ml.untouched] : [];
  const noise = (id: string) => ml.noiseAll?.find((x) => x.strategy === id);
  const when = new Date(ml.createdAt).toISOString().slice(0, 16).replace('T', ' ');

  out.push(`# Algo Lab iteration ${ml.iteration} — run ${ml.runId}`);
  out.push([
    `- Run: ${when} UTC · code ${ml.code ?? '–'}${ml.locked && !ml.wide ? ` · locked version: ${ml.locked}` : ''}${ml.wide ? ` · page's pick: ${ml.wide.pick ? ml.wide.pick.id : `none (Algo Live unchanged: ${ml.best ?? 'nF'})`}` : ml.best ? ` · page's pick: ${ml.best}` : ''}`,
    `- Data: ${ml.period ? `${ml.period.from} to ${ml.period.to}` : '–'} · ${ml.stocks ?? '–'} stocks${ml.narrowStocks ? ` (${ml.narrowStocks} in ₹250–340)` : ''} · ${ml.rows?.toLocaleString('en-IN') ?? '–'} moments · exam months from ${ml.examFrom ?? '–'}${ml.shadowFrom ? ` · shadow from ${ml.shadowFrom}` : ''}`,
    `- Setup: at most ${ml.setup?.maxPerDay ?? '–'} a day, ${ml.setup?.maxPerSide ?? '–'} a side (each version may cap lower) · ₹${ml.setup?.riskInr ?? 300} risk unless the version says a position size`,
    '- All numbers are decide months (before the exam months) after costs unless marked. R = one unit of risk.',
  ].join('\n'));
  if (ml.changes?.length) out.push('## What changed\n' + ml.changes.map((c) => `- ${c}`).join('\n'));
  if (ml.iter17) out.push(iter17Md(ml.iter17));
  if (ml.iter18) out.push(iter18Md(ml.iter18));

  const w = ml.wide;
  if (w) {
    const lines = [`## Verdict (rule fixed before the run)`, `**${w.outcome}**: ${w.message}`];
    if (w.checkList?.length) lines.push(w.checkList.map((c) => `- ${c.ok ? '✓' : '✗'} ${c.label}`).join('\n'));
    lines.push(`- Pick: ${w.pick ? `${w.pick.id} (${w.pick.name})` : 'none'} · control: ${w.control ? `${w.control.id} (${w.control.name})` : '–'}`);
    if (w.narrowDraws?.length) lines.push(`- Control draws: ${w.narrowDraws.map((d) => r(d.netR)).join(', ')}`);
    if (w.wideDraws?.length) lines.push(`- Pick draws: ${w.wideDraws.map((d) => r(d.netR)).join(', ')} (average ${r(w.wideMean)})`);
    if (w.goal) lines.push(`- Goal: ${inr(w.goal.perMonth)} a month at ₹${(w.goal.position ?? 1e6) / 1e5} lakh positions (~${inr(w.goal.riskPerTrade)} risk a trade, ${w.goal.tradesPerMonth} trades a month) · ₹1 lakh a month needs ~${w.goal.positionForGoal ? `₹${(w.goal.positionForGoal / 1e5).toFixed(1)} lakh` : '–'} positions, ₹1.5 lakh ~${w.goal.positionForHigh ? `₹${(w.goal.positionForHigh / 1e5).toFixed(1)} lakh` : '–'}`);
    if (w.pools) lines.push(`- Stocks clearing each turnover floor on a typical day: ${Object.entries(w.pools).map(([k, v]) => `₹${k} cr+: ${v}`).join(' · ')}`);
    out.push(lines.join('\n'));
  }

  if (w?.standAside) out.push(`## Standing aside\n- ${w.standAside.message} (twin: ${w.standAside.twin})`);

  if (w?.liquidity?.length) {
    const lakh = (x: number | null) => (x == null ? '–' : `₹${(x / 1e5).toFixed(1)} lakh`);
    out.push('## Liquidity sizing (3 a day; ₹ from each version\'s own positions)\nW = winner by the rule, S = solid on its own, * = the pick.\n\n' + table(
      ['Version', 'Position', 'Floor', 'Gate', 'R a trade', 't', 'Trades', 'Exam', 'Draw avg', '₹ a month', 'Exam ₹ a month', 'Avg position', 'Avg risk', 'Capital (busiest day)', 'Neighbours ok'],
      w.liquidity.map((c) => [c.id, c.bp == null ? '₹10 lakh fixed' : `${(c.bp / 100).toFixed(2)}% of turnover`, `₹${c.floor} cr+`, c.gate ? 'yes' : 'no', r(c.netR), f(c.t, 1), c.n,
        c.exam ? 'Pass' : 'Fail', r(c.drawMean), `${inr(c.inrPerMonth)}${c.winner ? ' W' : c.solid ? ' S' : ''}${w.pick?.id === c.id ? ' *' : ''}`, inr(c.inrExamPerMonth), lakh(c.avgPosition), inr(c.avgRisk), inr(c.capital), c.bp == null ? '–' : `${c.neighboursOk}/3`]),
    ));
  }

  if (w?.blocks?.length) {
    out.push('## Blocks (6 cells at one size: ₹50 / 100 / 170 cr+ x 3 / 4 a day)\n' + table(
      ['Size', 'Market gate', 'Cells good on decide months', 'Cells profitable on the exam', 'Holds', 'Best solid cell', '₹ a month (best cell)'],
      w.blocks.map((b) => [`₹${b.size} lakh`, b.gate ? 'yes' : 'no', `${b.strong}/${b.cells}`, `${b.examOk}/${b.cells}`, b.holds ? 'yes' : 'no', b.best ?? '–', inr(b.inrPerMonth)]),
    ));
  }

  if (w?.grid?.length) {
    const sizes = [...new Set(w.grid.map((c) => c.size))].sort((a, b) => b - a);
    for (const size of sizes) {
      const mine = w.grid.filter((c) => c.size === size);
      const caps = [...new Set(mine.map((c) => c.cap))].sort();
      const rows = [...new Set(mine.map((c) => `${c.gate ? 1 : 0}|${c.floor}`))].map((k) => { const [g, fl] = k.split('|'); return { gate: g === '1', floor: fl === 'aware' ? 'aware' as const : Number(fl) }; })
        .sort((a, b) => Number(a.gate) - Number(b.gate) || (a.floor === 'aware' ? 1 : b.floor === 'aware' ? -1 : a.floor - b.floor));
      out.push(`## Grid at ₹${size} lakh positions\nEach cell: R a trade · t · trades · R a month${mine.some((c) => c.inrPerMonth != null) ? ' · ₹ a month' : ''} · exam. S = solid on its own, C = candidate (solid, and its neighbours or its block hold), * = the pick.\n\n` + table(
        ['Turnover floor', 'Stocks a day', ...caps.map((c) => `${c} a day`)],
        rows.map(({ floor: fl, gate }) => [`${fl === 'aware' ? 'size-aware (all)' : `₹${fl} cr+`}${gate ? ' · market gate' : ''}`, w.pools?.[String(fl === 'aware' ? 17 : fl)] ?? '–', ...caps.map((cap) => {
          const c = mine.find((x) => x.floor === fl && x.cap === cap && !!x.gate === gate);
          return c ? `${r(c.netR)} · t ${f(c.t, 1)} · ${c.n} · ${f(c.rPerMonth, 1)}R/mo${c.inrPerMonth != null ? ` · ${inr(c.inrPerMonth)}` : ''} · exam ${c.exam ? 'Pass' : 'Fail'}${c.candidate ? ' C' : c.solid ? ' S' : ''}${w.pick?.id === c.id ? ' *' : ''}` : '–';
        })]),
      ));
    }
  }

  out.push('## All versions\n' + table(
    ['id', 'Version', 'Trades', 'Trades/mo', 'R/trade', 'Before costs', 't', 'Months green', 'Exam', 'Untouched', 'Draws (min to max, avg)', 'Shadow', '₹/mo at its size', 'Worst day', 'Deepest losses', 'Signal'],
    ml.strategies.map((s) => {
      const u = un.find((x) => x.id === s.id), nz = noise(s.id);
      return [s.id, s.name, s.dev?.n, f(s.money?.tradesPerMonth, 1), r(s.dev?.netR), r(s.dev?.gross), f(s.dev?.t, 1), green(s.dev), examText(s.exam),
        u?.overall?.n ? `${r(u.overall.netR)} t ${f(u.overall.t, 1)} (${u.overall.n})` : '–',
        nz ? `${r(nz.devMin)} to ${r(nz.devMax)} (${r(nz.devMean)})` : '–',
        s.shadow?.n ? `${r(s.shadow.netR)} (${s.shadow.n})` : '–',
        s.inr ? `${inr(s.inr.perMonth)} (own positions)` : s.money ? `${inr(s.money.perMonth)} (${s.money.sizeLabel ?? '₹300 risk'})` : '–', s.daily ? `${f(s.daily.worstDayR)}R` : '–', s.money?.maxDrawdownR != null ? `-${f(s.money.maxDrawdownR, 1)}R` : '–',
        s.ic?.mean != null ? `${f(s.ic.mean, 3)} (${s.ic.positive}/${s.ic.months})` : '–'];
    }),
  ));

  out.push('## Each version');
  for (const s of ml.strategies) {
    const sec = [`### ${s.id} — ${s.name}`];
    if (s.desc) sec.push(s.desc);
    sec.push([
      `- Decide months: ${s.dev?.n ?? 0} trades · ${r(s.dev?.netR)} a trade (${r(s.dev?.gross)} before costs) · t ${f(s.dev?.t, 1)} · hit ${pct(s.dev?.hit)} · total ${f(s.dev?.sumR, 1)}R · months green ${green(s.dev)} · exam ${examText(s.exam)}`,
      s.baseline ? `- Taking every moment blindly: ${r(s.baseline.long)} long / ${r(s.baseline.short)} short after costs (${r(s.baseline.longGross)} / ${r(s.baseline.shortGross)} before)` : '',
      s.money?.basis === 'own'
        ? `- Money from ${s.money.sizeLabel} (~${inr(s.money.riskInr)} risk a trade, each trade's stop = half that stock's usual daily range; same basis as the liquidity table): ${inr(s.money.perTrade)} a trade · ${f(s.money.tradesPerMonth, 1)} trades a month · ${inr(s.money.perMonth)} a month · capital the busiest day needed ${inr(s.money.capital)} (${f(s.money.pct, 1)}%) · worst month ${inr(s.money.worstMonth)} · best ${inr(s.money.bestMonth)} (at the average risk) · deepest run of losses ${f(s.money.maxDrawdownR, 1)}R`
        : s.money ? `- Money at ${s.money.sizeLabel ? `${s.money.sizeLabel} (~${inr(s.money.riskInr)} risk a trade)` : '₹300 risk'}: stop ~${f(s.money.stopPct)}% · ${inr(s.money.perTrade)} a trade · ${f(s.money.tradesPerMonth, 1)} trades a month · ${inr(s.money.perMonth)} a month on ${inr(s.money.capital)} (${f(s.money.pct, 1)}%) · worst month ${inr(s.money.worstMonth)} · best ${inr(s.money.bestMonth)} · deepest run of losses ${f(s.money.maxDrawdownR, 1)}R` : '',
      s.daily ? `- Days: ${s.daily.daysWithTrades}/${s.daily.tradingDays} with a trade · ${f(s.daily.perTradedDay)} avg, ${s.daily.maxPerDay} max a day · fired at 09:35 ${pct(s.daily.at0935)} · green days ${pct(s.daily.greenDays)} · worst day ${f(s.daily.worstDayR)}R · best ${f(s.daily.bestDayR)}R · worst week ${f(s.daily.worstWeekR)}R · green weeks ${pct(s.daily.greenWeeks)}` : '',
      s.shadow?.n ? `- Shadow months: ${s.shadow.n} trades · ${r(s.shadow.netR)} · green ${green(s.shadow)}` : '',
      s.regime ? `- By the market's 20-day move (decide months, thirds${s.regime.cuts ? ` split at ${s.regime.cuts.map((x) => `${x}%`).join(' / ')}` : ''}): low ${r(s.regime.low?.netR)} (${s.regime.low?.n ?? 0}) · mid ${r(s.regime.mid?.netR)} (${s.regime.mid?.n ?? 0}) · high ${r(s.regime.high?.netR)} (${s.regime.high?.n ?? 0}) · exam days in the gate's top third ${pct(s.regime.examHotShare)}` : '',
      s.inr ? `- Rupees from its own positions: ${inr(s.inr.perMonth)} a month on the decide months, ${inr(s.inr.examPerMonth)} on the exam · average position ${s.inr.avgPosition == null ? '–' : inr(s.inr.avgPosition)}, risk ${s.inr.avgRisk == null ? '–' : inr(s.inr.avgRisk)} a trade · capital for the busiest day ${inr(s.inr.capital)} (5x intraday margin)` : '',
      s.nsCheck ? `- The months ${s.nsCheck.base} stood aside, traded: decide ${s.nsCheck.decide.months} months, ${s.nsCheck.decide.n} trades, ${s.nsCheck.decide.sumR >= 0 ? '+' : ''}${s.nsCheck.decide.sumR}R (${inr(s.nsCheck.decide.rupees)}) · exam ${s.nsCheck.exam.months} months, ${s.nsCheck.exam.n} trades, ${s.nsCheck.exam.sumR >= 0 ? '+' : ''}${s.nsCheck.exam.sumR}R` : '',
      s.badDays ? `- Decide days that lost 2R or more: ${s.badDays.le2} · 3R or more: ${s.badDays.le3} (of ${s.badDays.days} days with a trade)` : '',
    ].filter(Boolean).join('\n'));
    if (s.months?.length) sec.push('Month by month (traded blind)\n\n' + table(['Month', 'Trades', 'Hit', 'Before costs', 'R/trade', 'Total R', 'Signal', 'Note'],
      s.months.map((m) => [`${m.month}${m.exam ? ' (exam)' : ''}`, m.n, m.n ? pct(m.hit) : '–', m.n ? r(m.gross) : '–', m.n ? r(m.netR) : '–', m.n ? f(m.sumR, 1) : '–', f(m.ic, 3), m.note ?? ''])));
    if (s.costs?.length) sec.push('Same trades at other execution / sizes (old fills unless the name says otherwise)\n\n' + table(['Execution', 'Trades', 'R/trade', 't', 'Months green', 'Exam'],
      s.costs.map((c) => [c.name, c.dev?.n, r(c.dev?.netR), f(c.dev?.t, 1), c.devMonths ? `${c.devMonths[0]}/${c.devMonths[1]}` : '–', c.exam?.n ? r(c.exam.netR) : '–'])));
    const parts = [...(s.bySide ? (['long', 'short'] as const).map((k) => [k, s.bySide?.[k]] as const) : []), ...(s.byHour ?? []).map((h) => [`from ${h.hour}`, h] as const)];
    if (parts.length) sec.push('By side and time\n\n' + table(['', 'Trades', 'Before costs', 'After costs', 't'], parts.map(([k, v]) => [k, v?.n ?? 0, r(v?.gross), r(v?.netR), f(v?.t, 1)])));
    if (s.bands?.length) sec.push('By liquidity band\n\n' + table(['Band', 'Trades', 'R/trade', 't'], s.bands.map((b) => [b.band, b.n, r(b.netR), f(b.t, 1)])));
    if (s.importance?.length) sec.push('What the model leans on: ' + s.importance.slice(0, EXPORT_LIMITS.importance).map((x) => `${x.label} ${pct(x.share)}`).join(' · '));
    if (s.liked?.length) sec.push('Its trades vs all moments (z, its median, all median): ' + s.liked.slice(0, EXPORT_LIMITS.liked).map((x) => `${x.side} ${x.label} ${f(x.z)} (${x.taken} vs ${x.all})`).join(' · '));
    if (s.recent?.length) sec.push('Latest trades\n\n' + table(['Day', 'Time', 'Stock', 'Side', 'Predicted', 'Result'], s.recent.slice(0, EXPORT_LIMITS.recentTrades).map((t) => [t.day, t.time, t.sym, t.side, r(t.pred), r(t.net)])));
    out.push(sec.join('\n\n'));
  }
  return out.join('\n\n') + '\n';
}

export const exportFileName = (ml: Pick<ExportMl, 'iteration' | 'runId'>) => `algo-lab-iteration-${ml.iteration}-${ml.runId}.md`;
