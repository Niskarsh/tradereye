"""
Algo Lab iteration 30: confirm iteration 25's multi-day pass, first without any loan.

    python scripts/ml_iter30.py <dir>        writes <dir>/i30d.json

Iteration 25 found that giving B's trades more room (a 1.5-unit trail, or a 3-unit first stop) passed at ₹20,000 with MTF
4×, three at a time, and that adding never beat buying full size at once. Nik will not borrow to trade, so the question is
asked first in cash, and MTF is only kept as a comparison:
  cash1 / cash2 / cash3   ₹20,000 cash, one / two / three trades at a time (pieces of ₹6,600 / ₹3,300 / ₹2,200)
  mtfE3                   MTF only on stocks Dhan funds today (daily.json "mtf": its MTF_LEVERAGE, capped at 4×), three at a time
  mtf3                    iteration 25's MTF 4× on every stock (the number to reproduce)
Versions (the same entries as iteration 25: one start model on B's money, cash, one at a time):
  B2 (iteration 23's B, the control), B2-T (1.5-unit trail), B2-FT (full size at once, 1.5-unit trail: are the adds needed?),
  B3 (3-unit first stop), B3-T (3-unit stop, 1.5-unit trail), B3-FT (3-unit stop, full size, 1.5-unit trail).
Rule fixed before the run: iteration 23's five checks, plus the worst drop over all months at most ₹6,000 (30% of ₹20,000).
The verdict counts cash only; MTF rows are shown, never picked.
"""
import json
import math
import os
import sys
import time

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(__file__))
import ml_iter23 as i23  # noqa: E402
import ml_iter25 as i25  # noqa: E402
from ml_iter23 import njit, money_stats, checks_for  # noqa: E402

ITERATION = 30
SHARDS = i23.SHARDS
CAPITAL = 20_000.0
MAX_DROP = 6_000.0
SLIP, MAX_HOLD, MTF_DAY = i23.SLIP, i23.MAX_HOLD, i23.MTF_DAY
MODES = {
    'cash1': {'name': '₹20,000 cash, one trade at a time (pieces of ₹6,600)', 'slots': 1, 'cash': True, 'mtf': None},
    'cash2': {'name': '₹20,000 cash, two at a time (pieces of ₹3,300)', 'slots': 2, 'cash': True, 'mtf': None},
    'cash3': {'name': '₹20,000 cash, three at a time (pieces of ₹2,200)', 'slots': 3, 'cash': True, 'mtf': None},
    'mtfE3': {'name': 'MTF, only stocks Dhan funds (their own leverage, up to 4×), three at a time', 'slots': 3, 'cash': False, 'mtf': 'eligible'},
    'mtf3': {'name': 'MTF 4× on every stock, three at a time (iteration 25)', 'slots': 3, 'cash': False, 'mtf': 'all'},
}
#            stop  add1  add2  pieces0 trail
RECIPES = {
    'B2': (2.0, 1.0, 1.0, 1, 1.0),
    'B2-T': (2.0, 1.0, 1.0, 1, 1.5),
    'B2-FT': (2.0, 0.0, 0.0, 3, 1.5),
    'B3': (3.0, 1.0, 1.0, 1, 1.0),
    'B3-T': (3.0, 1.0, 1.0, 1, 1.5),
    'B3-FT': (3.0, 0.0, 0.0, 3, 1.5),
}
NAMES = {'B2': 'B as in iteration 23 (2-unit stop, 2 adds, 1-unit trail)', 'B2-T': 'Trail 1.5 units (iteration 25\'s pass)',
         'B2-FT': 'Full size at once, trail 1.5 units', 'B3': 'First stop 3 units (iteration 25\'s other pass)',
         'B3-T': 'First stop 3 units, trail 1.5 units', 'B3-FT': 'First stop 3 units, full size at once, trail 1.5 units'}
PAIRS = [('B2-T', 'B2-FT'), ('B3-T', 'B3-FT')]
CHANGES = [
    'Confirms iteration 25\'s multi-day pass (B with more room) without a loan: ₹20,000 cash one, two or three trades at a time. MTF kept only as a comparison (on the stocks Dhan really funds, at their own leverage; and iteration 25\'s 4× on every stock) and never picked.',
    'Same entries as iteration 25. Versions: B (control), a 1.5-unit trail, the same with full size at once (are the adds needed?), a 3-unit first stop, and both together, with and without adds.',
    'Rule fixed before the run: iteration 23\'s five checks, plus the worst drop over all months at most ₹6,000 (30% of ₹20,000). Only cash rows can pass.',
]


def mtf_leverage(d, symbols):
    """per stock: Dhan's MTF leverage today (0 = not funded), capped at 4; None when the data job could not read the list"""
    head = json.load(open(os.path.join(d, 'daily.json')))
    m = head.get('mtf')
    if not isinstance(m, dict) or not m:
        return None
    return np.array([min(4.0, float(m.get(s) or 0.0)) for s in symbols])


def sizing(mode, S, lev_all):
    """(piece ₹, leverage, allowed) per stock for a way to hold ₹20,000: three pieces make a full trade"""
    mm = MODES[mode]
    if mm['mtf'] is None:
        lev = np.ones(S)
        ok = np.ones(S, dtype=bool)
    elif mm['mtf'] == 'all':
        lev = np.full(S, 4.0)
        ok = np.ones(S, dtype=bool)
    else:
        lev = np.where(lev_all >= 1.0, lev_all, 1.0)
        ok = lev_all > 1.0
    piece = CAPITAL * lev / (mm['slots'] * 3)
    return np.ascontiguousarray(piece), np.ascontiguousarray(lev), ok


@njit(cache=True)
def _sim_sized(o, h, l, c, v, vol50, cal, adr, ts, ss, stop_u, a1, a2, pieces0, trail_u, piece, lev, max_hold, slip, mtf_day):
    nn = ts.shape[0]
    pnl = np.zeros(nn)
    xd = np.zeros(nn, dtype=np.int64)
    ok = np.zeros(nn, dtype=np.int64)
    for i in range(nn):
        s = ss[i]
        p, x, k = i25._sim(o, h, l, c, v, vol50, cal, ts[i], s, adr[ts[i], s], stop_u, a1, a2, pieces0, trail_u, 0, piece[s], lev[s], max_hold, slip, mtf_day)
        pnl[i], xd[i], ok[i] = p, x, k
    return pnl, xd, ok


def worst_drop(x):
    eq = np.concatenate([[0.0], np.cumsum(np.asarray(x, float))])
    return float((np.maximum.accumulate(eq) - eq).max()) if len(x) else 0.0


def run(d, out='i30d.json'):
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
    lev_all = mtf_leverage(d, dt.symbols)
    modes = [m for m in MODES if MODES[m]['mtf'] != 'eligible' or lev_all is not None]
    log('candidates', len(ts), 'MTF-funded stocks', None if lev_all is None else int((lev_all > 1).sum()))
    X = i23.daily_features(dt, ind, res, ts, ss)
    Xv = X.values.astype(np.float32)
    ts64, ss64 = ts.astype(np.int64), ss.astype(np.int64)
    lab, allowed = {}, {}
    for mode in modes:
        piece, lev, ok_s = sizing(mode, dt.S, lev_all)
        allowed[mode] = ok_s[ss]
        for k, (stop_u, a1, a2, p0, tr) in RECIPES.items():
            pnl, xd, ok = _sim_sized(o, h, l, c, v, vol50, cal, adr, ts64, ss64, stop_u, a1, a2, p0, tr, piece, lev, MAX_HOLD, SLIP, MTF_DAY)
            lab[(mode, k)] = (np.where(ok == 1, pnl, np.nan), xd)
    log('labels done', round(time.time() - t0), 's')
    um = sorted(set(dt.months))
    month_start = {}
    for i, m in enumerate(dt.months):
        month_start.setdefault(m, i)
    # iteration 25's start model: B's money, cash, one at a time (the entries every version shares)
    y, ends = lab[('cash1', 'B2')]
    preds = [i23.walk_predict(months, Xv, y, ends, month_start, i23.SEED + 100 * k) for k in range(i23.DRAWS)]
    rng = np.random.default_rng(i23.SEED)
    rows, details = [], {}
    for mode in modes:
        mm = MODES[mode]
        al = allowed[mode]
        for vid in RECIPES:
            yv, xv = lab[(mode, vid)]
            takes = []
            for pred in preds:
                bars = i23.bars_by_month(months, pred, y, um)
                thr = np.array([bars.get(m, np.inf) for m in months])
                cand = np.flatnonzero(np.isfinite(pred) & (pred >= thr) & al)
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
                    pool_ = np.flatnonzero((months == m) & al)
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
                sel = np.array([i23.daily_period(m) == 'dev' for m in months[tk]], dtype=bool)
                xx = np.nan_to_num(yv[tk][sel], nan=0.0)
                draws[SHARDS[k]] = round(float(xx.mean()), 1) if len(xx) else 0.0
            drop = round(worst_drop(np.nan_to_num(yv[take], nan=0.0)))
            checks = checks_for(per['dev'], per['exam'], per['untouched']['pyramid'], sum(1 for x in draws.values() if x > 0), len(draws))
            checks.append({'label': f'worst drop over all months at most ₹{MAX_DROP:,.0f} (30% of ₹20,000)', 'ok': drop <= MAX_DROP})
            rid = f'{vid}·{mode}'
            rows.append({'id': rid, 'version': vid, 'mode': mode, 'name': f'{NAMES[vid]} · {mm["name"]}', 'periods': per, 'draws': draws,
                         'checks': checks, 'pass': mm['cash'] and all(x['ok'] for x in checks), 'holdDays': round(float(np.mean(xv[take] - ts[take])), 1) if len(take) else 0,
                         'worstDrop': drop, 'worstDropPct': round(100 * drop / CAPITAL, 1), 'cash': mm['cash']})
            if vid in ('B2-T', 'B3-T', 'B2-FT'):
                details[rid] = [[str(dt.dates[ts[i]]), dt.symbols[ss[i]], round(float(np.nan_to_num(yv[i]))), int(xv[i] - ts[i])] for i in take[-25:]]
            log(rid, per['dev']['pyramid'], 'drop', drop, 'pass' if rows[-1]['pass'] else '')
    by = {r['id']: r for r in rows}
    # are the adds needed? (each "room" version against the same thing bought full size at once)
    adding = {}
    for mode in modes:
        for pyr, full in PAIRS:
            a, b = by[f'{pyr}·{mode}'], by[f'{full}·{mode}']
            row = {p: {'pyramid': a['periods'][p]['pyramid']['perMonth'], 'fullSize': b['periods'][p]['pyramid']['perMonth']} for p in ('dev', 'exam', 'untouched')}
            row['addsNeeded'] = all(row[p]['pyramid'] > row[p]['fullSize'] for p in ('dev', 'exam'))
            adding[f'{pyr}·{mode}'] = row
    passed = [r for r in rows if r['pass']]
    best = max(passed, key=lambda r: r['periods']['all']['pyramid']['perMonth']) if passed else None
    if best:
        msg = f'Without a loan: {best["name"]} passes: about ₹{best["periods"]["all"]["pyramid"]["perMonth"]:,} a month (₹{best["periods"]["dev"]["pyramid"]["perTrade"]:,} a trade, t {best["periods"]["dev"]["pyramid"]["t"]} on the decide months), worst drop ₹{best["worstDrop"]:,}.'
    else:
        cands = [r for r in rows if r['cash']]
        near = max(cands, key=lambda r: (sum(x['ok'] for x in r['checks']), r['periods']['all']['pyramid']['perMonth']))
        msg = f'Without a loan, no version passes. Closest: {near["name"]} (failed: ' + ', '.join(x['label'] for x in near['checks'] if not x['ok']) + ').'
    mt = [r for r in rows if not r['cash'] and all(x['ok'] for x in r['checks'])]
    msg += (' With MTF (comparison only), the rule is met by: ' + ', '.join(r['id'] for r in mt) + '.') if mt else ' With MTF (comparison only), nothing meets the rule.'
    if lev_all is None:
        msg += ' Dhan\'s MTF list could not be read, so the funded-stocks row is missing.'
    needed = [k for k, a in adding.items() if a['addsNeeded']]
    msg += f' Adds beat full size at once on the decide and exam months in: {", ".join(needed) if needed else "none"}.'
    log('verdict', msg)
    json.dump({'table': rows, 'rule': {**i23.RULE, 'maxDrop': MAX_DROP}, 'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
               'adding': adding, 'details': details, 'modes': {k: MODES[k]['name'] for k in modes}, 'versions': NAMES,
               'mtfStocks': None if lev_all is None else int((lev_all > 1).sum()),
               'periods': {k: f'{a} to {b}' for k, (a, b) in i23.DAILY_PERIODS.items()}, 'candidates': int(len(ts)),
               'period': {'from': str(dt.dates[0]), 'to': str(dt.dates[-1])}, 'stocks': int(dt.S)}, open(os.path.join(d, out), 'w'))


if __name__ == '__main__':
    run(sys.argv[1])
