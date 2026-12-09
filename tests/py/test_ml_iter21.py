"""
Iteration 21 (iteration 10 with the entry moved up by the charges):
  * configure runs Algo Live's strategy only, unchanged;
  * merge looks every signal up in entry.bin, counts an unfilled order as 0R (still a signal), and judges R a month;
  * the missed-vs-filled check sees planted "the missed orders were the winners";
  * a version that fills everything better passes, one that loses the winners fails.
Run: python3 tests/py/test_ml_iter21.py
"""
import json
import os
import sys
import tempfile

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
import ml_walkforward as ml  # noqa: E402
import ml_iter21 as i21  # noqa: E402

COLS = ['sym', 'date', 'slot', 'cTicks', 'ctrl'] + i21.VARIANTS


def check_configure():
    keep = (ml.STRATEGIES, ml.ITERATION, ml.UNTOUCHED, ml.LOCKED)
    try:
        i21.configure('main')
        assert [s['id'] for s in ml.STRATEGIES] == ['N1055'] and ml.LOCKED == 'N1055' and ml.UNTOUCHED == ['N1055']
        for k, v in ml._REAL.items():
            assert ml.STRATEGIES[0][k] == v, k
        assert ml.ITERATION == 21
    finally:
        ml.STRATEGIES, ml.ITERATION, ml.UNTOUCHED, ml.LOCKED = keep


def world(d, plant):
    """4 signals a month, Nov 2022 - Oct 2026 (decide, exam) plus untouched months in 2022. Iteration 10 wins +1R on even signals
    and loses -1R on odd ones. plant(i, win) -> a version's result (NaN = never filled)."""
    syms, dates, recs, trades, months = ['AAA'], [], [], [], []
    months_dev = [f'{y}-{m:02d}' for y in range(2022, 2027) for m in range(1, 13) if '2022-10' <= f'{y}-{m:02d}' <= '2026-10']
    untouched = ['2022-06', '2022-07', '2022-08', '2022-09']
    utr = []
    i = 0
    for mo in untouched + months_dev:
        for j in range(4):
            day = f'{mo}-{j + 3:02d}'
            dates.append(day)
            win = i % 2 == 0
            ctrl = 1.0 if win else -1.0
            vals = [plant(i, win) for _ in i21.VARIANTS]
            recs.append([0, len(dates) - 1, 30, 6, ctrl] + vals)
            t = [day, 'AAA', '09:45', -1, 0.5, ctrl, ctrl, ctrl, ctrl]
            (utr if mo in untouched else trades).append(t)
            i += 1
        if mo not in untouched:
            months.append(mo)
    np.asarray(recs, dtype=np.float32).tofile(os.path.join(d, 'entry.bin'))
    json.dump({'v': 1, 'cols': COLS, 'width': len(COLS), 'rows': len(recs), 'symbols': syms, 'dates': dates}, open(os.path.join(d, 'entry.json'), 'w'))
    for sh in i21.SHARDS:
        json.dump({'shard': sh, 'trades': trades, 'months': months, 'untouched': [{'id': 'N1055', 'trades': utr, 'months': untouched}] if sh == 'main' else []},
                  open(os.path.join(d, f'i21-{sh}.json'), 'w'))


def check_merge_better():
    with tempfile.TemporaryDirectory() as d:
        world(d, lambda i, win: (1.2 if win else -0.9))  # every order fills, every trade 0.1-0.2R better
        i21.merge(d)
        out = json.load(open(os.path.join(d, 'i21.json')))
        by = {r['id']: r for r in out['table']}
        assert out['check']['simSame'] == out['check']['signals'] and out['check']['missing'] == 0
        assert by['C20']['all']['fillRate'] == 1.0 and by['C20']['all']['rMonth'] > by['N1055']['all']['rMonth']
        assert out['verdict']['outcome'] == 'better', out['verdict']
        assert 'every signal filled' in out['selection']['message'], out['selection']['message']


def check_merge_loses_winners():
    with tempfile.TemporaryDirectory() as d:
        # the winners run straight away (never fill); the losers tick up first and fill a little higher
        world(d, lambda i, win: (float('nan') if win else -0.9))
        i21.merge(d)
        out = json.load(open(os.path.join(d, 'i21.json')))
        by = {r['id']: r for r in out['table']}
        c = by['C20']['all']
        assert c['fillRate'] == 0.5 and c['fills'] == c['signals'] // 2 and c['missed'] == c['signals'] // 2
        assert c['rFill'] < 0 and c['rMonth'] < by['N1055']['all']['rMonth']
        assert c['missedCtrl'] == 1.0 and c['filledCtrl'] == -1.0
        assert out['verdict']['outcome'] == 'not-better'
        assert 'are the better trades' in out['selection']['message'], out['selection']['message']
        # an unfilled order is a signal with 0R: the months still count
        assert c['months'] == by['N1055']['all']['months']


def check_walkforward():
    """(slow) one real walk-forward on test_ml_walkforward's small world: Algo Live's trades come out, at most 2 a day"""
    sys.argv, keep = ['x', 'none'], sys.argv
    sys.path.insert(0, here)
    import test_ml_walkforward as base
    sys.argv = keep
    with tempfile.TemporaryDirectory() as d:
        base.make(d, True, 3)
        i21.run(d, 'main')
        r = json.load(open(os.path.join(d, 'i21-main.json')))
        per_day = {}
        for t in r['trades']:
            per_day[t[0]] = per_day.get(t[0], 0) + 1
        assert r['trades'] and max(per_day.values()) <= 2 and r['months']
    print('walk-forward:', len(r['trades']), 'trades ok')


if __name__ == '__main__':
    check_configure()
    check_merge_better()
    check_merge_loses_winners()
    if 'all' in sys.argv:
        check_walkforward()
    print('ok')
