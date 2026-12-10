/**
 * Algo Live: proves the live engine scores the exported model exactly as scikit-learn did (lib/algoLive/model.ts
 * against the parity rows scripts/ml_live.py wrote). Fails the workflow if they differ.
 *   npx tsx scripts/ml-live-check.ts ml-data/live-model.json
 */
import { readFileSync } from 'node:fs';
import { predictVector, type LiveModel } from '../lib/algoLive/model';
import { hotOfHistory } from '../lib/algoLive/wide';
import { dailyFacts, listScore, type DailyContext } from '../lib/algoLive/dailyList';
import { dailyBefore } from '../lib/algoLive/features';
import type { Candles } from '../lib/dhan';

const m = JSON.parse(readFileSync(process.argv[2] ?? 'ml-data/live-model.json', 'utf8')) as LiveModel;
const p = m.parity!;
let worst = 0;
p.rows.forEach((row, i) => {
  const x = Float32Array.from(row.map((v) => (v === null ? NaN : v)));
  worst = Math.max(worst, Math.abs(predictVector(m, x) - p.pred[i]));
});
const msg = `live engine vs sklearn on ${p.rows.length} rows: worst difference ${worst} (python's own walk: ${p.worst}; ${m.models.length} models, ${m.features.length} facts)`;
console.log(msg);
// GitHub shows these as annotations on the run (the log itself may not be readable)
if (!(worst < 1e-5)) { console.log(`::error title=Live engine parity::${msg}`); process.exit(1); }
console.log(`::notice title=Live engine parity::${msg}`);
// the wide model's market gate: the hot days worked out here must be the ones Python learned with
if (m.gate) {
  const { checked, hot } = hotOfHistory(m.gate);
  const want = m.gate.hot.filter((d) => checked.includes(d));
  const same = want.length === hot.length && want.every((d, i) => d === hot[i]);
  const g = `market gate: ${hot.length} hot of ${checked.length} days checked (Python: ${want.length})`;
  console.log(g);
  if (!same || !checked.length) { console.log(`::error title=Market gate parity::${g}; differ on ${[...new Set([...want, ...hot])].filter((d) => !want.includes(d) || !hot.includes(d)).slice(0, 10).join(' ')}`); process.exit(1); }
  console.log(`::notice title=Market gate parity::${g}`);
}
// the TP2 model's day list: the list trees score as sklearn did, and the daily facts worked out by the live engine
// (lib/algoLive/dailyList.ts) from daily.bin equal Python's (scripts/ml_iter24.py daily_facts)
if (m.list) {
  const L = m.list;
  let lw = 0;
  L.parity.rows.forEach((row, i) => {
    const x = Float32Array.from(row.map((v) => (v === null ? NaN : v)));
    lw = Math.max(lw, Math.abs(predictVector({ models: L.models } as LiveModel, x) - L.parity.pred[i]));
  });
  const lmsg = `day list trees vs sklearn on ${L.parity.rows.length} rows: worst difference ${lw}`;
  console.log(lmsg);
  if (!(lw < 1e-5)) { console.log(`::error title=Day list parity::${lmsg}`); process.exit(1); }
  const dir = (process.argv[2] ?? 'ml-data/live-model.json').replace(/[^/]*$/, '');
  const head = JSON.parse(readFileSync(`${dir}daily.json`, 'utf8')) as { cols: string[]; symbols: string[]; dates: string[]; nifty: (number | null)[]; results?: Record<string, string[]> };
  const raw = new Float32Array(readFileSync(`${dir}daily.bin`).buffer.slice(0));
  const w = head.cols.length, ci = Object.fromEntries(head.cols.map((c, i) => [c, i]));
  const want = new Set(L.parity.syms);
  const per = new Map<string, Candles>();
  for (let r = 0; r < raw.length / w; r++) {
    const sym = head.symbols[raw[r * w + ci.sym]];
    if (!want.has(sym)) continue;
    const c = per.get(sym) ?? { t: [], o: [], h: [], l: [], c: [], v: [] };
    c.t.push(Date.parse(`${head.dates[raw[r * w + ci.day]]}T09:15:00+05:30`) / 1000);
    c.o.push(raw[r * w + ci.o]); c.h.push(raw[r * w + ci.h]); c.l.push(raw[r * w + ci.l]); c.c.push(raw[r * w + ci.c]); c.v.push(raw[r * w + ci.v]);
    per.set(sym, c);
  }
  for (const c of per.values()) { const ix = c.t.map((_, i) => i).sort((a, b) => c.t[a] - c.t[b]); for (const k of ['t', 'o', 'h', 'l', 'c', 'v'] as const) c[k] = ix.map((i) => c[k][i]); }
  const ctx: DailyContext = { dates: head.dates, nifty: head.nifty, results: head.results ?? {} };
  const IST = 19800_000;
  let bad = 0, scoreWorst = 0;
  const off: Record<string, number> = {};
  L.parity.rows.forEach((row, i) => {
    const sym = L.parity.syms[i], day = L.parity.days[i], c = per.get(sym);
    if (!c) { bad++; return; }
    const k = c.t.findIndex((t) => new Date(t * 1000 + IST).toISOString().slice(0, 10) === day);
    const f = dailyFacts(dailyBefore(c, day), k >= 0 ? c.o[k] : NaN, day, ctx, sym);
    let same = true;
    L.features.forEach((name, j) => {
      const a = row[j], b = Math.fround(f[name]);
      const ok = a === null ? !Number.isFinite(b) || Number.isNaN(f[name]) : Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(a));
      if (!ok) { same = false; off[name] = (off[name] ?? 0) + 1; }
    });
    if (!same) bad++;
    else scoreWorst = Math.max(scoreWorst, Math.abs(listScore(m, f) - L.parity.pred[i]));
  });
  const fmsg = `day list facts: ${L.parity.rows.length - bad} of ${L.parity.rows.length} rows equal Python's (score worst ${scoreWorst})${bad ? `; differing facts: ${Object.entries(off).map(([k, n]) => `${k} ${n}`).join(', ')}` : ''}`;
  console.log(fmsg);
  // a split or bonus after the row's day rescales Python's older prices (it adjusts with the whole history): logPrice may
  // differ on a few rows; anything more is a mistake in the live engine's facts
  const onlyPrice = Object.keys(off).every((k) => k === 'logPrice');
  if (bad > Math.max(2, 0.02 * L.parity.rows.length) || (!onlyPrice && bad) || !(scoreWorst < 1e-4)) { console.log(`::error title=Day list facts parity::${fmsg}`); process.exit(1); }
  console.log(`::notice title=Day list parity::${lmsg}; ${fmsg}`);
}
