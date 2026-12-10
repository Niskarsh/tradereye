"""
Iteration 26 (refining W on the daily list):
  * the second-slot rule: the first trade any listed stock, the second only a top-20 one, still first come first served;
  * sizing: rank steps as fixed, signal thirds cut only on earlier months, streak halving only from earlier days' trades;
  * the target versions trade C's signals on the 2R / 3R columns;
  * end to end on a made-up world: both lists, every version, the rule (nothing can pass with only 2 draws).
Run: python3 tests/py/test_ml_iter26.py
"""
import json
import os
import sys
import tempfile

import numpy as np
import pandas as pd

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
sys.path.insert(0, here)
argv, sys.argv = sys.argv, ['x', 'none']
import test_ml_walkforward as base  # noqa: E402,F401
sys.argv = argv
import ml_walkforward as ml  # noqa: E402
import ml_iter22 as i22  # noqa: E402
import ml_iter26 as i26  # noqa: E402
import test_ml_iter24 as t24  # noqa: E402


def test_slot2():
    ml.MAX_PER_DAY, ml.MAX_PER_SIDE = 2, 2
    st = {**ml._REAL, 'listTop': 50, 'listCol': 'listRank', 'slot2Top': 20}
    rows = []
    # day 1: rank 40 at 09:35, rank 35 at 09:45, rank 5 at 09:55 -> 40 then 5 (35 is not top 20)
    for sym, slot, rank in ((1, 20, 40), (2, 21, 35), (3, 22, 5)):
        rows.append({'day': '2025-01-02', 'sym': sym, 'slot': slot, 'listRank': rank})
    # day 2: rank 3 first, then rank 10 -> both
    for sym, slot, rank in ((1, 20, 3), (2, 21, 10), (3, 22, 1)):
        rows.append({'day': '2025-01-03', 'sym': sym, 'slot': slot, 'listRank': rank})
    part = pd.DataFrame(rows)
    for c in ('wbL', 'nbSx', 'wbLg', 'nbSg', 'wbL1', 'nbS1', 'wbL3', 'nbS3'):
        part[c] = 0.1
    pl = np.full(len(part), -np.inf)
    ps = np.full(len(part), 1.0)
    tr = i26.pick_dir(part, pl, ps, 0.5, st)
    got = {d: list(g['sym']) for d, g in tr.groupby('day')}
    assert got == {'2025-01-02': [1, 3], '2025-01-03': [1, 2]}, got
    plain = i26.pick_dir(part, pl, ps, 0.5, {k: v for k, v in st.items() if k != 'slot2Top'})
    assert {d: list(g['sym']) for d, g in plain.groupby('day')} == {'2025-01-02': [1, 2], '2025-01-03': [1, 2]}


def test_sizes():
    r = np.array([1, 10, 11, 30, 31, 50])
    assert list(i26.rank_size(r, i26.RANK_STEPS['A'])) == [1, 1, 1, 1, 0.75, 0.75]
    assert list(i26.rank_size(r, i26.RANK_STEPS['B'])) == [1.5, 1.5, 1, 1, 0.75, 0.75]
    assert max(i26.RANK_STEPS['A'][0][1], *i26.SIGNAL_STEPS['A']) == 1.0, 'A never above ₹300'
    # signal thirds: month 1 has no earlier trades (1x); month 2 cut on month 1 only
    m1 = [('2025-01-%02d' % (i + 1), 1.0 + i / 100) for i in range(30)]
    m2 = [('2025-02-03', 1.0), ('2025-02-04', 1.15), ('2025-02-05', 9.0)]
    df = pd.DataFrame([{'day': d, 'time': '09:35', 'pred': p, 'bar': 1.0, 'net0': 0.1, 'net': 0.1} for d, p in m1 + m2])
    df['month'] = df['day'].str.slice(0, 7)
    s = i26.signal_size(df, i26.SIGNAL_STEPS['B'])
    assert (s[:30] == 1).all() and list(s[30:]) == [0.75, 1.0, 1.5], s[30:]
    # streaks: only earlier days count; a loss today does not shrink today's other trade
    df = pd.DataFrame({'day': ['d1', 'd1', 'd2', 'd3'], 'time': ['09:35'] * 4, 'net0': [-1.0, -1.0, 0.5, 0.2]})
    assert list(i26.streak_size(df, 2)) == [1, 1, 0.5, 0.5]
    assert list(i26.streak_size(df, 3)) == [1, 1, 1, 0.5]  # day 2 has only 2 earlier trades; day 3 sees -1.5 over 3


def add_targets(d):
    """the dataset job's 2R / 3R columns (lib/ml/grid.ts extraTargets): here a made-up version of nbSx"""
    head = json.load(open(os.path.join(d, 'grid.json')))
    raw = np.fromfile(os.path.join(d, 'grid.bin'), dtype=np.float32).reshape(-1, head['width'])
    x = raw[:, head['cols'].index('nbSx')]
    raw = np.hstack([raw, np.stack([np.where(x > 0, 2 * x, x), np.where(x > 0, 3 * x, x) - 0.05], axis=1)]).astype(np.float32)
    head['cols'] = head['cols'] + ['nbSx2', 'nbSx3']
    head['width'] = raw.shape[1]
    raw.tofile(os.path.join(d, 'grid.bin'))
    json.dump(head, open(os.path.join(d, 'grid.json'), 'w'))


def end_to_end():
    ml.ENSEMBLE = 1
    with tempfile.TemporaryDirectory() as d:
        t24.world(d, True)  # gap-up shorts pay: there are trades to size
        add_targets(d)
        i26.EXTRA.clear()
        i26.run(d, 'main')
        i26.run(d, 'seed2')
        i26.merge(d)
        r = json.load(open(os.path.join(d, 'i26.json')))
        by = {x['id']: x for x in r['table']}
        print({k: (v['dev']['n'], v['all']['n'], v['dev']['rMonth'], v.get('size', {}).get('mean')) for k, v in by.items()}, '|', r['verdict']['message'][:120])
        for k in ['C', 'W', 'R50', 'SC', 'SR', 'TP2', 'TP3', 'T20', 'T10', 'T5']:
            assert k in by, k
        b = r['stages']['base']
        assert sum(1 for k in by if k.startswith(f'{b}-')) == 6
        assert by['C']['dev']['n'] > 0 and by['R50']['dev']['n'] > 0
        assert by['TP2']['dev']['n'] > 0 and by['TP2']['dev']['rMonth'] != by['C']['dev']['rMonth']  # traded on nbSx2
        assert r['verdict']['outcome'] == 'not-better', r['verdict']  # 4 of 2 draws can never pass
        assert all(set(v['draws']) == {'main', 'seed2'} for v in r['table'])
        # A never above ₹300
        assert by[f'{b}-rankA']['size']['max'] <= 1.0 and by[f'{b}-bothA']['size']['max'] <= 1.0


if __name__ == '__main__':
    i22.EXAM_FROM, i22.SHADOW_FROM = ml.EXAM_FROM, ml.SHADOW_FROM
    i26.LIST_SIZE, i26.SLOT2_TOP = 10, 5  # the made-up world has 30 stocks a day
    i26.RANK_STEPS = {'A': [(6, 1.0), (10, 0.75)], 'B': [(2, 1.5), (6, 1.0), (10, 0.75)]}
    test_slot2()
    i26.RANK_STEPS = {'A': [(30, 1.0), (50, 0.75)], 'B': [(10, 1.5), (30, 1.0), (50, 0.75)]}
    test_sizes()
    i26.RANK_STEPS = {'A': [(6, 1.0), (10, 0.75)], 'B': [(2, 1.5), (6, 1.0), (10, 0.75)]}
    end_to_end()
    print('ok')
