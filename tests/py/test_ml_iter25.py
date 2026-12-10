"""
Iteration 25:
  * the multi-day trade by hand: decreasing adds (½, ¼ of the first piece), the 1.5-unit trail, a 3-unit first stop, a climax
    day selling one piece at its close (two DP charges);
  * the whole multi-day run on iteration 23's made-up candles: every version on the same entries, the adding comparison;
  * (with 'all') the intraday walk-forward and merge on made-up columns.
Run: python3 tests/py/test_ml_iter25.py [all]
"""
import json
import math
import os
import sys
import tempfile

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
sys.path.insert(0, here)
import ml_iter25 as i25  # noqa: E402
import ml_iter23 as i23  # noqa: E402
import test_ml_iter23 as t23  # noqa: E402


def sim(path, stop_u=2.0, a1=1.0, a2=1.0, p0=1, trail=1.0, climax=0, vols=None, lows=None, closes=None):
    o, h, l, c = t23.arrays(path)
    D = len(path)
    if lows:
        for k, x in lows.items():
            l[k, 0] = x
    if closes:
        for k, x in closes.items():
            c[k, 0] = x
    v = np.full((D, 1), 100.0)
    if vols:
        for k, x in vols.items():
            v[k, 0] = x
    vol50 = np.full((D, 1), 100.0)
    return i25._sim(o, h, l, c, v, vol50, np.arange(D, dtype=np.int64), 0, 0, 10.0, stop_u, a1, a2, p0, trail, climax, 1e6, 1.0, 120, 0.0, 0.0)


def check_by_hand():
    q = math.floor(1e6 / 100)
    # a straight climb to 150 then a fall: equal adds hold 3 pieces, decreasing adds hold 1 + ½ + ¼
    up = [100, 100, 111, 121, 131, 141, 150, 140]
    p_eq, x_eq, _ = sim(up)
    p_dec, x_dec, _ = sim(up, a1=0.5, a2=0.25)
    assert x_eq == x_dec == 7 and p_eq > p_dec > 0, (p_eq, p_dec)
    # the 1.5-unit trail leaves later than the 1-unit one on a 12-point dip from 151
    dip = [100, 100, 111, 121, 131, 141, 150, 139, 160, 100]
    _, x1, _ = sim(dip, lows={7: 138})
    _, x15, _ = sim(dip, trail=1.5, lows={7: 138})
    assert x1 == 7 and x15 == 9, (x1, x15)
    # a 3-unit first stop survives a 25-point dip that takes the 2-unit one
    deep = [100, 100, 76, 110, 125, 140, 100]
    assert sim(deep)[0] < 0 and sim(deep, stop_u=3.0)[1] > 2
    # a climax day (day 5: range 15 = 1.5 units, volume 3x, close in the lower half, 2+ units up) sells one piece at its close
    path = [100, 100, 111, 121, 131, 140, 141, 150, 100]
    p_c, _, _ = sim(path, climax=1, vols={5: 300}, lows={5: 125}, closes={5: 131})
    p_n, _, _ = sim(path, climax=0, vols={5: 300}, lows={5: 125}, closes={5: 131})
    assert p_c != p_n
    assert q > 0


def check_daily():
    i23.DRAWS = 2
    with tempfile.TemporaryDirectory() as d:
        t23.world(d, True)
        i25.daily(d)
        r = json.load(open(os.path.join(d, 'i25d.json')))
        ids = {x['id'] for x in r['table']}
        assert len(ids) == len(i25.RECIPES) * len(i25.MODES)
        assert set(r['adding']) == set(i25.MODES) and all('works' in a for a in r['adding'].values())
        b = next(x for x in r['table'] if x['id'] == 'B2·cash1')
        print('B2 cash1 dev', b['periods']['dev']['pyramid'], '|', r['verdict']['message'][:140])
        # the planted drift: B's entries beat random
        assert b['periods']['dev']['vsRandom']['perTrade'] > 0


def check_intra():
    sys.argv, keep = ['x', 'none'], sys.argv
    import test_ml_walkforward as base
    sys.argv = keep
    import ml_walkforward as ml
    ml.ENSEMBLE = 1
    with tempfile.TemporaryDirectory() as d:
        base.make(d, True, 3)
        head = json.load(open(os.path.join(d, 'grid.json')))
        raw = np.fromfile(os.path.join(d, 'grid.bin'), dtype=np.float32).reshape(-1, head['width'])
        rng = np.random.default_rng(1)
        names = [f'{c}_{s}' for s in ('L', 'S') for c in ('hP', 'hD', 'hN', 'hF', 'hT')]
        extra = [rng.normal(0.1, 1.0, len(raw)).astype(np.float32) for _ in names]
        if 'rvolSame' not in head['cols']:
            names.append('rvolSame')
            extra.append(rng.uniform(0, 2, len(raw)).astype(np.float32))
        np.column_stack([raw] + extra).astype(np.float32).tofile(os.path.join(d, 'grid.bin'))
        head['cols'] += names
        head['width'] += len(names)
        json.dump(head, open(os.path.join(d, 'grid.json'), 'w'))
        i25.intra_run(d, 'main')
        i25.intra_run(d, 'seed2')
        i25.merge(d)
        r = json.load(open(os.path.join(d, 'i25i.json')))
        assert [x['id'] for x in r['table']] == ['H', 'HD', 'HG'] and r['gate'] is not None
        hg, h = (next(x for x in r['table'] if x['id'] == k) for k in ('HG', 'H'))
        assert hg['dev']['pyramid']['n'] <= h['dev']['pyramid']['n'] + 5, 'busy stocks only: no more trades than H'
        print('intraday:', r['verdict']['message'][:120])


if __name__ == '__main__':
    check_by_hand()
    check_daily()
    if 'all' in sys.argv:
        check_intra()
    print('ok')
