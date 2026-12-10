"""
Algo Lab iteration 25: refine what iteration 23 found, plus what Trader Tom (Tom Hougaard) does when he adds to winners.

    python scripts/ml_iter25.py <dir> daily                   writes <dir>/i25d.json   (multi-day delivery longs, everything)
    python scripts/ml_iter25.py <dir> intra <main|seed2..5>   writes <dir>/i25i-<shard>.json
    python scripts/ml_iter25.py <dir> merge                   writes <dir>/i25i.json   (intraday: the rule)

Multi-day. Iteration 23's B (first stop 2 units away, 2 adds, stops to break-even before the first, 1-unit trail) was the
most consistent result outside iteration 10: positive in every period, above random, all 5 draws positive, but too few
trades at ₹20,000 cash one at a time for t 2. Here ONE start model picks the entries (B's), and every version manages those
same entries differently, so only the management is compared:
  B2     iteration 23's B (the control)
  B2-1   one piece, no adds          B2-F   all three pieces at the entry       (does adding help?)
  B2-T   trail 1.5 units             B3     first stop 3 units                  (more room)
  B2-D   adds of ½ and ¼ the first piece (Tom: "equal or decreasing increments")
  B2-C   on a climax day (a range of 1.5 units+, volume 2x the 50-day average, a close in the lower half, the trade 2+
         units up) sell one piece at the close and trail the rest (iteration 23's "peak day" profile)
on four ways to hold ₹20,000: cash one / two trades at a time, MTF 4x two / three at a time.

Intraday (lib/ml/iter25.ts). Iteration 23's intraday pyramid lost to charges: a unit of ¼ the daily range is too small
for a piece's costs. Tom adds aggressively on index spread bets, where an add costs almost nothing. So: a unit of ½ the
daily range; adds equal (H) or ½ and ¼ (HD); and HG, H only where the stock is already busy (relative volume for the time
of day in its top fifth, the strongest "move comes next" fact in iteration 23), the kind of day Tom presses.
Rules fixed before the run (RULE, as iteration 23's).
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
import ml_iter23 as i23  # noqa: E402
from ml_iter23 import njit, money_stats, checks_for, weights  # noqa: E402

ITERATION = 25
SHARDS = i23.SHARDS
RULE = i23.RULE
SLIP, MAX_HOLD, MTF_DAY = i23.SLIP, i23.MAX_HOLD, i23.MTF_DAY
CHANGES = [
    'Refines iteration 23. Multi-day: one start model picks iteration 23\'s B entries (first stop 2 units, the most consistent result outside iteration 10) and every version manages the same entries differently: B as before; one piece; full size at once; a 1.5-unit trail; a 3-unit first stop; adds of ½ and ¼ (Trader Tom\'s decreasing increments); selling one piece on a climax day (wide range, 2× volume, close in the lower half, 2+ units up) and trailing the rest.',
    'More trades at ₹20,000: cash one or two trades at a time, MTF 4× two or three at a time (iteration 23 had too few trades at one at a time for t 2).',
    'Intraday, the last try at pyramiding (iteration 23 lost to charges): a unit of ½ the usual daily range instead of ¼; equal adds (H), adds of ½ and ¼ (HD), and H only on busy stocks, relative volume for the time of day in its top fifth (HG: iteration 23\'s strongest "a move comes next" fact, the kind of day Trader Tom presses). Same ₹1 lakh at 5×, both sides, 09:25–10:55, out by 15:09.',
    'Rules fixed before the run, as iteration 23\'s: decide months 100+ trades, money a trade positive with t 2+ and above random moments; exam and untouched months profitable (15+ trades); 4 of 5 draws positive. Adding counts as working only if the pyramid beats one piece and full size at once on the decide and exam months.',
]

# ======================================================================================================================
# multi-day
# ======================================================================================================================

MODES = {
    'cash1': {'name': '₹20,000 cash, one trade at a time (pieces of ₹6,600)', 'piece': 6_600.0, 'lev': 1.0, 'slots': 1},
    'cash2': {'name': '₹20,000 cash, two at a time (pieces of ₹3,300)', 'piece': 3_300.0, 'lev': 1.0, 'slots': 2},
    'mtf2': {'name': '₹20,000 with MTF 4×, two at a time (pieces of ₹13,300)', 'piece': 13_300.0, 'lev': 4.0, 'slots': 2},
    'mtf3': {'name': '₹20,000 with MTF 4×, three at a time (pieces of ₹8,800)', 'piece': 8_800.0, 'lev': 4.0, 'slots': 3},
}
#            stop  add1  add2  pieces0 trail climax
RECIPES = {
    'B2': (2.0, 1.0, 1.0, 1, 1.0, 0),
    'B2-1': (2.0, 0.0, 0.0, 1, 1.0, 0),
    'B2-F': (2.0, 0.0, 0.0, 3, 1.0, 0),
    'B2-T': (2.0, 1.0, 1.0, 1, 1.5, 0),
    'B3': (3.0, 1.0, 1.0, 1, 1.0, 0),
    'B2-D': (2.0, 0.5, 0.25, 1, 1.0, 0),
    'B2-C': (2.0, 1.0, 1.0, 1, 1.0, 1),
}
NAMES = {'B2': 'B as in iteration 23 (2-unit first stop, 2 equal adds, 1-unit trail)', 'B2-1': 'One piece, no adds', 'B2-F': 'Full size at once (3 pieces)',
         'B2-T': 'Trail 1.5 units', 'B3': 'First stop 3 units', 'B2-D': 'Adds of ½ and ¼ (decreasing)', 'B2-C': 'Sell a piece on a climax day, trail the rest'}
CLIMAX_RANGE, CLIMAX_VOL, CLIMAX_UP = 1.5, 2.0, 2.0


@njit(cache=True)
def _sim(o, h, l, c, v, vol50, cal, t0, s, u, stop_u, a1, a2, pieces0, trail_u, climax, piece, lev, max_hold, slip, mtf_day):
    """one long bought at the open after day t0, managed by the recipe. Each piece's quantity is its share of floor(piece /
    entry). Returns (₹ after delivery charges, exit day, filled)"""
    D = o.shape[0]
    t = t0 + 1
    if t >= D or not (o[t, s] > 0) or not (u > 0):
        return 0.0, -1, 0
    entry = o[t, s] * (1 + slip)
    q0 = math.floor(piece / entry)
    if q0 < 1:
        return 0.0, -1, 0
    stop = entry - stop_u * u
    px = np.zeros(4)
    qty = np.zeros(4)
    n = 0
    for _ in range(pieces0):
        px[n] = entry
        qty[n] = q0
        n += 1
    adds = np.array([a1, a2])
    added = 0
    best = entry
    exit_px = -1.0
    sold_px = 0.0   # the climax piece, sold earlier
    sold_q = 0.0
    sold_day = -1
    j = t
    last = min(D - 1, t + max_hold)
    while j <= last:
        op, hi, lo = o[j, s], h[j, s], l[j, s]
        if not (op > 0 and hi > 0 and lo > 0):
            j += 1
            continue
        if j > t and op <= stop:
            exit_px = op * (1 - slip)
            break
        if lo <= stop:
            exit_px = stop * (1 - slip)
            break
        while added < 2 and adds[added] > 0:
            lvl = entry + (added + 1) * u
            if hi >= lvl:
                qa = math.floor(q0 * adds[added])
                if qa >= 1:
                    px[n] = max(lvl, op) * (1 + slip)
                    qty[n] = qa
                    n += 1
                added += 1
                tot = 0.0
                qq = 0.0
                for k in range(n):
                    tot += px[k] * qty[k]
                    qq += qty[k]
                be = entry if added == 1 else tot / qq
                if be > stop:
                    stop = be
            else:
                break
        if hi > best:
            best = hi
        if best - entry >= u:
            tr = best - trail_u * u
            if tr > stop:
                stop = tr
        if climax == 1 and sold_day < 0 and n > 1 and c[j, s] > 0:
            rng_ = hi - lo
            if (c[j, s] - entry) >= CLIMAX_UP * u and rng_ >= CLIMAX_RANGE * u and vol50[j, s] > 0 and v[j, s] >= CLIMAX_VOL * vol50[j, s] and (c[j, s] - lo) < 0.5 * rng_:
                sold_px = c[j, s] * (1 - slip)
                sold_q = qty[0]
                qty[0] = 0.0
                sold_day = j
        j += 1
    if exit_px < 0:
        if j > last:
            j = last
        if j >= D or not (c[j, s] > 0):
            return 0.0, -1, 0
        exit_px = c[j, s] * (1 - slip)
    buy = 0.0
    qq = 0.0
    for k in range(n):
        buy += px[k] * (qty[k] + (sold_q if k == 0 else 0.0))
        qq += qty[k]
    sell = qq * exit_px + sold_q * sold_px
    stt = (buy + sell) * 0.001
    txn = (buy + sell) * 0.0000297
    sebi = (buy + sell) * 0.000001
    stamp = buy * 0.00015
    dp = 12.5 * (2 if sold_day >= 0 and sold_day != j else 1)
    charges = stt + txn + sebi + stamp + dp + 0.18 * (txn + sebi + dp)
    if lev > 1:
        charges += buy * (1 - 1 / lev) * mtf_day * (cal[j] - cal[t] + 1) + 2 * 20.0
    return sell - buy - charges, j, 1


@njit(cache=True)
def _sim_many(o, h, l, c, v, vol50, cal, adr, ts, ss, stop_u, a1, a2, pieces0, trail_u, climax, piece, lev, max_hold, slip, mtf_day):
    nn = ts.shape[0]
    pnl = np.zeros(nn)
    xd = np.zeros(nn, dtype=np.int64)
    ok = np.zeros(nn, dtype=np.int64)
    for i in range(nn):
        p, x, k = _sim(o, h, l, c, v, vol50, cal, ts[i], ss[i], adr[ts[i], ss[i]], stop_u, a1, a2, pieces0, trail_u, climax, piece, lev, max_hold, slip, mtf_day)
        pnl[i], xd[i], ok[i] = p, x, k
    return pnl, xd, ok


def daily(d, out='i25d.json'):
    import ml_swing as sw
    t0 = time.time()
    dt = sw.Data(d)
    res = sw.results_flags(dt)
    ind = i23.daily_indicators(dt, res)
    o, h, l, c, v = (np.ascontiguousarray(np.nan_to_num(dt.f[k], nan=0.0)) for k in ('o', 'h', 'l', 'c', 'v'))
    vol50 = np.ascontiguousarray(np.nan_to_num(ind['vol50'], nan=0.0))
    cal = np.array([np.datetime64(x).astype('datetime64[D]').astype(np.int64) for x in dt.dates])
    adr = np.ascontiguousarray(np.nan_to_num(ind['adr'], nan=0.0))
    liq = np.asarray(ind['liquid'], dtype=bool).copy()
    liq[-1, :] = False
    ts, ss = np.nonzero(liq)
    months = dt.months[ts]
    log = sw.log
    log('candidates', len(ts))
    X = i23.daily_features(dt, ind, res, ts, ss)
    Xv = X.values.astype(np.float32)
    lab = {}
    for mode, mm in MODES.items():
        for k, (stop_u, a1, a2, p0, tr, cl) in RECIPES.items():
            pnl, xd, ok = _sim_many(o, h, l, c, v, vol50, cal, adr, ts.astype(np.int64), ss.astype(np.int64), stop_u, a1, a2, p0, tr, cl, mm['piece'], mm['lev'], MAX_HOLD, SLIP, MTF_DAY)
            lab[(mode, k)] = (np.where(ok == 1, pnl, np.nan), xd)
    log('labels done', round(time.time() - t0), 's')
    um = sorted(set(dt.months))
    month_start = {}
    for i, m in enumerate(dt.months):
        month_start.setdefault(m, i)
    # one start model on B's money (cash, one at a time): the entries every version shares
    y = lab[('cash1', 'B2')][0]
    ends = lab[('cash1', 'B2')][1]
    preds = [i23.walk_predict(months, Xv, y, ends, month_start, i23.SEED + 100 * k) for k in range(i23.DRAWS)]
    rng = np.random.default_rng(i23.SEED)
    rows, details = [], {}
    for mode, mm in MODES.items():
        for vid in RECIPES:
            yv, xv = lab[(mode, vid)]
            takes = []
            for pred in preds:
                bars = i23.bars_by_month(months, pred, y, um)
                thr = np.array([bars.get(m, np.inf) for m in months])
                cand = np.flatnonzero(np.isfinite(pred) & (pred >= thr))
                takes.append(cand[i23.portfolio(ts[cand], pred[cand], xv[cand], mm['slots'])])
            take = takes[0]
            tm = months[take]
            per = {}
            for part in ('dev', 'exam', 'untouched', 'shadow', 'all'):
                ms = [m for m in um if part == 'all' or i23.daily_period(m) == part]
                sel = np.isin(tm, ms)
                x = np.nan_to_num(yv[take][sel], nan=0.0)
                blk = {'pyramid': money_stats(x, ms, pd.Series(x).groupby(tm[sel]).sum().to_dict() if sel.any() else {})}
                xr = []
                for m in set(tm[sel]):
                    pool_ = np.flatnonzero(months == m)
                    k = int((tm[sel] == m).sum())
                    if len(pool_):
                        xr.append(np.nan_to_num(yv[rng.choice(pool_, min(k, len(pool_)), replace=False)], nan=0.0))
                xr = np.concatenate(xr) if xr else np.zeros(0)
                dm = blk['pyramid']['perTrade'] - (float(xr.mean()) if len(xr) else 0.0)
                se = math.sqrt((np.var(x, ddof=1) / len(x) if len(x) > 1 else 0) + (np.var(xr, ddof=1) / len(xr) if len(xr) > 1 else 0))
                blk['randomPerTrade'] = round(float(xr.mean()), 1) if len(xr) else None
                blk['vsRandom'] = {'perTrade': round(dm, 1), 't': round(dm / se, 2) if se > 0 else 0.0}
                per[part] = blk
            draws = {}
            for k, tk in enumerate(takes):
                sel = np.array([i23.daily_period(m) == 'dev' for m in months[tk]])
                xx = np.nan_to_num(yv[tk][sel], nan=0.0)
                draws[SHARDS[k]] = round(float(xx.mean()), 1) if len(xx) else 0.0
            checks = checks_for(per['dev'], per['exam'], per['untouched']['pyramid'], sum(1 for x in draws.values() if x > 0), len(draws))
            rid = f'{vid}·{mode}'
            rows.append({'id': rid, 'version': vid, 'mode': mode, 'name': f'{NAMES[vid]} · {mm["name"]}', 'periods': per, 'draws': draws,
                         'checks': checks, 'pass': all(x['ok'] for x in checks), 'holdDays': round(float(np.mean(xv[take] - ts[take])), 1) if len(take) else 0})
            if vid == 'B2':
                details[rid] = [[str(dt.dates[ts[i]]), dt.symbols[ss[i]], round(float(np.nan_to_num(yv[i]))), int(xv[i] - ts[i])] for i in take[-25:]]
            log(rid, per['dev']['pyramid'], 'pass' if rows[-1]['pass'] else '')
    by = {r['id']: r for r in rows}
    # does adding help (B2 against one piece and full size, same mode), and the management comparisons
    adding = {}
    for mode in MODES:
        b, one, full = by[f'B2·{mode}'], by[f'B2-1·{mode}'], by[f'B2-F·{mode}']
        adding[mode] = {p: {'pyramid': b['periods'][p]['pyramid']['perMonth'], 'onePiece': one['periods'][p]['pyramid']['perMonth'], 'fullSize': full['periods'][p]['pyramid']['perMonth']} for p in ('dev', 'exam', 'untouched')}
        adding[mode]['works'] = all(adding[mode][p]['pyramid'] > max(adding[mode][p]['onePiece'], adding[mode][p]['fullSize']) for p in ('dev', 'exam'))
    passed = [r for r in rows if r['pass'] and r['version'] not in ('B2-1', 'B2-F')]
    best = max(passed, key=lambda r: r['periods']['all']['pyramid']['perMonth']) if passed else None
    if best:
        msg = f'{best["name"]} passes: about ₹{best["periods"]["all"]["pyramid"]["perMonth"]:,} a month (₹{best["periods"]["dev"]["pyramid"]["perTrade"]:,} a trade, t {best["periods"]["dev"]["pyramid"]["t"]} on the decide months).'
    else:
        cands = [r for r in rows if r['version'] not in ('B2-1', 'B2-F')]
        near = max(cands, key=lambda r: (sum(x['ok'] for x in r['checks']), r['periods']['all']['pyramid']['perMonth']))
        msg = f'No multi-day version passes the rule. Closest: {near["name"]} (failed: ' + ', '.join(x['label'] for x in near['checks'] if not x['ok']) + ').'
    works = [m for m, a in adding.items() if a['works']]
    msg += f' Adding to winners beats one piece and full size at once on the decide and exam months in: {", ".join(works) if works else "none of the four ways to hold ₹20,000"}.'
    log('daily verdict', msg)
    json.dump({'table': rows, 'rule': RULE, 'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
               'adding': adding, 'details': details, 'modes': {k: x['name'] for k, x in MODES.items()}, 'versions': NAMES,
               'periods': {k: f'{a} to {b}' for k, (a, b) in i23.DAILY_PERIODS.items()}, 'candidates': int(len(ts)),
               'period': {'from': str(dt.dates[0]), 'to': str(dt.dates[-1])}, 'stocks': int(dt.S)}, open(os.path.join(d, out), 'w'))


# ======================================================================================================================
# intraday (lib/ml/iter25.ts columns; money in hundreds of rupees)
# ======================================================================================================================

GATE_QUANTILE = 0.8
GATE = {'v': None}


def intra_strategies():
    base = {'kind': 'dir', 'noMarket': True, 'firstSlot': 10, 'lastSlot': 100, 'cap': 2}
    return [
        {**base, 'id': 'H', 'name': 'Intraday H: ½-range unit, 2 equal adds', 'desc': 'Iteration 23\'s pyramid with a unit of ½ the usual daily range.', 'L': 'hP_L', 'S': 'hP_S', 'Lg': 'hN_L', 'Sg': 'hN_S', 'L1': 'hF_L', 'S1': 'hF_S', 'L3': 'hT_L', 'S3': 'hT_S'},
        {**base, 'id': 'HD', 'name': 'Intraday HD: ½-range unit, adds of ½ and ¼', 'desc': 'H with decreasing adds (Trader Tom).', 'L': 'hD_L', 'S': 'hD_S', 'Lg': 'hN_L', 'Sg': 'hN_S', 'L1': 'hF_L', 'S1': 'hF_S', 'L3': 'hT_L', 'S3': 'hT_S'},
        {**base, 'id': 'HG', 'gate': True, 'name': 'Intraday HG: H, only busy stocks (relative volume in its top fifth)', 'desc': 'H only where relative volume for the time of day is in its top fifth.', 'L': 'hP_L', 'S': 'hP_S', 'Lg': 'hN_L', 'Sg': 'hN_S', 'L1': 'hF_L', 'S1': 'hF_S', 'L3': 'hT_L', 'S3': 'hT_S'},
    ]


def gated_allowed(part, pl, ps, st):
    pl, ps = _allowed0(part, pl, ps, st)
    if st.get('gate') and GATE['v'] is not None and 'rvolSame' in part.columns:
        out = ~(part['rvolSame'].values >= GATE['v'])
        pl[out] = -np.inf
        ps[out] = -np.inf
    return pl, ps


_allowed0 = ml.allowed


def intra_configure(shard):
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.MAX_PER_DAY = 2
    ml.MAX_PER_SIDE = 2
    ml.allowed = gated_allowed
    ml.SHARD = shard
    ml.SEED_OFF = 0 if shard == 'main' else int(shard.replace('seed', '') or 0)
    ml.STRATEGIES = intra_strategies()
    ml.EXTRA_Y = {f'{c}_{s}': (-30.0, 90.0) for c in ('hP', 'hD') for s in ('L', 'S')}
    ml.LOCKED = 'H'
    ml.VOL_ORDER = []
    ml.UNTOUCHED = ['H', 'HD', 'HG']
    ml._UNTOUCHED_MODELS.clear()
    ml._LOOKUP.clear()
    load0 = ml.load if not hasattr(ml, '_load_i25') else ml._load_i25
    ml._load_i25 = load0

    def load(d):
        head, df = load0(d)
        # the busy-stock bar: relative volume's top fifth, fixed from the first 12 months only (before any decide month)
        first = sorted(df['month'].unique())[:12]
        x = df.loc[df['month'].isin(first) & (df['slot'] >= 10) & (df['slot'] <= 100), 'rvolSame'].values.astype(float)
        x = x[np.isfinite(x)]
        GATE['v'] = float(np.quantile(x, GATE_QUANTILE)) if len(x) else None
        ml.log('busy-stock bar (relative volume, top fifth of the first 12 months)', GATE['v'])
        return head, df
    ml.load = load


def intra_run(d, shard):
    if shard not in SHARDS:
        raise SystemExit(f'unknown shard {shard}')
    intra_configure(shard)
    extra = {}
    if shard == 'main':
        head, df = ml.load(d)
        part = df[(df['slot'] >= 10) & (df['slot'] <= 100)]
        rnd = {}
        for v, col in (('H', 'hP'), ('HD', 'hD')):
            x = (part[f'{col}_L'].astype(float) + part[f'{col}_S'].astype(float)) / 2
            rnd[v] = {k: round(float(val), 4) for k, val in x.groupby(part['month']).mean().items()}
        busy = part[part['rvolSame'].values >= (GATE['v'] if GATE['v'] is not None else np.inf)]
        x = (busy['hP_L'].astype(float) + busy['hP_S'].astype(float)) / 2
        rnd['HG'] = {k: round(float(val), 4) for k, val in x.groupby(busy['month']).mean().items()}
        extra['random'] = rnd
        extra['gate'] = GATE['v']
        del df, part, busy
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))
    keep = {'shard': shard, 'runId': res.get('runId'), 'period': res.get('period'), 'stocks': res.get('stocks'), **extra,
            'strategies': [{'id': s['id'], 'name': s['name'], 'trades': s['trades'], 'months': [m['month'] for m in s['months']]} for s in res['strategies']],
            'untouched': [{'id': u['id'], 'trades': u.get('trades') or [], 'months': [m['month'] if isinstance(m, dict) else m for m in u.get('months') or []]}
                          for u in res.get('untouched') or []]}
    json.dump(keep, open(os.path.join(d, f'i25i-{shard}.json'), 'w'))
    os.remove(made)


def merge(d):
    got = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i25i-(main|seed\d+)\.json$', f)
        if m:
            got[m.group(1)] = json.load(open(os.path.join(d, f)))
    if 'main' not in got:
        raise SystemExit('the main draw is missing')
    main = got['main']
    rows = []
    for s in main['strategies']:
        v = s['id']
        df = i23.intra_frame(s['trades'])
        rnd = main.get('random', {}).get(v, {})
        alts = v == 'H'
        dev, exam, shadow, allp = (i23.compare(df, s['months'], rnd, p, alts) for p in ('dev', 'exam', 'shadow', 'all'))
        u = next((x for x in main.get('untouched') or [] if x['id'] == v), None)
        unt = None
        if u:
            ud = i23.intra_frame(u['trades'])
            unt = money_stats(ud['net'].values, u['months'], ud.groupby('month')['net'].sum().to_dict())
        draws = {}
        for sh, r in got.items():
            x = next((y for y in r['strategies'] if y['id'] == v), None)
            if x is not None:
                dx = i23.intra_frame(x['trades'])
                dx = dx[dx['month'].isin(i23.months_part(x['months'], 'dev'))]
                draws[sh] = round(float(dx['net'].mean()), 1) if len(dx) else 0.0
        checks = checks_for(dev, exam, unt, sum(1 for x in draws.values() if x > 0), len(draws))
        rows.append({'id': v, 'name': s['name'], 'dev': dev, 'exam': exam, 'shadow': shadow, 'all': allp, 'untouched': unt, 'draws': draws,
                     'checks': checks, 'pass': all(c['ok'] for c in checks), 'addingWorks': i23.adding_works(dev, exam) if alts else None,
                     'trailBetter': (dev['candleTrail']['perMonth'] > dev['pyramid']['perMonth'] and exam['candleTrail']['perMonth'] > exam['pyramid']['perMonth']) if alts else None,
                     'byMonth': {k: round(float(x)) for k, x in df.groupby('month')['net'].sum().items()} if len(df) else {}})
    passed = [r for r in rows if r['pass']]
    best = max(passed, key=lambda r: r['all']['pyramid']['perMonth']) if passed else None
    if best:
        msg = f'{best["name"]} passes: about ₹{best["all"]["pyramid"]["perMonth"]:,} a month at ₹20,000 (₹{best["dev"]["pyramid"]["perTrade"]:,} a trade, t {best["dev"]["pyramid"]["t"]}).'
    else:
        near = max(rows, key=lambda r: (sum(c['ok'] for c in r['checks']), r['all']['pyramid']['perMonth']))
        msg = f'No intraday version passes the rule: intraday pyramiding at ₹20,000 is done. Closest: {near["name"]} (failed: ' + ', '.join(c['label'] for c in near['checks'] if not c['ok']) + ').'
    json.dump({'table': rows, 'rule': RULE, 'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
               'gate': main.get('gate'), 'draws': sorted(got), 'period': main.get('period'), 'stocks': main.get('stocks')}, open(os.path.join(d, 'i25i.json'), 'w'))
    ml.log('intraday verdict', msg)


if __name__ == '__main__':
    what = sys.argv[2]
    if what == 'daily':
        daily(sys.argv[1])
    elif what == 'merge':
        merge(sys.argv[1])
    elif what == 'intra':
        intra_run(sys.argv[1], sys.argv[3])
    else:
        raise SystemExit(f'unknown step {what}')
