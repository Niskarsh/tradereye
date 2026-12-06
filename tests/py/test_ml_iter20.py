"""
Iteration 20 (selectivity on iteration 10):
  * the versions: Algo Live's strategy unchanged except the bar (stricter ones only through 'perDay' / 'minVal');
  * the vetoes use only days already closed: the month stop, the week after a bad week (only the week right after);
  * the score check finds a planted "higher score = better trade" and finds nothing in noise;
  * the rule on made-up draws;
  * (slow, with `all`) one real walk-forward on test_ml_walkforward's small world.
Run: python3 tests/py/test_ml_iter20.py [all]
"""
import json
import os
import sys
import tempfile

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
import ml_walkforward as ml  # noqa: E402
import ml_iter20 as i20  # noqa: E402


def check_versions():
    keep = (ml.STRATEGIES, ml.ITERATION, ml.UNTOUCHED, ml.LOCKED, ml.choose_bar)
    try:
        i20.configure('main')
        a, b, c = ml.STRATEGIES
        assert [x['id'] for x in ml.STRATEGIES] == ['N1055', 'S5', 'S3'] and ml.LOCKED == 'N1055'
        for k, v in ml._REAL.items():
            if k not in ('id', 'name', 'desc'):
                assert a[k] == v and b[k] == v and c[k] == v, k  # only the bar differs from Algo Live's strategy
        assert 'perDay' not in a and b['perDay'] == 1.0 and c['perDay'] == 0.6
        assert ml.choose_bar is i20.choose_bar
        i20.configure('seed4')
        assert ml.SEED_OFF == 4
    finally:
        ml.STRATEGIES, ml.ITERATION, ml.UNTOUCHED, ml.LOCKED, ml.choose_bar = keep
    print('versions: ok')


def T(day, net, time='09:45', pred=0.1):
    return [day, 'X', time, -1, pred, net, net, 0, 0]


def check_vetoes():
    # month stop: -2, -2.5 (now -4.5: stop) -> later days of that month gone, next month back
    tr = [T('2025-03-03', -2), T('2025-03-04', -2.5), T('2025-03-05', 3), T('2025-03-20', 1), T('2025-04-01', 1)]
    kept = i20.veto(i20.frame(tr), 'M4')
    assert kept['day'].tolist() == ['2025-03-03', '2025-03-04', '2025-04-01'], kept['day'].tolist()
    # a day's own trades are never cut by that day's result (both trades of 03-04 stay even though they cross -4R)
    tr = [T('2025-03-03', -2), T('2025-03-04', -2, '09:45'), T('2025-03-04', -2, '10:15'), T('2025-03-05', 1)]
    assert i20.veto(i20.frame(tr), 'M4')['day'].tolist() == ['2025-03-03', '2025-03-04', '2025-03-04']
    # week: week of 3 Mar lost 3R -> week of 10 Mar sat out; week of 17 Mar back (the sat-out week counts as 0)
    tr = [T('2025-03-03', -1.5), T('2025-03-05', -1.5), T('2025-03-11', 2), T('2025-03-18', -1)]
    assert i20.veto(i20.frame(tr), 'W3')['day'].tolist() == ['2025-03-03', '2025-03-05', '2025-03-18']
    # a quiet week in between: the bad week no longer blocks
    tr = [T('2025-03-03', -4), T('2025-03-18', 1)]
    assert i20.veto(i20.frame(tr), 'W3')['day'].tolist() == ['2025-03-03', '2025-03-18']
    # no look-ahead: changing a later day never changes an earlier decision
    a = [T('2025-05-05', -3), T('2025-05-06', -0.5), T('2025-05-07', 2)]
    b = a[:2] + [T('2025-05-07', -9)]
    assert i20.veto(i20.frame(a), 'M4')['day'].tolist() == i20.veto(i20.frame(b), 'M4')['day'].tolist()
    print('vetoes: ok')


def months(a, b):
    out, y, m = [], int(a[:4]), int(a[5:])
    while f'{y:04d}-{m:02d}' <= b:
        out.append(f'{y:04d}-{m:02d}')
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def shard(sid, planted, rng, ids=('N1055', 'S5', 'S3')):
    ms = months('2023-01', '2026-12')
    strategies = []
    for k in ids:
        trades = []
        edge = {'N1055': 0.03, 'S5': 0.15, 'S3': 0.35}[k] if planted else 0.0
        for m in ms:
            for i in range(28 if k == 'N1055' else 16 if k == 'S5' else 10):
                ratio = 1 + 2 * rng.random()  # score / bar from 1 to 3
                pred = 0.1 * ratio
                net = rng.normal(edge + (0.2 * (ratio - 2) if planted else 0.0), 1.0)
                trades.append([f'{m}-{1 + i % 27:02d}', 'X', '09:45', -1, round(pred, 4), round(net, 3), net, 0, 0])
        strategies.append({'id': k, 'name': k, 'tradeCols': [], 'trades': trades, 'months': [{'month': m, 'thr': 0.1, 'note': ''} for m in ms]})
    out = {'shard': sid, 'strategies': strategies, 'untouched': []}
    if sid == 'main':
        um = months('2022-01', '2022-09')
        out['untouched'] = [{'id': s['id'], 'thr': 0.1, 'months': um,
                             'trades': [[f'{m}-{1 + i:02d}', 'X', '09:45', -1, t[4], t[5], t[6], 0, 0] for m in um for i, t in enumerate(s['trades'][:12])]}
                            for s in strategies]
    return out


def check_score_and_rule():
    with tempfile.TemporaryDirectory() as d:
        rng = np.random.default_rng(3)
        for sid in i20.SHARDS:
            json.dump(shard(sid, True, rng), open(os.path.join(d, f'i20i-{sid}.json'), 'w'))
        i20.merge(d)
        r = json.load(open(os.path.join(d, 'i20i.json')))
        assert r['score']['works'], r['score']
        assert r['score']['rows'][4]['unseen']['netR'] > r['score']['rows'][0]['unseen']['netR']
        ids = [x['id'] for x in r['table']]
        assert ids[0] == 'N1055' and len(ids) == 9 and 'S5+M4' in ids and 'N1055+W3' in ids
        v = {x['id']: x for x in r['versions']}
        assert 'N1055' not in v and len(v) == 8
        assert v['S3']['pass'], v['S3']['checks']  # planted: stricter = better per trade, at the same pain
        assert r['verdict']['outcome'] == 'better'
        c = next(x for x in r['table'] if x['id'] == 'N1055')
        assert c['money']['samePainRisk'] == 300
    with tempfile.TemporaryDirectory() as d:
        rng = np.random.default_rng(5)
        for sid in i20.SHARDS:
            json.dump(shard(sid, False, rng), open(os.path.join(d, f'i20i-{sid}.json'), 'w'))
        i20.merge(d)
        r = json.load(open(os.path.join(d, 'i20i.json')))
        assert not r['score']['works'], r['score']
        assert r['verdict']['outcome'] == 'not-better' and 'keep iteration 10' in r['verdict']['message'], r['verdict']
    print('score check + rule: ok')


def check_walkforward():
    sys.argv, keep = ['x', 'none'], sys.argv
    sys.path.insert(0, here)
    import test_ml_walkforward as base
    sys.argv = keep
    with tempfile.TemporaryDirectory() as d:
        base.make(d, True, 3)
        i20.run(d, 'main')
        r = json.load(open(os.path.join(d, 'i20i-main.json')))
        n = {s['id']: len(s['trades']) for s in r['strategies']}
        assert set(n) == {'N1055', 'S5', 'S3'}
        assert n['S3'] <= n['N1055'] and n['S5'] <= n['N1055'], n
        per_day = {}
        for s in r['strategies']:
            for t in s['trades']:
                per_day[(s['id'], t[0])] = per_day.get((s['id'], t[0]), 0) + 1
        assert max(per_day.values()) <= 2
        i20.merge(d)
        assert json.load(open(os.path.join(d, 'i20i.json')))['verdict']['message']
    print('walk-forward:', n, 'ok')


if __name__ == '__main__':
    check_versions()
    check_vetoes()
    check_score_and_rule()
    if 'all' in sys.argv:
        check_walkforward()
