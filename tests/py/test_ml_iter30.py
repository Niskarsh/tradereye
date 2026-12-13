"""
Iteration 30: the multi-day run on iteration 23's made-up candles with a made-up MTF list: every way to hold ₹20,000 (cash
one / two / three at a time, MTF on funded stocks only, MTF 4× on all), the drop check, only cash rows can pass, and the
funded-stocks row is left out when the list is missing. Also: a stock's piece follows its own leverage.
Run: python3 tests/py/test_ml_iter30.py
"""
import json
import os
import sys
import tempfile

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
sys.path.insert(0, here)
import ml_iter30 as i30  # noqa: E402
import ml_iter23 as i23  # noqa: E402
import test_ml_iter23 as t23  # noqa: E402


def check_sizing():
    lev = np.minimum(4.0, np.array([0.0, 2.0, 5.0]))  # as mtf_leverage reads it: capped at 4
    piece, l, ok = i30.sizing('mtfE3', 3, lev)
    assert list(ok) == [False, True, True] and l[2] == 4.0 and round(piece[1]) == round(20000 * 2 / 9)
    piece, l, ok = i30.sizing('cash3', 3, None)
    assert ok.all() and (l == 1).all() and round(piece[0]) == round(20000 / 9)


def check_run(with_list):
    i23.DRAWS = 2
    with tempfile.TemporaryDirectory() as d:
        t23.world(d, True)
        if with_list:
            p = os.path.join(d, 'daily.json')
            head = json.load(open(p))
            head['mtf'] = {s: (4 if k % 2 == 0 else 0) for k, s in enumerate(head['symbols'])}
            json.dump(head, open(p, 'w'))
        i30.run(d)
        r = json.load(open(os.path.join(d, 'i30d.json')))
        modes = set(r['modes'])
        assert modes == (set(i30.MODES) if with_list else set(i30.MODES) - {'mtfE3'}), modes
        assert len(r['table']) == len(modes) * len(i30.RECIPES)
        assert all(not x['pass'] for x in r['table'] if not x['cash']), 'MTF rows are never picked'
        assert all(any('worst drop' in c['label'] for c in x['checks']) for x in r['table'])
        assert all(x['worstDrop'] >= 0 for x in r['table'])
        assert set(r['adding']) == {f'{p}·{m}' for p, _ in i30.PAIRS for m in modes}
        if with_list:
            assert r['mtfStocks'] == 30
        else:
            assert r['mtfStocks'] is None and 'could not be read' in r['verdict']['message']
        b = next(x for x in r['table'] if x['id'] == 'B2-T·cash1')
        print('B2-T cash1 dev', b['periods']['dev']['pyramid']['perTrade'], 'drop', b['worstDrop'], '|', r['verdict']['message'][:160])


if __name__ == '__main__':
    check_sizing()
    check_run(True)
    check_run(False)
    print('ok')
