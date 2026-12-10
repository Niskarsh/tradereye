"""
Iteration 26's 15:09 re-check (scripts/ml_iter26_exit.py): from a made-up iteration 26 run's draw files, the trades to ride
again are C's and TP2's (draws and untouched months), and the merge swaps in the re-ridden results, checks the 15:15 redo
against the run and applies the rule TP2-1509 vs C-1509.
Run: python3 tests/py/test_ml_iter26_exit.py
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
import ml_iter26_exit as ex  # noqa: E402
import test_ml_iter24 as t24  # noqa: E402
import test_ml_iter26 as t26  # noqa: E402

if __name__ == '__main__':
    i22.EXAM_FROM, i22.SHADOW_FROM = ml.EXAM_FROM, ml.SHADOW_FROM
    i26.LIST_SIZE, i26.SLOT2_TOP = 10, 5
    i26.RANK_STEPS = {'A': [(6, 1.0), (10, 0.75)], 'B': [(2, 1.5), (6, 1.0), (10, 0.75)]}
    ml.ENSEMBLE = 1
    with tempfile.TemporaryDirectory() as d:
        t24.world(d, True)
        t26.add_targets(d)
        i26.run(d, 'main')
        i26.run(d, 'seed2')
        ex.trades(d)
        want = json.load(open(os.path.join(d, 'exit-trades.json')))
        keys = {(t['sym'], t['day'], t['time']) for t in want}
        sh = {s: json.load(open(os.path.join(d, f'i26-{s}.json'))) for s in ('main', 'seed2')}
        got = set()
        for x in sh.values():
            for s in x['strategies'] + x.get('untouched', []):
                if s['id'] in ('C', 'TP2'):
                    got.update((t[1], t[0], t[2]) for t in s['trades'])
        assert keys == got and len(keys) > 0, (len(keys), len(got))
        # the re-ride: the 15:15 results as the run traded them, 15:09 a little worse
        nets = {}
        for x in sh.values():
            for s in x['strategies'] + x.get('untouched', []):
                col = {'C': 'r1', 'TP2': 'r2'}.get(s['id'])
                if col:
                    for t in s['trades']:
                        nets.setdefault(f'{t[1]}|{t[0]}|{t[2]}', {})[f'{col}_1515'] = float(t[5])
        for v in nets.values():
            v.setdefault('r1_1515', v.get('r2_1515'))
            v.setdefault('r2_1515', v.get('r1_1515'))
            v['r1_1509'], v['r2_1509'] = v['r1_1515'] - 0.05, v['r2_1515'] - 0.1
        json.dump({'nets': nets, 'missing': 0, 'stockDays': len(nets)}, open(os.path.join(d, 'exit-nets.json'), 'w'))
        ex.merge(d)
        r = json.load(open(os.path.join(d, 'i26.json')))
        by = {x['id']: x for x in r['table']}
        assert set(by) == {'C', 'TP2', 'C-1509', 'TP2-1509'}, set(by)
        assert r['check']['matched'] == 1.0, r['check']
        assert by['C-1509']['all']['sumR'] < by['C']['all']['sumR'] and by['TP2-1509']['all']['sumR'] < by['TP2']['all']['sumR']
        assert by['C-1509']['all']['n'] == by['C']['all']['n'], 'same trades'
        assert r['versions'][0]['id'] == 'TP2-1509' and r['control'] == 'C-1509'
        assert r['verdict']['outcome'] in ('better', 'not-better'), r['verdict']
        print(r['verdict']['message'][:160])
        # a redo that does not match the run is not trusted
        for v in nets.values():
            v['r1_1515'] += 0.5
            v['r2_1515'] += 0.5
        json.dump({'nets': nets}, open(os.path.join(d, 'exit-nets.json'), 'w'))
        ex.merge(d)
        assert json.load(open(os.path.join(d, 'i26.json')))['verdict']['outcome'] == 'check-failed'
    print('ok')
