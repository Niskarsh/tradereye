"""
Iteration 24 (the daily list):
  * the list's facts use only yesterday's daily candles and today's open; ranks are 1..n within each day;
  * planted: stocks that gapped up that morning give much better shorts; the list must find them (gapU high in the
    weights), and a list must beat W on the full list and the random list; without the plant, nothing passes the rule.
Run: python3 tests/py/test_ml_iter24.py
"""
import json
import os
import sys
import tempfile

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
sys.path.insert(0, here)
argv, sys.argv = sys.argv, ['x', 'none']
import test_ml_walkforward as base  # noqa: E402
sys.argv = argv
import test_ml_swing as tsw  # noqa: E402
import ml_walkforward as ml  # noqa: E402
import ml_iter24 as i24  # noqa: E402
import ml_iter22 as i22  # noqa: E402


def world(d, planted):
    base.make(d, False, 3)
    head = json.load(open(os.path.join(d, 'grid.json')))
    cols = head['cols']
    raw = np.fromfile(os.path.join(d, 'grid.bin'), dtype=np.float32).reshape(-1, head['width'])
    syms = [f'S{i}' for i in range(len(head['symbols']))]
    head['symbols'] = syms
    days = head['dates']
    dates = tsw.dates_between('2023-01-02', days[-1])
    rng = np.random.default_rng(11)
    D, S = len(dates), len(syms)
    c = 300 * np.exp(np.cumsum(rng.normal(0, 0.015, (D, S)), axis=0))
    gap = rng.normal(0, 0.01, (D, S))
    o = np.vstack([c[:1], c[:-1]]) * (1 + gap)
    h = np.maximum(o, c) * 1.005
    l = np.minimum(o, c) * 0.995
    v = np.full((D, S), 2e6)
    tsw.write(d, dates, syms, o, h, l, c, v, np.full(D, 20000.0))
    if planted:
        di = {x: i for i, x in enumerate(dates)}
        t = np.array([di[days[k]] for k in raw[:, cols.index('date')].astype(int)])
        s = raw[:, cols.index('sym')].astype(int)
        up = gap[t, s] > 0.01  # a gap up of 1%+ that morning: the short works far better
        for col in ('nbSx', 'nbS'):
            raw[:, cols.index(col)] += np.where(up, 0.7, 0.0).astype(np.float32)
        raw.tofile(os.path.join(d, 'grid.bin'))
    json.dump(head, open(os.path.join(d, 'grid.json'), 'w'))


def check(planted):
    ml.ENSEMBLE = 1
    with tempfile.TemporaryDirectory() as d:
        world(d, planted)
        i24.EXTRA.clear()
        i24.run(d, 'main')
        i24.run(d, 'seed2')
        i24.merge(d)
        r = json.load(open(os.path.join(d, 'i24.json')))
        by = {x['id']: x for x in r['table']}
        print('planted' if planted else 'noise', {k: (v['dev']['n'], v['dev']['netR']) for k, v in by.items()}, '|', r['verdict']['message'][:110])
        assert r['stocksPerDay'] and r['weights']
        if planted:
            assert r['weights'][0]['fact'] == 'gapU', r['weights'][:3]
            assert by['L5']['dev']['netR'] > by['W']['dev']['netR'] + 0.05, 'the list finds the gap-up stocks'
            assert by['L5']['dev']['netR'] > by['R10']['dev']['netR']
        else:
            assert r['verdict']['outcome'] == 'not-better', r['verdict']


if __name__ == '__main__':
    i22.EXAM_FROM, i22.SHADOW_FROM = ml.EXAM_FROM, ml.SHADOW_FROM
    i24.SIZES, i24.RANDOM_SIZE = [5, 10, 20], 10  # the made-up world has 30 stocks a day
    check(True)
    check(False)
    print('ok')
