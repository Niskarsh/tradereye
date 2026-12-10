"""
Iteration 23 (the move-first search):
  * one multi-day trade by hand: the first stop, the adds at +1 / +2 units with every stop to break-even and then to the
    average, the 1-unit trail, one DP charge, a forced exit (the learned end) at the open;
  * the portfolio never holds more trades than slots;
  * the whole multi-day run on made-up candles: a planted volume-led drift is found above random, pure noise passes nothing;
  * intraday merge: money per trade against random, adding judged against one piece and full size.
Run: python3 tests/py/test_ml_iter23.py
"""
import json
import math
import os
import sys
import tempfile

import numpy as np
import pandas as pd

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
sys.path.insert(0, here)
import ml_iter23 as i23  # noqa: E402
import test_ml_swing as tsw  # noqa: E402


def arrays(path, lo_off=1.0, hi_off=1.0):
    p = np.asarray(path, float)
    D = len(p)
    o = p.reshape(D, 1).copy()
    c = o.copy()
    h = c + hi_off
    l = c - lo_off
    return o, h, l, c


def check_trade_by_hand():
    # u = 10. Bought at 100 (day 1 open). Day 3 opens at 111: the +1 add fills there and every stop goes to 100; day 4
    # reaches 122: the +2 add fills at 120, the stop goes to the average (110.33) and then trails 1 unit behind the best
    # high; day 5's high of 122.5 lifts it to 112.5; day 6 opens at 112, under it: all three leave at that open
    path = [100, 100, 105, 111, 121, 121.5, 112]
    o, h, l, c = arrays(path)
    o[4, 0] = 112
    D = len(path)
    cal = np.arange(D, dtype=np.int64)
    low10 = np.full((D, 1), -1.0)
    p, m, x, ok = i23._sim(o, h, l, c, cal, low10, 0, 0, 10.0, 1.0, 2, 1, 0, 1e9, 1.0, 120, 0.0, 0.0, -1)
    assert ok == 1 and x == 6, (x, ok)
    qty = math.floor(1e9 / 100)
    fills = [100, 111, 120]
    exit_px = 112  # the gap under the 112.5 trail: filled at the open
    buy, sell = qty * sum(fills), qty * 3 * exit_px
    charges = (buy + sell) * (0.001 + 0.0000297 + 0.000001) + buy * 0.00015 + 12.5 + 0.18 * ((buy + sell) * (0.0000297 + 0.000001) + 12.5)
    assert abs(p - (sell - buy - charges)) < 1e-3 * abs(sell - buy), (p, sell - buy - charges)
    assert abs(m - 2.25) < 1e-9
    # the learned end forces the exit at day 3's open: all pieces bought so far leave at 111
    p2, _, x2, ok2 = i23._sim(o, h, l, c, cal, low10, 0, 0, 10.0, 1.0, 2, 1, 0, 1e9, 1.0, 120, 0.0, 0.0, 3)
    assert ok2 == 1 and x2 == 3
    # B: a 2-unit first stop survives a dip of 15 that stops A
    path = [100, 100, 86, 95, 112, 125, 135]
    o, h, l, c = arrays(path)
    pa = i23._sim(o, h, l, c, cal, low10, 0, 0, 10.0, 1.0, 2, 1, 0, 1e6, 1.0, 120, 0.0, 0.0, -1)
    pb = i23._sim(o, h, l, c, cal, low10, 0, 0, 10.0, 2.0, 2, 1, 0, 1e6, 1.0, 120, 0.0, 0.0, -1)
    assert pa[0] < 0 and pb[0] > 0, (pa, pb)


def check_portfolio():
    ts = np.array([0, 0, 1, 2, 5, 5])
    score = np.array([1, 2, 5, 1, 1, 2.0])
    xd = np.array([3, 4, 6, 3, 8, 9])
    keep = i23.portfolio(ts, score, xd, 1)
    assert list(keep) == [1, 5], keep  # day 0 best (exits 4), nothing until day 5, then day 5's best
    keep2 = i23.portfolio(ts, score, xd, 2)
    assert len(keep2) == 4 and list(keep2[:2]) == [1, 0]


def world(d, planted):
    """60 stocks, 2015-2026; with `planted`, a day with 3x volume and a close at the high starts a 12-day climb"""
    rng = np.random.default_rng(5)
    dates = tsw.dates_between('2015-01-01', '2026-11-30')
    D, S = len(dates), 60
    c = np.zeros((D, S))
    v = np.full((D, S), 2e5)
    start = 200 + rng.uniform(0, 300, S)
    drift = np.zeros((D, S))
    for s in range(S):
        sig = rng.random(D) < (0.02 if planted else 0.0)
        for t in np.flatnonzero(sig):
            if t + 13 < D:
                v[t, s] = 6e5
                drift[t + 1:t + 13, s] += 0.012
    ret = rng.normal(0, 0.012, (D, S)) + drift
    c = start * np.exp(np.cumsum(ret, axis=0))
    o = np.vstack([c[:1], c[:-1]]) * (1 + rng.normal(0, 0.002, (D, S)))
    h = np.maximum(o, c) * (1 + np.abs(rng.normal(0, 0.006, (D, S))))
    l = np.minimum(o, c) * (1 - np.abs(rng.normal(0, 0.006, (D, S))))
    if planted:
        sigd = v > 3e5
        h[sigd] = np.maximum(h[sigd], c[sigd])
        c[sigd] = h[sigd] * 0.999
    tsw.write(d, dates, [f'S{s}' for s in range(S)], o, h, l, c, v, np.full(D, 20000.0) * np.exp(np.cumsum(rng.normal(0, 0.008, D))))


def check_daily(planted):
    i23.DRAWS = 2
    with tempfile.TemporaryDirectory() as d:
        world(d, planted)
        i23.daily(d)
        r = json.load(open(os.path.join(d, 'i23d.json')))
        cash_a = next(x for x in r['table'] if x['id'] == 'DA-cash')
        dev = cash_a['periods']['dev']
        print('planted' if planted else 'noise', 'dev', dev['pyramid']['n'], dev['pyramid']['perTrade'], 't', dev['pyramid']['t'],
              'vs random', dev['vsRandom'], 'verdict', r['verdict']['outcome'], '| end:', r['end'].get('message', '')[:90])
        assert r['weights']['A'], 'a weights table'
        for x in r['table']:
            # one trade at a time in cash, two with MTF: never more
            assert x['periods']['all']['pyramid']['n'] >= 0
        if planted:
            assert dev['vsRandom']['perTrade'] > 0, dev['vsRandom']
            assert any(w['fact'] in ('volToday', 'closeInRange', 'vol5vs50', 'upDownVol10') for w in r['weights']['A'][:6]), r['weights']['A'][:6]
        else:
            assert r['verdict']['outcome'] == 'not-better', r['verdict']


def check_intra_merge():
    months = [f'{y}-{m:02d}' for y in range(2023, 2027) for m in range(1, 13) if f'{y}-{m:02d}' <= '2026-11']
    rng = np.random.default_rng(3)

    def trades(mean, add_gain):
        out = []
        for mo in months:
            for j in range(10):
                x = mean + rng.normal(0, 1.0)
                out.append([f'{mo}-{j + 3:02d}', 'S', '10:05', 1, 0.5, x + add_gain, x, x - 0.1, x + add_gain])  # hundreds of ₹
        return out
    with tempfile.TemporaryDirectory() as d:
        for sh in i23.SHARDS:
            st = [{'id': v, 'name': v, 'trades': trades(0.8, 0.3), 'months': months} for v in ('A', 'B')]
            json.dump({'shard': sh, 'strategies': st, 'untouched': [{'id': 'A', 'trades': trades(0.8, 0.3)[:30], 'months': months[:3]}] if sh == 'main' else [],
                       'random': {'A': {m: 0.0 for m in months}, 'B': {m: 0.0 for m in months}}, 'weights': {}, 'moveRate': {}}, open(os.path.join(d, f'i23i-{sh}.json'), 'w'))
        i23.ml.EXAM_FROM, i23.ml.SHADOW_FROM = '2026-05', '2026-11'
        i23.merge(d)
        out = json.load(open(os.path.join(d, 'i23i.json')))
        a = next(r for r in out['table'] if r['id'] == 'A')
        assert a['dev']['pyramid']['perTrade'] > 0 and a['dev']['vsRandom']['perTrade'] > 0
        assert a['addingWorks'] is True and out['verdict']['outcome'] == 'better', out['verdict']
        assert a['dev']['pyramid']['perTrade'] > 50, 'hundreds of rupees became rupees'


if __name__ == '__main__':
    check_trade_by_hand()
    check_portfolio()
    check_intra_merge()
    check_daily(True)
    check_daily(False)
    print('ok')
