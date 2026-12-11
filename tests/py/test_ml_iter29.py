"""
Iteration 29 (the order inside a close: prediction, list rank, blend) on a made-up iteration 26 dataset: each cap trades at most that many a day, a higher
the order inside a close changes which trades are taken (the control none), and the rule is applied (nothing can pass with only 2 draws).
Run: python3 tests/py/test_ml_iter28.py
"""
import json
import os
import sys
import tempfile

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
sys.path.insert(0, here)
argv, sys.argv = sys.argv, ['x', 'none']
import test_ml_walkforward as base  # noqa: E402,F401
sys.argv = argv
import ml_walkforward as ml  # noqa: E402
import ml_iter22 as i22  # noqa: E402
import ml_iter26 as i26  # noqa: E402
import ml_iter29 as i29  # noqa: E402
import test_ml_iter24 as t24  # noqa: E402
import test_ml_iter26 as t26  # noqa: E402

def test_order():
    import numpy as np
    import pandas as pd
    ml.MAX_PER_DAY = ml.MAX_PER_SIDE = 4
    st = {**ml._REAL, 'listCol': 'listRank', 'cap': 2}
    # one close, 4 candidates above the bar: predictions .30 .20 .10 .05, list ranks 2 40 1 30
    part = pd.DataFrame([{'day': 'd', 'sym': s, 'slot': 20, 'listRank': lr} for s, lr in enumerate([2, 40, 1, 30])])
    for c in ('wbL', 'nbSx', 'wbLg', 'nbSg', 'wbL1', 'nbS1', 'wbL3', 'nbS3'):
        part[c] = 0.1
    pl, ps = np.full(4, -np.inf), np.array([.30, .20, .10, .05])
    for o, want in (('P', [0, 1]), ('L', [0, 2]), ('B', [0, 2])):
        got = sorted(i29.pick_dir(part, pl, ps.copy(), 0.0, {**st, 'order': o})['sym'])
        assert got == want, (o, got)


if __name__ == '__main__':
    test_order()
    i22.EXAM_FROM, i22.SHADOW_FROM = ml.EXAM_FROM, ml.SHADOW_FROM
    i26.LIST_SIZE = 10
    ml.ENSEMBLE = 1
    with tempfile.TemporaryDirectory() as d:
        t24.world(d, True)
        t26.add_targets(d)
        i29.run(d, 'main')
        i29.run(d, 'seed2')
        sh = json.load(open(os.path.join(d, 'i29-main.json')))
        for s_ in sh['strategies']:
            per = {}
            for t in s_['trades']:
                per[t[0]] = per.get(t[0], 0) + 1
            assert max(per.values()) <= int(s_['id'][1:]), (s_['id'], max(per.values()))
        i29.merge(d)
        r = json.load(open(os.path.join(d, 'i29.json')))
        by = {x['id']: x for x in r['table']}
        assert set(by) == {'P2', 'L2', 'B2', 'P4', 'L4', 'B4'} and r['controls'] == ['P2', 'P4']
        assert by['P2']['differs'] == 0 and by['P4']['differs'] == 0
        assert [v['id'] for v in r['versions']] == ['L2', 'B2', 'L4', 'B4']
        assert r['verdict']['outcome'] == 'not-better', r['verdict']  # 4 of 2 draws can never pass
        print({k: (v['dev']['n'], v['dev']['rMonth'], v['differs']) for k, v in by.items()}, '|', r['verdict']['message'][:160])
    print('ok')
