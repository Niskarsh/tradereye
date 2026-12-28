"""
Iteration 31 (size by confidence) on made-up data: the sizes use earlier months only and never go above 1x; a score that knows is
found and passes, one that knows nothing leaves every trade at full size; and the whole run goes through on a made-up iteration 26 dataset.
Run: python3 tests/py/test_ml_iter31.py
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
import numpy as np  # noqa: E402
import ml_walkforward as ml  # noqa: E402
import ml_iter22 as i22  # noqa: E402
import ml_iter26 as i26  # noqa: E402
import ml_iter31 as i31  # noqa: E402
import test_ml_iter24 as t24  # noqa: E402
import test_ml_iter26 as t26  # noqa: E402

MONTHS = [f'{y}-{m:02d}' for y in range(2023, 2027) for m in range(1, 13)][:46]  # 2023-01 to 2026-10


def shard(name, seed, edge, months=MONTHS, per=40):
    """trades whose average result rises with the score by `edge` (0: the score knows nothing)"""
    rng = np.random.default_rng(seed)
    trades, ranks = [], []
    for m in months:
        for i in range(per):
            z = rng.uniform(0, 1)
            net = float(rng.choice([-1.05, 1.9], p=[0.62 - edge * (z - 0.5), 0.38 + edge * (z - 0.5)]))
            trades.append([f'{m}-{1 + i % 20:02d}', f'S{i}', f'09:{35 + i % 20}', 'SHORT', 0.1 * (1 + z), net])
            ranks.append([int(rng.integers(1, 51)), None])
    return {'shard': name, 'runId': 'r', 'period': None, 'stocks': 1,
            'strategies': [{'id': 'FULL', 'name': 'x', 'trades': trades, 'ranks': ranks, 'months': months, 'thr': {m: 0.1 for m in months}}], 'untouched': []}


def world(edge):
    with tempfile.TemporaryDirectory() as d:
        for k, s in enumerate(i31.SHARDS):
            x = shard(s, k, edge)
            if s == 'main':
                u = shard('u', 99, edge, [f'2022-{m:02d}' for m in range(1, 10)])['strategies'][0]
                x['untouched'] = [{**u, 'thr': 0.1}]
            json.dump(x, open(os.path.join(d, f'i31-{s}.json'), 'w'))
        i31.merge(d)
        return json.load(open(os.path.join(d, 'i31.json')))


def test_sizes():
    df = i26.frame(shard('m', 1, 0.4)['strategies'][0])
    for v in i31.VERSIONS:
        s = i31.sizes(df, v)
        assert s.min() >= 0 and s.max() <= 1.0, v
        # a later month's results must not change an earlier month's sizes
        later = df.copy()
        late = (later['month'] >= '2025-06').values
        later.loc[late, 'net0'] = -5.0
        assert np.allclose(i31.sizes(later, v)[~late], s[~late]), v
    assert (i31.sizes(df, 'PR')[(df['month'] == MONTHS[0]).values] == 1).all(), 'nothing known yet: full size'
    pr, z = i31.sizes(df, 'PR'), i31.score_of(df)
    last = (df['month'] == MONTHS[-1]).values
    assert pr[last][np.argmax(z[last])] > pr[last][np.argmin(z[last])] and pr.min() >= i31.FLOOR
    # a higher score that has meant WORSE trades is not turned upside down: full size
    assert (i31.odds_size(np.arange(100.0), -np.arange(100.0), np.array([1.0, 99.0])) == 1).all()


if __name__ == '__main__':
    small = ml.EXAM_FROM, ml.SHADOW_FROM  # the small made-up dataset's own exam months (test_ml_walkforward)
    ml.EXAM_FROM = i22.EXAM_FROM = '2026-05'
    ml.SHADOW_FROM = i22.SHADOW_FROM = '2026-11'
    test_sizes()
    knows = world(0.5)
    assert knows['score']['knows'] and knows['verdict']['pick'] in ('PR', 'T3', 'SK'), knows['verdict']
    by = {r['id']: r for r in knows['table']}
    assert by['PR']['perRisked']['dev'] > by['FULL']['perRisked']['dev'] and by['PR']['twins'] > 0.95
    assert not next(v for v in knows['versions'] if v['id'] == 'RK')['pass'], 'the rank here is random'
    print('a score that knows:', knows['verdict']['message'][:260])
    nothing = world(0.0)
    assert not nothing['score']['knows'] and nothing['verdict']['outcome'] == 'not-better', nothing['verdict']
    print('one that does not:', nothing['verdict']['message'][:260])
    ml.EXAM_FROM, ml.SHADOW_FROM = i22.EXAM_FROM, i22.SHADOW_FROM = small
    i26.LIST_SIZE = 10
    ml.ENSEMBLE = 1
    with tempfile.TemporaryDirectory() as d:
        t24.world(d, True)
        t26.add_targets(d)
        i31.run(d, 'main')
        i31.run(d, 'seed2')
        sh = json.load(open(os.path.join(d, 'i31-main.json')))['strategies'][0]
        assert len(sh['trades']) == len(sh['ranks']) > 0
        i31.merge(d)
        r = json.load(open(os.path.join(d, 'i31.json')))
        assert [x['id'] for x in r['table']] == ['FULL', 'PR', 'T3', 'SK', 'RK', 'BO'] and r['verdict']['outcome'] == 'not-better'
    print('ok')
