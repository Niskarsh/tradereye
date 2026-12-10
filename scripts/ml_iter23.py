"""
Algo Lab iteration 23: the move-first search, from zero, at Nik's ₹20,000. No setup is named.

    python scripts/ml_iter23.py <dir> intra <main|seed2..5>   writes <dir>/i23i-<shard>.json   (intraday walk-forward, one draw)
    python scripts/ml_iter23.py <dir> merge                   writes <dir>/i23i.json           (intraday: weights, adds, ends, rule)
    python scripts/ml_iter23.py <dir> daily                   writes <dir>/i23d.json           (multi-day delivery longs, everything)

The move. Every moment (intraday: every 10 minutes; multi-day: every day's close) and side is traded the way Nik would trade
a move he wants to ride: a first piece, at most 2 adds (+1 and +2 units in his favour, the same size), every stop to
break-even before the first add, then a stop trailing 1 unit behind the best price until the move ends. A unit is ¼ of the
stock's usual daily range intraday and its whole usual daily range on daily candles. Two versions: A, the first stop 1 unit
away (price never goes a unit against him first); B, 2 units (that condition dropped). A "move" is a run of 2 units or more
before the 1-unit give-back (no cap: it runs as far as it runs).

Start: which facts, known at that moment, come before moves (against every moment that was not one): the weights (lift
table) and a walk-forward model ranking the moments by the money the pyramid made at ₹20,000. End: intraday, the 1-unit
trail against a trail under the last 10-minute candle; multi-day, a walk-forward model of the day a move peaks, against the
plain trail. Adding to winners is judged against one piece with no adds and against all three pieces at once, on the same
moments. Everything after Dhan's charges at Nik's size. Rules fixed before the run (RULE).
"""
import json
import math
import os
import re
import sys
import time

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(__file__))
import ml_walkforward as ml  # noqa: E402

ITERATION = 23
SHARDS = ['main', 'seed2', 'seed3', 'seed4', 'seed5']
RULE = {'minDev': 100, 't': 2.0, 'minExam': 15, 'minUntouched': 15, 'draws': 4}
CHANGES = [
    'From zero, no setup named: find every move a trailing stop could ride (2 units or more, no cap) and learn what came before its start and what marked its end. A unit is ¼ of the usual daily range intraday, the whole usual daily range on daily candles.',
    'The trade, the way Nik would ride a move: a first piece, at most 2 adds (+1 and +2 units, the same size), every stop to break-even before the first add (to the average entry after the second), then a stop trailing 1 unit behind the best price to the end. A: first stop 1 unit away ("never a unit against first"); B: 2 units (that condition dropped).',
    'Nik\'s capital only: ₹20,000. Intraday ₹1 lakh at 5× (each piece about ₹16,700, so two trades fit), long and short, every ₹250–1000 stock, entries 09:25–10:55 (the morning, where the wide dataset has its moments), out by 15:09. Multi-day delivery longs on every liquid NSE stock (₹5 crore+ a day, ₹100+): ₹20,000 cash, one trade at a time (each piece about ₹6,600); MTF 4× shown beside it. Dhan\'s charges at that size.',
    'Start: the facts that came before moves (against all moments that were not moves) as a weights table, and a walk-forward model ranking moments by what the pyramid made. End: intraday a 1-unit trail against a trail under the last 10-min candle; multi-day a walk-forward model of the day a move peaks against the plain trail.',
    'Adding to winners judged on the same moments against one piece with no adds and against all three pieces at once.',
    'Rule fixed before the run, each engine and version: decide months 100+ trades, money a trade after costs positive with t 2+, and above random moments traded the same way; exam months (15+ trades) profitable; untouched months (15+ trades) profitable; decide money a trade positive in 4 of 5 training draws. Adding to winners counts as working only if the pyramid makes more a month than both one piece and full size at once on the decide months and the exam.',
]


# ======================================================================================================================
# intraday: the walk-forward on the move-first dataset (lib/ml/iter23.ts columns; money in hundreds of rupees)
# ======================================================================================================================

def intra_strategies():
    base = {'kind': 'dir', 'noMarket': True, 'firstSlot': 10, 'lastSlot': 100, 'cap': 2}  # entries 09:25-10:55 (the wide dataset's moments)
    return [
        {**base, 'id': 'A', 'name': 'Intraday A: first stop 1 unit, 2 adds, 1-unit trail',
         'L': 'pA_L', 'S': 'pA_S', 'Lg': 'nA_L', 'Sg': 'nA_S', 'L1': 'fA_L', 'S1': 'fA_S', 'L3': 'cA_L', 'S3': 'cA_S',
         'desc': 'Ranked by what the pyramid made (first stop 1 unit). Beside it on the same moments: one piece, full size at once, a 10-min candle trail.'},
        {**base, 'id': 'B', 'name': 'Intraday B: first stop 2 units, 2 adds, 1-unit trail',
         # the walk-forward wants four distinct columns a side; B's comparisons are not computed, so merge drops these
         'L': 'pB_L', 'S': 'pB_S', 'Lg': 'nA_L', 'Sg': 'nA_S', 'L1': 'fA_L', 'S1': 'fA_S', 'L3': 'cA_L', 'S3': 'cA_S',
         'desc': 'The same with "never a unit against first" dropped: the first stop 2 units away.'},
    ]


def intra_configure(shard):
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.MAX_PER_DAY = 2
    ml.MAX_PER_SIDE = 2
    ml.SHARD = shard
    ml.SEED_OFF = 0 if shard == 'main' else int(shard.replace('seed', '') or 0)
    ml.STRATEGIES = intra_strategies()
    # the models learn the pyramid's money (hundreds of rupees), clipped to -₹2,000 / +₹6,000 so one freak day cannot steer
    # them but the long right tail a pyramid lives on still counts
    ml.EXTRA_Y = {f'p{v}_{s}': (-20.0, 60.0) for v in ('A', 'B') for s in ('L', 'S')}
    ml.LOCKED = 'A'
    ml.VOL_ORDER = []
    ml.UNTOUCHED = ['A', 'B']
    ml._UNTOUCHED_MODELS.clear()
    ml._LOOKUP.clear()


def weights(df, feats, label, months_before):
    """the lift table: for each fact, how often a move followed when the fact was in its top fifth vs its bottom fifth
    (decide months only); sorted by how far apart they are"""
    d = df[df['month'] < months_before] if 'month' in df.columns else df
    y = d[label].values.astype(float)
    ok_y = np.isfinite(y)
    base = float(np.nanmean(y)) if ok_y.any() else 0.0
    out = []
    for f in feats:
        x = d[f].values.astype(float)
        ok = np.isfinite(x) & ok_y
        if ok.sum() < 1000:
            continue
        q = np.quantile(x[ok], [0.2, 0.8])
        lo, hi = ok & (x <= q[0]), ok & (x >= q[1])
        if lo.sum() < 100 or hi.sum() < 100:
            continue
        rl, rh = float(y[lo].mean()), float(y[hi].mean())
        out.append({'fact': f, 'base': round(base, 4), 'low': round(rl, 4), 'high': round(rh, 4), 'lift': round((rh - rl) / base, 3) if base > 0 else 0.0})
    return sorted(out, key=lambda r: -abs(r['lift']))[:20]


def intra_run(d, shard):
    if shard not in SHARDS:
        raise SystemExit(f'unknown shard {shard}')
    intra_configure(shard)
    extra = {}
    if shard == 'main':
        head, df = ml.load(d)
        feats = [f['k'] for f in head['features']]
        inside = (df['slot'] >= 10) & (df['slot'] <= 100)
        part = df[inside]
        extra['weights'] = {'long A': weights(part, feats, 'mvA_L', ml.EXAM_FROM), 'short A': weights(part, feats, 'mvA_S', ml.EXAM_FROM),
                            'long B': weights(part, feats, 'mvB_L', ml.EXAM_FROM), 'short B': weights(part, feats, 'mvB_S', ml.EXAM_FROM)}
        # random moments traded the same way: every moment and side in the window, averaged, by month (hundreds of ₹)
        rnd = {}
        for v in ('A', 'B'):
            x = (part[f'p{v}_L'].astype(float) + part[f'p{v}_S'].astype(float)) / 2
            rnd[v] = {k: round(float(val), 4) for k, val in x.groupby(part['month']).mean().items()}
        extra['random'] = rnd
        extra['moveRate'] = {k: round(float(part[k].mean()), 4) for k in ('mvA_L', 'mvA_S', 'mvB_L', 'mvB_S')}
        extra['moveSize'] = {s: {q: round(float(part.loc[part[f'mvA_{s}'] == 1, f'mz_{s}'].quantile(q)), 2) for q in (0.5, 0.75, 0.9)}
                             for s in ('L', 'S') if (part[f'mvA_{s}'] == 1).any()}
        del df, part
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))
    keep = {'shard': shard, 'runId': res.get('runId'), 'period': res.get('period'), 'stocks': res.get('stocks'), **extra,
            'strategies': [{'id': s['id'], 'name': s['name'], 'desc': s.get('desc'), 'trades': s['trades'], 'months': [m['month'] for m in s['months']],
                            'facts': [m.get('facts') for m in s['months'] if m.get('facts')][-1:] or None} for s in res['strategies']],
            'untouched': [{'id': u['id'], 'trades': u.get('trades') or [], 'months': [m['month'] if isinstance(m, dict) else m for m in u.get('months') or []]}
                          for u in res.get('untouched') or []]}
    json.dump(keep, open(os.path.join(d, f'i23i-{shard}.json'), 'w'))
    os.remove(made)


def months_part(months, which, exam_from=None, shadow_from=None):
    ef, sf = exam_from or ml.EXAM_FROM, shadow_from or ml.SHADOW_FROM
    if which == 'dev':
        return [m for m in months if m < ef]
    if which == 'exam':
        return [m for m in months if ef <= m < sf]
    if which == 'shadow':
        return [m for m in months if m >= sf]
    return list(months)


def money_stats(x, months_in, by_month=None):
    """x: money per trade (₹); every month in the period counts, traded or not"""
    x = np.asarray(x, float)
    n_m = max(1, len(months_in))
    if not len(x):
        return {'n': 0, 'perTrade': 0.0, 't': 0.0, 'sum': 0.0, 'perMonth': 0.0, 'hit': 0.0, 'maxDD': 0.0, 'worstMonth': 0.0, 'monthsGreen': 0, 'months': len(months_in)}
    sd = float(x.std(ddof=1)) if len(x) > 1 else 0.0
    eq = np.concatenate([[0.0], np.cumsum(x)])
    bm = pd.Series(by_month).reindex(months_in, fill_value=0.0) if by_month is not None and len(months_in) else pd.Series(dtype=float)
    return {'n': int(len(x)), 'perTrade': round(float(x.mean()), 1), 't': round(float(x.mean()) / (sd / math.sqrt(len(x))), 2) if sd > 0 else 0.0,
            'sum': round(float(x.sum())), 'perMonth': round(float(x.sum()) / n_m), 'hit': round(float((x > 0).mean()), 3),
            'maxDD': round(float((np.maximum.accumulate(eq) - eq).max())), 'worstMonth': round(float(bm.min())) if len(bm) else 0,
            'monthsGreen': int((bm > 0).sum()) if len(bm) else 0, 'months': int(len(months_in))}


def intra_frame(rows):
    df = pd.DataFrame([r[:9] for r in rows], columns=['day', 'sym', 'time', 'side', 'pred', 'net', 'gross', 'p1', 'p3'])
    for c in ('net', 'gross', 'p1', 'p3'):
        df[c] = df[c].astype(float) * 100  # hundreds of rupees -> rupees
    df['month'] = df['day'].str.slice(0, 7)
    return df


def compare(df, months, rnd_by_month, part, alts=True):
    """one strategy's trades in one period: the pyramid, one piece, full size, the candle trail (A only); random moments"""
    ms = months_part(months, part)
    t = df[df['month'].isin(ms)]
    out = {}
    for col, key in (('net', 'pyramid'), ('gross', 'onePiece'), ('p1', 'fullSize'), ('p3', 'candleTrail'))[:4 if alts else 1]:
        out[key] = money_stats(t[col].values, ms, t.groupby('month')[col].sum().to_dict())
    r = [rnd_by_month[m] * 100 for m in ms if m in rnd_by_month]
    out['randomPerTrade'] = round(float(np.mean(r)), 1) if r else None
    # model minus random, per trade, with a t (each trade against its month's random average)
    if len(t) and rnd_by_month:
        diff = t['net'].values - np.array([rnd_by_month.get(m, 0.0) * 100 for m in t['month'].values])
        sd = float(diff.std(ddof=1)) if len(diff) > 1 else 0.0
        out['vsRandom'] = {'perTrade': round(float(diff.mean()), 1), 't': round(float(diff.mean()) / (sd / math.sqrt(len(diff))), 2) if sd > 0 else 0.0}
    else:
        out['vsRandom'] = {'perTrade': 0.0, 't': 0.0}
    return out


def checks_for(dev, exam, unt, draws_pos, n_draws):
    return [
        {'label': f'decide months: {RULE["minDev"]}+ trades, money a trade after costs positive with t {RULE["t"]}+',
         'ok': dev['pyramid']['n'] >= RULE['minDev'] and dev['pyramid']['perTrade'] > 0 and dev['pyramid']['t'] >= RULE['t']},
        {'label': 'decide months: above random moments traded the same way (t 2+)', 'ok': dev['vsRandom']['perTrade'] > 0 and dev['vsRandom']['t'] >= 2.0},
        {'label': f'exam months ({RULE["minExam"]}+ trades): profitable', 'ok': exam['pyramid']['n'] >= RULE['minExam'] and exam['pyramid']['sum'] > 0},
        {'label': f'untouched months ({RULE["minUntouched"]}+ trades): profitable', 'ok': unt is not None and unt['n'] >= RULE['minUntouched'] and unt['sum'] > 0},
        {'label': f'decide money a trade positive in {RULE["draws"]} of {n_draws} training draws', 'ok': draws_pos >= RULE['draws']},
    ]


def adding_works(dev, exam):
    a = [dev['pyramid']['perMonth'] > dev['onePiece']['perMonth'] and dev['pyramid']['perMonth'] > dev['fullSize']['perMonth'],
         exam['pyramid']['perMonth'] > exam['onePiece']['perMonth'] and exam['pyramid']['perMonth'] > exam['fullSize']['perMonth']]
    return all(a)


def merge(d):
    got = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i23i-(main|seed\d+)\.json$', f)
        if m:
            got[m.group(1)] = json.load(open(os.path.join(d, f)))
    if 'main' not in got:
        raise SystemExit('the main draw is missing')
    main = got['main']
    rows = []
    for s in main['strategies']:
        v = s['id']
        df = intra_frame(s['trades'])
        rnd = main.get('random', {}).get(v, {})
        alts = v == 'A'
        dev, exam, shadow = (compare(df, s['months'], rnd, p, alts) for p in ('dev', 'exam', 'shadow'))
        allp = compare(df, s['months'], rnd, 'all', alts)
        u = next((x for x in main.get('untouched') or [] if x['id'] == v), None)
        unt = None
        if u:
            ud = intra_frame(u['trades'])
            unt = money_stats(ud['net'].values, u['months'], ud.groupby('month')['net'].sum().to_dict())
        draws = {}
        for sh, r in got.items():
            x = next((y for y in r['strategies'] if y['id'] == v), None)
            if x is None:
                continue
            dx = intra_frame(x['trades'])
            dm = months_part(x['months'], 'dev')
            draws[sh] = round(float(dx[dx['month'].isin(dm)]['net'].mean()), 1) if len(dx) else 0.0
        pos = sum(1 for x in draws.values() if x > 0)
        checks = checks_for(dev, exam, unt, pos, len(draws))
        rows.append({'id': v, 'name': s['name'], 'desc': s.get('desc'), 'dev': dev, 'exam': exam, 'shadow': shadow, 'all': allp, 'untouched': unt,
                     'draws': draws, 'checks': checks, 'pass': all(c['ok'] for c in checks), 'addingWorks': adding_works(dev, exam) if alts else None,
                     'trailBetter': dev['candleTrail']['perMonth'] > dev['pyramid']['perMonth'] and exam['candleTrail']['perMonth'] > exam['pyramid']['perMonth'] if v == 'A' else None,
                     'byMonth': {k: round(float(x)) for k, x in df.groupby('month')['net'].sum().items()} if len(df) else {},
                     'facts': (s.get('facts') or [None])[0]})
    passed = [r for r in rows if r['pass']]
    best = max(passed, key=lambda r: r['all']['pyramid']['perMonth']) if passed else None
    if best:
        msg = (f'{best["name"]} passes: about ₹{best["all"]["pyramid"]["perMonth"]:,} a month at ₹20,000 '
               f'(₹{best["dev"]["pyramid"]["perTrade"]:,} a trade, t {best["dev"]["pyramid"]["t"]} on the decide months). '
               + ('' if best['addingWorks'] is None else 'Adding to winners beats one piece and full size at once here.' if best['addingWorks'] else 'But adding to winners does not beat one piece or full size at once here.'))
    else:
        near = max(rows, key=lambda r: (sum(c['ok'] for c in r['checks']), r['all']['pyramid']['perMonth'])) if rows else None
        msg = 'No intraday version passes the rule.'
        if near:
            msg += f' Closest: {near["name"]} (failed: ' + ', '.join(c['label'] for c in near['checks'] if not c['ok']) + ').'
    out = {'table': rows, 'rule': RULE, 'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
           'weights': main.get('weights'), 'moveRate': main.get('moveRate'), 'moveSize': main.get('moveSize'), 'draws': sorted(got),
           'period': main.get('period'), 'stocks': main.get('stocks')}
    json.dump(out, open(os.path.join(d, 'i23i.json'), 'w'))
    ml.log('intraday verdict', msg)


# ======================================================================================================================
# multi-day: delivery longs on daily candles (scripts/ml-swing-data.ts daily.bin), everything in one process
# ======================================================================================================================

try:
    from numba import njit
except Exception:  # noqa: BLE001  (tests and machines without numba: the same code, slower)
    def njit(*a, **k):
        if a and callable(a[0]):
            return a[0]
        return lambda f: f

SLIP = 0.001
MAX_HOLD = 120
DAILY_MODES = {'cash': {'name': '₹20,000 cash, one trade at a time (pieces of about ₹6,600)', 'piece': 6_600.0, 'lev': 1.0, 'slots': 1},
               'mtf': {'name': '₹20,000 with MTF 4×, two trades at a time (pieces of about ₹13,300)', 'piece': 13_300.0, 'lev': 4.0, 'slots': 2}}
MTF_DAY = 0.000342
DAILY_PERIODS = {'untouched': ('0000', '2017-12'), 'dev': ('2018-01', '2026-04'), 'exam': ('2026-05', '2026-10'), 'shadow': ('2026-11', '9999')}
TRAIN_MONTHS, REFIT, BAR_MONTHS = 36, 3, 6
BAR_QS = [0.9, 0.95, 0.98, 0.99, 0.995]
DRAWS = 5
SEED = 2300


@njit(cache=True)
def _sim(o, h, l, c, cal, low10, t0, s, u, stop_u, adds, pieces0, trail, piece, lev, max_hold, slip, mtf_day, exit_by):
    """one long bought at the open after day t0. trail 0 = 1 unit behind the best high, 1 = the lowest low of the 10
    sessions before (both only after +1 unit). exit_by >= 0: out at that day's open if still in (the learned end). Returns (₹
    after delivery charges, best run in units, exit day, filled)"""
    D = o.shape[0]
    t = t0 + 1
    if t >= D or not (o[t, s] > 0) or not (u > 0):
        return 0.0, 0.0, -1, 0
    entry = o[t, s] * (1 + slip)
    qty = math.floor(piece / entry)
    if qty < 1:
        return 0.0, 0.0, -1, 0
    stop = entry - stop_u * u
    fills = np.zeros(3)
    nf = 0
    for _ in range(pieces0):
        fills[nf] = entry
        nf += 1
    best = entry
    added = 0
    exit_px = -1.0
    j = t
    last = min(D - 1, t + max_hold)
    while j <= last:
        op, hi, lo = o[j, s], h[j, s], l[j, s]
        if not (op > 0 and hi > 0 and lo > 0):
            j += 1
            continue
        if exit_by >= 0 and j >= exit_by and j > t:
            exit_px = op * (1 - slip)
            break
        if j > t and op <= stop:
            exit_px = op * (1 - slip)
            break
        if lo <= stop:
            exit_px = stop * (1 - slip)
            break
        while added < adds:
            lvl = entry + (added + 1) * u
            if hi >= lvl:
                fills[nf] = max(lvl, op) * (1 + slip)
                nf += 1
                added += 1
                avg = fills[:nf].mean()
                be = entry if added == 1 else avg
                if be > stop:
                    stop = be
            else:
                break
        if hi > best:
            best = hi
        if best - entry >= u:
            if trail == 0:
                tr = best - u
            else:
                tr = low10[j, s]
            if tr > stop:
                stop = tr
        j += 1
    if exit_px < 0:
        if j > last:
            j = last
        if j >= D:
            return 0.0, (best - entry) / u, -1, 0
        cc = c[j, s]
        if not (cc > 0):
            return 0.0, (best - entry) / u, -1, 0
        exit_px = cc * (1 - slip)
    buy = 0.0
    for i in range(nf):
        buy += qty * fills[i]
    sell = qty * nf * exit_px
    stt = (buy + sell) * 0.001
    txn = (buy + sell) * 0.0000297
    sebi = (buy + sell) * 0.000001
    stamp = buy * 0.00015
    dp = 12.5  # one DP charge: every piece is sold the same day
    charges = stt + txn + sebi + stamp + dp + 0.18 * (txn + sebi + dp)
    if lev > 1:
        days = cal[j] - cal[t] + 1
        charges += buy * (1 - 1 / lev) * mtf_day * days + 2 * 20.0
    pnl = sell - buy - charges
    return pnl, (best - entry) / u, j, 1


@njit(cache=True)
def _sim_many(o, h, l, c, cal, low10, adr, ts, ss, stop_u, adds, pieces0, trail, piece, lev, max_hold, slip, mtf_day, exit_by):
    n = ts.shape[0]
    pnl = np.zeros(n)
    mfe = np.zeros(n)
    xd = np.zeros(n, dtype=np.int64)
    ok = np.zeros(n, dtype=np.int64)
    for i in range(n):
        p, m, x, k = _sim(o, h, l, c, cal, low10, ts[i], ss[i], adr[ts[i], ss[i]], stop_u, adds, pieces0, trail, piece, lev, max_hold, slip, mtf_day, exit_by[i])
        pnl[i], mfe[i], xd[i], ok[i] = p, m, x, k
    return pnl, mfe, xd, ok


def daily_features(dt, ind, res, t, s):
    """facts known at day t's close (no setup labels)"""
    c, h, l, o, v = dt.f['c'], dt.f['h'], dt.f['l'], dt.f['o'], dt.f['v']
    adr = ind['adr']
    with np.errstate(invalid='ignore', divide='ignore'):
        u = adr[t, s]
        px = c[t, s]
        prev = np.where(t > 0, c[np.maximum(t - 1, 0), s], np.nan)
        f = {
            'adrPct': u / px, 'adrTrend': u / ind['adr20ago'][t, s],
            'ret1U': (px - prev) / u, 'gapU': (o[t, s] - prev) / u,
            'ret5': ind['ret5'][t, s], 'ret20': ind['ret20'][t, s], 'ret60': ind['ret60'][t, s], 'ret126': ind['ret126'][t, s],
            'rs20': ind['ret20'][t, s] - ind['nifRet20'][t], 'rs126': ind['ret126'][t, s] - ind['nifRet126'][t],
            'vsSma20U': (px - ind['sma20'][t, s]) / u, 'vsSma50U': (px - ind['sma50'][t, s]) / u, 'vsSma200U': (px - ind['sma200'][t, s]) / u,
            'toHigh20U': (ind['hh20'][t, s] - px) / u, 'toHigh55U': (ind['hh55'][t, s] - px) / u, 'toHigh250U': (ind['hh250'][t, s] - px) / u,
            'fromLow20U': (px - ind['ll20'][t, s]) / u,
            'volToday': v[t, s] / ind['vol50'][t, s], 'vol5vs50': ind['vol5'][t, s] / ind['vol50'][t, s],
            'upDownVol10': ind['udv10'][t, s],
            'dayRangeU': (h[t, s] - l[t, s]) / u, 'closeInRange': (px - l[t, s]) / np.maximum(h[t, s] - l[t, s], 1e-9),
            'upDays': ind['updays'][t, s], 'results': res[t, s].astype(float), 'daysSinceResults': ind['sinceRes'][t, s],
            'nifAbove50': ind['nifAbove50'][t].astype(float), 'nifRet20': ind['nifRet20'][t],
            'logTurnover': np.log10(ind['turn20'][t, s]), 'logPrice': np.log10(px),
        }
    return pd.DataFrame(f)


def daily_indicators(dt, res):
    import ml_swing as sw
    ind = sw.indicators(dt)
    c, h, l, v = (pd.DataFrame(dt.f[k]) for k in ('c', 'h', 'l', 'v'))
    ind['adr20ago'] = pd.DataFrame(ind['adr']).shift(20).values
    ind['ll20'] = l.rolling(20, min_periods=20).min().shift(1).values
    ind['low10'] = l.rolling(10, min_periods=1).min().shift(1).values  # the lowest low of the 10 sessions before
    ind['vol5'] = v.rolling(5, min_periods=5).mean().values
    up = (c.diff() > 0)
    ind['udv10'] = ((v * up).rolling(10, min_periods=10).sum() / (v * ~up).rolling(10, min_periods=10).sum().replace(0, np.nan)).values  # volume on up days ÷ on down days
    run = np.zeros_like(dt.f['c'])
    upv = up.values
    for t in range(1, dt.D):
        run[t] = np.where(upv[t], run[t - 1] + 1, 0)
    ind['updays'] = run
    since = np.full(res.shape, 60.0)
    last = np.full(dt.S, -10_000)
    for t in range(dt.D):
        last = np.where(res[t], t, last)
        since[t] = np.minimum(t - last, 60)
    ind['sinceRes'] = since
    return ind


def daily_period(m):
    for k, (a, b) in DAILY_PERIODS.items():
        if a <= m <= b:
            return k
    return 'dev'


def walk_predict(months, X, y, ends, month_start, seed, train_mask=None):
    """out-of-sample predictions: month m from a model trained on rows whose trade ended before m (up to TRAIN_MONTHS back,
    never the untouched years), refit every REFIT months; the untouched years from the model frozen before the exam"""
    from sklearn.ensemble import HistGradientBoostingRegressor
    rng = np.random.default_rng(seed)
    pred = np.full(len(y), np.nan)
    um = sorted(set(months))
    dev_months = [m for m in um if DAILY_PERIODS['dev'][0] <= m]
    model, fit_at = None, None

    def fit(mask):
        idx = np.flatnonzero(mask & np.isfinite(y))
        if len(idx) < 2000:
            return None
        if len(idx) > 300_000:
            idx = rng.choice(idx, 300_000, replace=False)
        mdl = HistGradientBoostingRegressor(max_iter=200, learning_rate=0.05, min_samples_leaf=400, l2_regularization=1.0, random_state=int(rng.integers(1e9)))
        mdl.fit(X[idx], y[idx])
        return mdl
    for i, m in enumerate(dev_months):
        if fit_at is None or i - fit_at >= REFIT:
            lo = um[max(0, um.index(m) - TRAIN_MONTHS)]
            ok = (months >= lo) & (months >= DAILY_PERIODS['dev'][0]) & (ends < month_start[m])
            if train_mask is not None:
                ok &= train_mask
            mdl = fit(ok)
            if mdl is not None:
                model, fit_at = mdl, i
        if model is not None:
            sel = months == m
            pred[sel] = model.predict(X[sel])
    # untouched years: a model trained on the decide months only, frozen
    ok = (months >= DAILY_PERIODS['dev'][0]) & (months <= DAILY_PERIODS['dev'][1]) & (ends >= 0)
    mdl = fit(ok)
    if mdl is not None:
        sel = months <= DAILY_PERIODS['untouched'][1]
        if sel.any():
            pred[sel] = mdl.predict(X[sel])
    return pred


def bars_by_month(months, pred, y, um):
    """each month's bar: the prediction quantile that made the most a candidate on the BAR_MONTHS before (out-of-sample
    predictions only, 30 candidates at least); the untouched years use the median bar of the decide months"""
    bars = {}
    for i, m in enumerate(um):
        past = um[max(0, i - BAR_MONTHS):i]
        sel = np.isin(months, past) & np.isfinite(pred) & np.isfinite(y)
        if sel.sum() < 200:
            continue
        p, yy = pred[sel], y[sel]
        best, bv = None, -1e18
        for q in BAR_QS:
            thr = float(np.quantile(p, q))
            take = p >= thr
            if take.sum() < 30:
                continue
            v = float(yy[take].mean())
            if v > bv:
                best, bv = thr, v
        if best is not None and bv > 0:
            bars[m] = best
    dev = [bars[m] for m in bars if DAILY_PERIODS['dev'][0] <= m <= DAILY_PERIODS['dev'][1]]
    if dev:
        for m in um:
            if m <= DAILY_PERIODS['untouched'][1]:
                bars[m] = float(np.median(dev))
    return bars


def portfolio(ts, score, exit_d, slots):
    """day by day, the best-scored candidate while a slot is free (a trade's slot frees the day after it exits)"""
    order = np.lexsort((-score, ts))
    busy = []
    keep = []
    for i in order:
        t = ts[i]
        busy = [x for x in busy if x >= t]
        if len(busy) >= slots or exit_d[i] < 0:
            continue
        keep.append(i)
        busy.append(exit_d[i])
    return np.array(keep, dtype=int)


def daily(d, out='i23d.json'):
    import ml_swing as sw
    t0 = time.time()
    dt = sw.Data(d)
    res = sw.results_flags(dt)
    ind = daily_indicators(dt, res)
    o, h, l, c = (np.ascontiguousarray(dt.f[k]) for k in ('o', 'h', 'l', 'c'))
    cal = np.array([np.datetime64(x).astype('datetime64[D]').astype(np.int64) for x in dt.dates])
    adr = np.ascontiguousarray(np.nan_to_num(ind['adr'], nan=0.0))
    low10 = np.ascontiguousarray(np.nan_to_num(ind['low10'], nan=-1.0))
    liq = np.asarray(ind['liquid'], dtype=bool).copy()
    liq[-1, :] = False
    ts, ss = np.nonzero(liq)
    months = dt.months[ts]
    log = sw.log
    log('candidates', len(ts))
    X = daily_features(dt, ind, res, ts, ss)
    feats = list(X.columns)
    Xv = X.values.astype(np.float32)
    lab = {}
    recipes = {'pA': (1.0, 2, 1, 0), 'pB': (2.0, 2, 1, 0), 'nA': (1.0, 0, 1, 0), 'nB': (2.0, 0, 1, 0), 'fA': (1.0, 0, 3, 0), 'lA': (1.0, 2, 1, 1)}
    for mode, mm in DAILY_MODES.items():
        for k, (stop_u, adds, p0, trail) in recipes.items():
            if mode == 'mtf' and k in ('nB',):
                continue
            pnl, mfe, xd, ok = _sim_many(o, h, l, c, cal, low10, adr, ts.astype(np.int64), ss.astype(np.int64), stop_u, adds, p0, trail, mm['piece'], mm['lev'], MAX_HOLD, SLIP, MTF_DAY, np.full(len(ts), -1, dtype=np.int64))
            lab[(mode, k)] = (np.where(ok == 1, pnl, np.nan), mfe, xd)
    log('labels done', round(time.time() - t0), 's')
    mvA = (lab[('cash', 'nA')][1] >= 2).astype(float)
    mvB = (lab[('cash', 'nB')][1] >= 2).astype(float)
    dfw = X.assign(month=months, mvA=mvA, mvB=mvB)
    w = {'A': weights(dfw, feats, 'mvA', DAILY_PERIODS['exam'][0]), 'B': weights(dfw, feats, 'mvB', DAILY_PERIODS['exam'][0])}
    move_rate = {'A': round(float(mvA.mean()), 4), 'B': round(float(mvB.mean()), 4)}
    msz = lab[('cash', 'nA')][1][mvA == 1]
    move_size = {q: round(float(np.quantile(msz, q)), 2) for q in (0.5, 0.75, 0.9)} if len(msz) else {}
    um = sorted(set(dt.months))
    month_start = {}
    for i, m in enumerate(dt.months):
        month_start.setdefault(m, i)
    rows, details = [], {}
    taken_a = np.zeros(0, dtype=int)
    rng = np.random.default_rng(SEED)
    for v in ('A', 'B'):
        y = lab[('cash', f'p{v}')][0]
        ends = lab[('cash', f'p{v}')][2]
        preds = [walk_predict(months, Xv, y, ends, month_start, SEED + 100 * k + (0 if v == 'A' else 50)) for k in range(DRAWS)]
        for mode, mm in DAILY_MODES.items():
            per_draw = []
            for k, pred in enumerate(preds):
                bars = bars_by_month(months, pred, y, um)
                thr = np.array([bars.get(m, np.inf) for m in months])
                cand = np.flatnonzero(np.isfinite(pred) & (pred >= thr))
                xd = lab[(mode, f'p{v}')][2]
                take = cand[portfolio(ts[cand], pred[cand], xd[cand], mm['slots'])]
                per_draw.append(take)
            take = per_draw[0]
            if v == 'A' and mode == 'cash':
                taken_a = take
            cols = {'pyramid': f'p{v}', 'onePiece': f'n{v}' if (mode, f'n{v}') in lab else f'n{v}', 'fullSize': 'fA', 'tenDayLowTrail': 'lA'}
            tm = months[take]
            per_period = {}
            for part in ('dev', 'exam', 'untouched', 'shadow', 'all'):
                ms = [m for m in um if part == 'all' or daily_period(m) == part]
                sel = np.isin(tm, ms) if part != 'all' else np.ones(len(take), bool)
                block = {}
                for key, col in cols.items():
                    if (mode, col) not in lab or (v == 'B' and key in ('fullSize', 'tenDayLowTrail')):
                        continue
                    x = lab[(mode, col)][0][take][sel]
                    x = np.nan_to_num(x, nan=0.0)
                    block[key] = money_stats(x, ms, pd.Series(x).groupby(tm[sel]).sum().to_dict() if sel.any() else {})
                # random liquid stock-days, the same number a month, the same slots and the same pyramid
                xr = []
                for m in set(tm[sel]):
                    pool_ = np.flatnonzero(months == m)
                    k = int((tm[sel] == m).sum())
                    if len(pool_):
                        pick = rng.choice(pool_, min(k, len(pool_)), replace=False)
                        xr.append(np.nan_to_num(lab[(mode, f'p{v}')][0][pick], nan=0.0))
                xr = np.concatenate(xr) if xr else np.zeros(0)
                xm = block['pyramid']
                diff_mean = xm['perTrade'] - (float(xr.mean()) if len(xr) else 0.0)
                se = math.sqrt((np.var(np.nan_to_num(lab[(mode, f'p{v}')][0][take][sel], nan=0.0), ddof=1) / max(1, sel.sum()) if sel.sum() > 1 else 0)
                               + (np.var(xr, ddof=1) / len(xr) if len(xr) > 1 else 0))
                block['randomPerTrade'] = round(float(xr.mean()), 1) if len(xr) else None
                block['vsRandom'] = {'perTrade': round(diff_mean, 1), 't': round(diff_mean / se, 2) if se > 0 else 0.0}
                per_period[part] = block
            draws = {}
            for k, tk in enumerate(per_draw):
                tmk = months[tk]
                sel = np.isin(tmk, [m for m in um if daily_period(m) == 'dev'])
                x = np.nan_to_num(lab[(mode, f'p{v}')][0][tk][sel], nan=0.0)
                draws[SHARDS[k]] = round(float(x.mean()), 1) if len(x) else 0.0
            dev, exam, unt = per_period['dev'], per_period['exam'], per_period['untouched']
            checks = checks_for(dev, exam, unt['pyramid'], sum(1 for x in draws.values() if x > 0), len(draws))
            rid = f'D{v}-{mode}'
            row = {'id': rid, 'version': v, 'mode': mode, 'name': f'Multi-day {v} · {mm["name"]}', 'periods': per_period, 'draws': draws,
                   'checks': checks, 'pass': all(c_['ok'] for c_ in checks), 'addingWorks': adding_works(dev, exam) if 'fullSize' in dev else None,
                   'holdDays': round(float(np.mean(lab[(mode, f'p{v}')][2][take] - ts[take])), 1) if len(take) else 0}
            rows.append(row)
            details[rid] = [[str(dt.dates[ts[i]]), dt.symbols[ss[i]], round(float(np.nan_to_num(lab[(mode, f'p{v}')][0][i]))), int(lab[(mode, f'p{v}')][2][i] - ts[i]),
                             round(float(lab[('cash', f'n{v}')][1][i]), 2)] for i in take[-25:]]
            log(rid, 'dev', dev['pyramid'], 'pass' if row['pass'] else '')
    # the end: a model of the day a move peaks, inside the cash A trades of the main draw, against the plain trail
    end = daily_end_study(dt, ind, o, h, l, c, cal, adr, low10, ts, ss, months, lab, um, taken_a)
    passed = [r for r in rows if r['pass']]
    best = max(passed, key=lambda r: r['periods']['all']['pyramid']['perMonth']) if passed else None
    if best:
        msg = (f'{best["name"]} passes: about ₹{best["periods"]["all"]["pyramid"]["perMonth"]:,} a month '
               f'(₹{best["periods"]["dev"]["pyramid"]["perTrade"]:,} a trade, t {best["periods"]["dev"]["pyramid"]["t"]} on the decide months). '
               + ('Adding to winners beats one piece and full size at once here.' if best['addingWorks'] else 'Adding to winners does not beat one piece and full size at once here.'))
    else:
        near = max(rows, key=lambda r: (sum(c_['ok'] for c_ in r['checks']), r['periods']['all']['pyramid']['perMonth']))
        msg = f'No multi-day version passes the rule. Closest: {near["name"]} (failed: ' + ', '.join(c_['label'] for c_ in near['checks'] if not c_['ok']) + ').'
    log('daily verdict', msg)
    result = {'table': rows, 'rule': RULE, 'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
              'weights': w, 'moveRate': move_rate, 'moveSize': move_size, 'end': end, 'details': details, 'modes': {k: x['name'] for k, x in DAILY_MODES.items()},
              'periods': {k: f'{a} to {b}' for k, (a, b) in DAILY_PERIODS.items()}, 'candidates': int(len(ts)),
              'period': {'from': str(dt.dates[0]), 'to': str(dt.dates[-1])}, 'stocks': int(dt.S), 'data': dt.notes}
    json.dump(result, open(os.path.join(d, out), 'w'))


END_FEATS = ['daysIn', 'openU', 'fromBestU', 'rangeU', 'volToday', 'closeInRange', 'upDownVol10', 'ret1U', 'nifRet20']


def end_rows(dt, ind, o, h, l, c, adr, t_sig, s, last):
    """the facts of each day of a trade bought after day t_sig, up to day `last`, known at that day's close"""
    t = t_sig + 1
    entry, u = o[t, s], adr[t_sig, s]
    if not (entry > 0 and u > 0) or last < t:
        return []
    v = dt.f['v']
    out, best = [], entry
    for j in range(t, last + 1):
        if not (h[j, s] > 0):
            continue
        best = max(best, h[j, s])
        vol50 = ind['vol50'][j, s]
        out.append((j, j - t, (c[j, s] - entry) / u, (best - c[j, s]) / u, (h[j, s] - l[j, s]) / u,
                    v[j, s] / vol50 if vol50 > 0 else np.nan, (c[j, s] - l[j, s]) / max(h[j, s] - l[j, s], 1e-9),
                    ind['udv10'][j, s], (c[j, s] - c[j - 1, s]) / u if j > 0 else np.nan, ind['nifRet20'][j]))
    return out


def daily_end_study(dt, ind, o, h, l, c, cal, adr, low10, ts, ss, months, lab, um, taken):
    """What marks the end of a move. Learned on the moves of the past (every day inside a past A move, one piece: was this
    the day of its best high?), walk-forward; then applied to the trades the start model actually took (cash A, main draw),
    which it cannot know are moves: leave at the next open once the model says "the peak is in". Against the plain trail,
    on the same trades, by period. The bar (0.3 / 0.4 / 0.5) is chosen on the decide months only."""
    from sklearn.ensemble import HistGradientBoostingClassifier
    rng = np.random.default_rng(SEED + 7)
    mfe, xd = lab[('cash', 'nA')][1], lab[('cash', 'nA')][2]
    moves = np.flatnonzero((mfe >= 2) & (xd > 0))
    if len(moves) > 40_000:
        moves = np.sort(rng.choice(moves, 40_000, replace=False))
    recs = []
    for i in moves:
        rows_ = end_rows(dt, ind, o, h, l, c, adr, ts[i], ss[i], xd[i] - 1)
        if not rows_:
            continue
        seg = h[ts[i] + 1:xd[i] + 1, ss[i]]
        peak = ts[i] + 1 + int(np.nanargmax(seg))
        for r in rows_:
            recs.append((dt.months[r[0]], *r[1:], 1.0 if r[0] == peak else 0.0))
    df = pd.DataFrame(recs, columns=['month', *END_FEATS, 'peak'])
    if len(df) < 5000 or not len(taken):
        return {'message': 'Too few moves or trades to learn and test their end.', 'facts': [], 'rules': [], 'better': False}
    facts = weights(df, END_FEATS, 'peak', DAILY_PERIODS['exam'][0])
    # walk-forward models: for month m, trained on move-days before m (the move over by then)
    models = {}
    dev_months = [m for m in um if m >= DAILY_PERIODS['dev'][0]]
    model, fit_at = None, None
    for k, m in enumerate(dev_months):
        if fit_at is None or k - fit_at >= REFIT:
            tr = df[(df['month'] < m) & (df['month'] >= DAILY_PERIODS['dev'][0])]
            if len(tr) > 3000 and tr['peak'].sum() > 100:
                model = HistGradientBoostingClassifier(max_iter=150, learning_rate=0.05, min_samples_leaf=200, random_state=SEED).fit(tr[END_FEATS].values, tr['peak'].values)
                fit_at = k
        models[m] = model
    # the taken trades: the first day each bar is cleared
    xd_a = lab[('cash', 'pA')][2]
    first = {thr: np.full(len(taken), -1, dtype=np.int64) for thr in (0.3, 0.4, 0.5)}
    for n, i in enumerate(taken):
        rows_ = end_rows(dt, ind, o, h, l, c, adr, ts[i], ss[i], max(xd_a[i] - 1, ts[i] + 1))
        if not rows_:
            continue
        X = np.array([r[1:] for r in rows_], dtype=float)
        mdl = models.get(dt.months[rows_[0][0]])
        if mdl is None:
            continue
        p = mdl.predict_proba(X)[:, 1]
        for thr in first:
            hit = np.flatnonzero(p >= thr)
            if len(hit):
                first[thr][n] = rows_[hit[0]][0] + 1
    mm = DAILY_MODES['cash']
    base = np.nan_to_num(lab[('cash', 'pA')][0][taken], nan=0.0)
    tm = months[taken]
    out = {'facts': facts, 'rules': [], 'moves': int(df.shape[0])}
    for thr, eb in first.items():
        pnl, _, _, ok = _sim_many(o, h, l, c, cal, low10, adr, ts[taken].astype(np.int64), ss[taken].astype(np.int64), 1.0, 2, 1, 0, mm['piece'], mm['lev'], MAX_HOLD, SLIP, MTF_DAY, eb)
        pnl = np.where(ok == 1, pnl, 0.0)
        r = {'thr': thr, 'actedOn': int((eb >= 0).sum())}
        for part in ('dev', 'exam', 'untouched'):
            sel = np.array([daily_period(m) == part for m in tm])
            r[part] = {'learnedEnd': round(float(pnl[sel].sum())), 'trail': round(float(base[sel].sum())), 'trades': int(sel.sum())}
        out['rules'].append(r)
    pick = max(out['rules'], key=lambda r: r['dev']['learnedEnd'] - r['dev']['trail'])
    better = pick['dev']['learnedEnd'] > pick['dev']['trail'] and pick['exam']['learnedEnd'] > pick['exam']['trail']
    out['pick'] = pick['thr']
    out['better'] = bool(better)
    out['message'] = (f'On the trades the start model took (cash A): the plain 1-unit trail made ₹{pick["dev"]["trail"]:,} on the decide months and '
                      f'₹{pick["exam"]["trail"]:,} on the exam; leaving when the end model says "the peak is in" (bar {pick["thr"]}, chosen on the decide months) made '
                      f'₹{pick["dev"]["learnedEnd"]:,} and ₹{pick["exam"]["learnedEnd"]:,}. '
                      + ('The learned end beats the trail.' if better else 'The learned end does not beat the trail: trail to the end.'))
    return out


if __name__ == '__main__':
    what = sys.argv[2]
    if what == 'merge':
        merge(sys.argv[1])
    elif what == 'daily':
        daily(sys.argv[1])
    elif what == 'intra':
        intra_run(sys.argv[1], sys.argv[3])
    else:
        raise SystemExit(f'unknown step {what}')
