"""
Iteration 28 (TP2 at 2, 3 and 4 a day) on a made-up iteration 26 dataset: each cap trades at most that many a day, a higher
cap never trades fewer, and the rule is applied (nothing can pass with only 2 draws).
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
import ml_iter28 as i28  # noqa: E402
import test_ml_iter24 as t24  # noqa: E402
import test_ml_iter26 as t26  # noqa: E402

if __name__ == '__main__':
    i22.EXAM_FROM, i22.SHADOW_FROM = ml.EXAM_FROM, ml.SHADOW_FROM
    i26.LIST_SIZE = 10
    ml.ENSEMBLE = 1
    with tempfile.TemporaryDirectory() as d:
        t24.world(d, True)
        t26.add_targets(d)
        i28.run(d, 'main')
        i28.run(d, 'seed2')
        sh = json.load(open(os.path.join(d, 'i28-main.json')))
        for s in sh['strategies']:
            per = {}
            for t in s['trades']:
                per[t[0]] = per.get(t[0], 0) + 1
            cap = int(s['id'].split('-')[1])
            assert max(per.values()) <= cap, (s['id'], max(per.values()))
        i28.merge(d)
        r = json.load(open(os.path.join(d, 'i28.json')))
        by = {x['id']: x for x in r['table']}
        assert set(by) == {'TP2-2', 'TP2-3', 'TP2-4'} and r['control'] == 'TP2-2'
        assert by['TP2-4']['perDay']['max'] <= 4 and by['TP2-2']['perDay']['max'] <= 2
        assert by['TP2-4']['capitalPer300'] == 2 * by['TP2-2']['capitalPer300']
        assert [v['id'] for v in r['versions']] == ['TP2-3', 'TP2-4']
        assert r['verdict']['outcome'] == 'not-better', r['verdict']  # 4 of 2 draws can never pass
        print({k: (v['dev']['n'], v['dev']['rMonth'], v['perDay']) for k, v in by.items()}, '|', r['verdict']['message'][:140])
    print('ok')
