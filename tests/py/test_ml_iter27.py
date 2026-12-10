"""
Iteration 27 (how far TP2 scales): from a made-up iteration 26 run's draw files, keep C's and TP2's trades; then, with
made-up re-rides at each size (charges grow a little with size, positions in proportion to risk), the merge applies impact,
capital and the rule.
Run: python3 tests/py/test_ml_iter27.py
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
import ml_iter27 as i27  # noqa: E402
import test_ml_iter24 as t24  # noqa: E402
import test_ml_iter26 as t26  # noqa: E402

if __name__ == '__main__':
    i22.EXAM_FROM, i22.SHADOW_FROM = ml.EXAM_FROM, ml.SHADOW_FROM
    i26.LIST_SIZE, i26.SLOT2_TOP = 10, 5
    i26.RANK_STEPS = {'A': [(6, 1.0), (10, 0.75)], 'B': [(2, 1.5), (6, 1.0), (10, 0.75)]}
    ml.ENSEMBLE = 1
    i27.DRAWS = 2  # 2 draws in the made-up run
    with tempfile.TemporaryDirectory() as d:
        t24.world(d, True)
        t26.add_targets(d)
        i26.run(d, 'main')
        i26.run(d, 'seed2')
        i27.keep(d)
        k = json.load(open(os.path.join(d, 'i26-keep.json')))
        assert set(k) == {'main', 'seed2'} and {s['id'] for s in k['main']['strategies']} == {'C', 'TP2'}
        # re-rides: the run's own result less a charge that grows with size; positions = risk / 1% stop; turnover ₹50 crore
        nets = {}
        for sh in k.values():
            for s in sh['strategies'] + sh['untouched']:
                for t in s['trades']:
                    nets.setdefault(f'{t[1]}|{t[0]}|{t[2]}', {})[s['id']] = float(t[5])
        rows = {}
        for key, v in nets.items():
            c, tp = v.get('C', v.get('TP2')), v.get('TP2', v.get('C'))
            vals = []
            for r in i27.RISKS:
                extra = 0.002 * (r / 300) ** 0.3
                vals += [c - extra, tp - extra, r / 0.01, r / 0.01]
            rows[key] = {'v': vals, 'avgVol': 5e8 / 340, 'priceRs': 400}
        json.dump({'rows': rows, 'missing': 0, 'stockDays': len(rows)}, open(os.path.join(d, 'i27-rows.json'), 'w'))
        i27.merge(d)
        r = json.load(open(os.path.join(d, 'i27.json')))
        by = {x['id']: x for x in r['table']}
        assert len(r['table']) == 2 * len(i27.RISKS) and len(r['versions']) == len(i27.RISKS)
        # impact grows with size: R a month falls as the size grows
        rm = [by[f'TP2-{x}']['all']['rMonth'] for x in i27.RISKS]
        assert all(a >= b for a, b in zip(rm, rm[1:])), rm
        assert by['TP2-50000']['capital']['max'] > by['TP2-300']['capital']['max'] * 100
        assert abs(by['TP2-300']['orderShare']['median'] - 30000 / 5e8) < 1e-9
        assert by['TP2-1000']['money']['perMonth'] == round(by['TP2-1000']['all']['rMonth'] * 1000)
        print(r['verdict']['message'])
        # the S3 path: no run files -> keep writes nothing (the replay step then reads the S3 copy)
        for f in os.listdir(d):
            if f.startswith('i26-') and f != 'i26-keep.json':
                os.remove(os.path.join(d, f))
        os.remove(os.path.join(d, 'i26-keep.json'))
        i27.keep(d)
        assert not os.path.exists(os.path.join(d, 'i26-keep.json'))
    print('ok')
