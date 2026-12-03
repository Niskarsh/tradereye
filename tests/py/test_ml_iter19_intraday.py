"""
Iteration 19's intraday part:
  * the versions: Algo Live's strategy unchanged except the last entry (09:55 = minute 40) and the band;
  * the rule on made-up shard results: judged only on exam + untouched months and the draws, against Algo Live as now;
  * (slow, with `all`) one real walk-forward on test_ml_walkforward's small world.
Run: python3 tests/py/test_ml_iter19_intraday.py [all]
"""
import json
import os
import sys
import tempfile

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
import ml_walkforward as ml  # noqa: E402
import ml_iter19_intraday as i19  # noqa: E402


def check_versions():
    keep = (ml.STRATEGIES, ml.ITERATION, ml.UNTOUCHED, ml.LOCKED)
    try:
        i19.configure('narrow', 'main')
        a, b = ml.STRATEGIES
        assert (a['id'], b['id']) == ('N1055', 'N955') and ml.LOCKED == 'N1055' and ml.UNTOUCHED == ['N1055', 'N955']
        for k, v in ml._REAL.items():
            if k not in ('id', 'name', 'desc', 'lastSlot'):
                assert a[k] == v and b[k] == v, k  # nothing but the last entry differs from Algo Live's strategy
        assert a['lastSlot'] == ml._REAL['lastSlot'] == 100 and b['lastSlot'] == 40
        i19.configure('wide', 'seed3')
        assert [s['id'] for s in ml.STRATEGIES] == ['W1055', 'W955'] and ml.SEED_OFF == 3
    finally:
        ml.STRATEGIES, ml.ITERATION, ml.UNTOUCHED, ml.LOCKED = keep
    print('versions: ok')


def shard(band, ids, exam, dev, untouched=None):
    st = [{'id': k, 'name': k, 'dev': {'n': 300, 'netR': dev[k], 't': 1, 'sumR': dev[k] * 300}, 'exam': {'n': 100, 'netR': exam[k], 't': 1, 'sumR': exam[k] * 100},
           'shadow': {'n': 5, 'netR': 0.1, 't': 0.2, 'sumR': 0.5}, 'months': [{'month': '2026-06', 'n': 30, 'sumR': 3, 'exam': True, 'shadow': False}]} for k in ids]
    out = {'band': band, 'strategies': st}
    if untouched:
        out['untouched'] = [{'id': k, 'overall': {'n': 120, 'netR': untouched[k], 't': 1.5, 'sumR': untouched[k] * 120}} for k in ids]
    return out


def write(d, wide=True, w955_exam=0.10):
    for sh, k in (('main', 0), ('seed2', 1), ('seed3', 2), ('seed4', 3), ('seed5', 4)):
        un = {'N1055': 0.1, 'N955': 0.12} if sh == 'main' else None
        json.dump(shard('narrow', ['N1055', 'N955'], {'N1055': 0.02, 'N955': 0.01}, {'N1055': 0.0, 'N955': 0.03}, un), open(os.path.join(d, f'i19i-narrow-{sh}.json'), 'w'))
        if wide:
            unw = {'W1055': 0.15, 'W955': 0.2} if sh == 'main' else None
            json.dump(shard('wide', ['W1055', 'W955'], {'W1055': 0.05 if k < 2 else 0.0, 'W955': w955_exam}, {'W1055': 0.1, 'W955': 0.12}, unw), open(os.path.join(d, f'i19i-wide-{sh}.json'), 'w'))


def check_rule():
    with tempfile.TemporaryDirectory() as d:
        write(d)
        i19.merge(d)
        r = json.load(open(os.path.join(d, 'i19i.json')))
        v = {x['id']: x for x in r['versions']}
        assert set(v) == {'N955', 'W1055', 'W955'}
        assert not v['N955']['pass']  # better decide months (seen) but worse exam: fails
        assert not v['W1055']['pass']  # beats the control in only 2 of 5 draws
        assert v['W955']['pass'] and r['verdict']['pick'] == 'W955', r['verdict']
        assert r['missingBands'] == []
    with tempfile.TemporaryDirectory() as d:
        write(d, wide=False)
        i19.merge(d)
        r = json.load(open(os.path.join(d, 'i19i.json')))
        assert r['missingBands'] == ['₹250–1000'] and r['verdict']['pick'] is None and 'keep iteration 10' in r['verdict']['message']
    print('rule: ok')


def check_walkforward():
    sys.argv, keep = ['x', 'none'], sys.argv
    sys.path.insert(0, here)
    import test_ml_walkforward as base
    sys.argv = keep
    with tempfile.TemporaryDirectory() as d:
        base.make(d, False, 3)
        i19.run(d, 'narrow', 'main')
        r = json.load(open(os.path.join(d, 'i19i-narrow-main.json')))
        assert r['iteration'] == 19 and [s['id'] for s in r['strategies']] == ['N1055', 'N955']
        late = [t for t in r['strategies'][1]['trades'] if t[2] > '09:55']
        assert not late, late[:3]
    print('walk-forward: ok')


if __name__ == '__main__':
    check_versions()
    check_rule()
    if 'all' in sys.argv:
        check_walkforward()
