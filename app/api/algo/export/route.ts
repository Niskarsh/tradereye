import { errorResponse, ownerGuard } from '@/lib/live/guard';
import { getChunk, putChunk } from '@/lib/book/s3';
import { INDEX_KEY, ML_LEDGER_KEY, getJson, mlIterKey, mlKey, type RunIndexItem } from '@/lib/setups/store';
import type { LedgerEntry } from '@/lib/ml/ledger';
import { mlToMarkdown, type ExportMl } from '@/lib/ml/exportMd';
import { iterLabel } from '@/lib/ml/iterNames';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const store = { get: getChunk, put: putChunk };
type AnyMl = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** the Markdown needs no trades (they stay in S3 with each iteration) */
function slim(ml: AnyMl): AnyMl {
  return { ...ml, strategies: (ml.strategies ?? []).map(({ trades: _t, tradeCols: _c, ...s }: AnyMl) => s) }; // eslint-disable-line @typescript-eslint/no-unused-vars
}

/** runs `f` over `xs`, at most `n` at a time (S3 reads) */
async function pool<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => {
    while (i < xs.length) { const k = i++; out[k] = await f(xs[k]); }
  }));
  return out;
}

/**
 * GET -> every Algo Lab iteration saved (the ledger, iteration 5 on, plus recent runs not in it), every run and every version,
 * as one Markdown file, oldest first: the same text each iteration's own Download button gives, joined. For a review of
 * everything Algo Lab has learnt. Nothing is trimmed.
 */
export async function GET(req: Request) {
  const g = ownerGuard(req);
  if (!g.ok) return g.res;
  try {
    const ledger = (await getJson<LedgerEntry[]>(store, ML_LEDGER_KEY)) ?? [];
    const kept = new Set(ledger.map((e) => e.runId));
    const runs = ((await getJson<RunIndexItem[]>(store, INDEX_KEY)) ?? []).map((r) => r.runId).filter((id) => !kept.has(id));
    const wanted = [
      ...ledger.map((e) => ({ runId: e.runId, iteration: e.iteration as number | undefined, keys: [mlIterKey(e.iteration, e.runId), mlKey(e.runId)] })),
      ...runs.map((id) => ({ runId: id, iteration: undefined, keys: [mlKey(id)] })),
    ];
    const got = await pool(wanted, 4, async (w) => {
      let ml: AnyMl | undefined;
      for (const k of w.keys) { ml = await getJson<AnyMl>(store, k).catch(() => undefined); if (ml) break; }
      if (!ml) return w.iteration === undefined ? null : { iteration: w.iteration, createdAt: 0, runId: w.runId, md: `# Algo Lab iteration ${w.iteration} — run ${w.runId}\n\n(results not found in S3)\n` };
      const iteration = ml.iteration ?? w.iteration ?? (ml.v === 1 ? 1 : 2);
      let md: string;
      try { md = mlToMarkdown({ ...slim(ml), iteration } as unknown as ExportMl); }
      catch (e) { md = `# Algo Lab iteration ${iteration} — run ${w.runId}\n\n(this run's results are in an older shape the export can't read: ${(e as Error).message})\n`; }
      return { iteration: iteration as number, createdAt: (ml.createdAt as number) ?? 0, runId: w.runId, md };
    });
    const all = got.filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => a.iteration - b.iteration || a.createdAt - b.createdAt);
    const today = new Date().toISOString().slice(0, 10);
    const head = [
      `# Algo Lab — every iteration (${all.length} runs, exported ${today})`,
      '',
      ...all.map((x) => `- ${iterLabel(x.iteration, x.runId)} · run ${x.runId}${x.createdAt ? ` · ${new Date(x.createdAt).toISOString().slice(0, 10)}` : ''}`),
    ].join('\n');
    const body = [head, ...all.map((x) => x.md)].join('\n\n---\n\n');
    return new Response(body, {
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'content-disposition': `attachment; filename="algo-lab-all-iterations-${today}.md"`,
        'cache-control': 'no-store',
      },
    });
  } catch (e) { return errorResponse(e); }
}
