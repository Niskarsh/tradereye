"""
Iteration 18's exit layer on a small made-up world (no walk-forward run: the entry trades are made up too):
  * a planted exit lesson that lives only in a volume-price fact: when volume swings against the short (volBias < -0.85) at a
    look, holding ends at the full stop while exiting there costs 0.3R. X (every fact) learns it from earlier months only and
    passes the rule; X0 (no volume-price facts) cannot see it; random exits at the same rate do not do as well;
  * no planted lesson (pure noise): no exit version passes and X adds about nothing;
  * the result file has the shape the page reads.
Run: python3 tests/py/test_ml_iter18.py
"""
import json
import os
import sys
import tempfile

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
import ml_walkforward as ml  # noqa: E402
import ml_iter18_exits as ex  # noqa: E402

labels, VP = ex.load_labels()
FACTS = [k for k in labels if k != 'adrPct']
COLS = ['row', 'j', 'net0'] + FACTS + ['x', 'be', 'tr']
GRID_COLS = ['sym', 'date', 'slot', 'adrPct', 'nbSx']


def months():
    out = []
    for y in range(2022, 2027):
        for m in range(1, 13):
            out.append(f'{y}-{m:02d}')
    return out


def make(d, planted, seed=5):
    rng = np.random.default_rng(seed)
    days = [f'{m}-{dd:02d}' for m in months() for dd in (3, 7, 11, 15, 19, 23)]
    syms = [f'S{i}' for i in range(16)]
    grid, steps, by_day = [], [], {}
    r = 0
    for di, day in enumerate(days):
        for si in range(len(syms)):
            adr = float(rng.uniform(1, 5))
            for slot in range(20, 101, 10):
                L = int(rng.integers(0, 7))
                vb = rng.uniform(-1, 1, size=L)
                bad = np.flatnonzero(vb < -0.85) if planted else np.array([], int)
                if planted and len(bad):
                    net0 = -1.0
                else:
                    net0 = 0.9 if rng.uniform() < 0.7 else -0.5
                grid.append([si, di, slot, adr, net0])
                for j in range(1, L + 1):
                    f = {k: float(rng.normal()) for k in FACTS}
                    f['volBias'] = float(vb[j - 1])
                    f['mins'] = 10 * j
                    if planted and len(bad) and j - 1 >= bad[0]:
                        x = -0.3
                    else:
                        x = float(rng.normal(0.1, 0.2))
                    steps.append([r, j, net0] + [f[k] for k in FACTS] + [x, np.nan, net0])
                by_day.setdefault(day, []).append((r, syms[si], slot, net0))
                r += 1
    grid = np.array(grid, np.float32)
    grid.tofile(os.path.join(d, 'grid.bin'))
    json.dump({'cols': GRID_COLS, 'width': len(GRID_COLS), 'dates': days, 'symbols': syms}, open(os.path.join(d, 'grid.json'), 'w'))
    np.array(steps, np.float32).tofile(os.path.join(d, 'steps.bin'))
    json.dump({'cols': COLS, 'width': len(COLS), 'rows': len(steps)}, open(os.path.join(d, 'steps.json'), 'w'))
    # the entries: 2 a day (A); T / N = those with the wider / narrower range
    tr = {'A': [], 'T': [], 'N': []}
    for day, cands in by_day.items():
        pick = rng.choice(len(cands), 2, replace=False)
        for p in pick:
            row, sym, slot, net0 = cands[p]
            t = [day, sym, f'{(555 + slot) // 60:02d}:{(555 + slot) % 60:02d}', -1, 0.1, net0, net0 + 0.1, None, None]
            tr['A'].append(t)
            tr['T' if grid[row, 3] >= 3 else 'N'].append(t)
    exam_from, shadow_from = '2026-05', '2026-11'

    def strat(sid, rows):
        dev = [t for t in rows if t[0][:7] >= ml.DECIDE_FROM]
        ms = sorted({t[0][:7] for t in dev})
        return {'id': sid, 'name': sid, 'desc': sid, 'kind': 'bracket', 'tradeCols': ['day', 'sym', 'time', 'side', 'pred', 'net', 'gross', 'p1', 'p3'], 'trades': dev,
                'months': [{'month': m, 'exam': exam_from <= m < shadow_from, 'shadow': m >= shadow_from} for m in ms]}

    for band in ('narrow', 'wide'):  # the same made-up world stands in for both bands
        for shard in ('main', 'seed2', 'seed3', 'seed4', 'seed5'):
            res = {'v': 2, 'runId': 'r', 'createdAt': 0, 'examFrom': exam_from, 'shadowFrom': shadow_from, 'band': band, 'strategies': [strat(k, tr[k]) for k in ('A', 'T', 'N')]}
            if shard == 'main':
                res['untouched'] = [{'id': k, 'tradeCols': ['day', 'sym', 'time', 'side', 'pred', 'net', 'gross', 'p1', 'p3'],
                                     'trades': [t for t in tr[k] if t[0][:7] < ml.DECIDE_FROM]} for k in ('A', 'T', 'N')]
            json.dump(res, open(os.path.join(d, f'i18-{band}-{shard}.json'), 'w'))


def quick_model(seed):
    from sklearn.ensemble import HistGradientBoostingRegressor
    return HistGradientBoostingRegressor(max_iter=40, learning_rate=0.1, max_leaf_nodes=8, min_samples_leaf=50, random_state=seed)


def run(planted):
    with tempfile.TemporaryDirectory() as d:
        make(d, planted)
        ex.exit_model = quick_model
        ex.main(d, 'narrow')
        if planted:
            ex.main(d, 'wide')
        ex.merge(d)
        return json.load(open(os.path.join(d, 'i18.json')))


def check_planted():
    res = run(True)
    it = res['iter18']
    by = {r['id']: r for r in it['table']}
    for b in ('340', '1000'):
        for e in ('A', 'T', 'N'):
            for k in ('S', 'X', 'X0', 'R'):
                assert f'{e}{b}_{k}' in by, f'{e}{b}_{k}'
    assert by['A340_X']['gain'] > 0.06, f'X learns the planted exit: {by["A340_X"]["gain"]}'
    assert by['A340_X']['pairedT'] > 3
    assert abs(by['A340_X0']['gain']) < 0.05, f'X0 cannot see volume: {by["A340_X0"]["gain"]}'
    assert by['A340_X']['dev']['netR'] - by['A340_R']['dev']['netR'] > 0.1, 'random exits do not do as well'
    assert by['A340_X']['untouched'] and by['A340_X']['untouched']['netR'] > by['A340_S']['untouched']['netR'], 'the untouched months improve too'
    v = {x['id']: x for x in it['verdict']['versions']}
    assert v['A340_X']['pass'], v['A340_X']['checks']
    assert not v['A340_X0']['pass']
    assert it['verdict']['volumePrice']['A340']['credit'] and it['verdict']['volumePrice']['A1000']['credit']
    rep = it['exits']['A340_X']
    assert len(rep['byHalf']) >= 6 and sum(h['right'] for h in rep['byHalf']) > sum(h['wrong'] for h in rep['byHalf'])
    xs = next(a for a in rep['byAction'] if a['action'] == 'x')
    assert xs['n'] > 0 and xs['saved'] > -xs['cut'], rep
    assert it['lean']['X340']['vpShare'] > 0.3 and it['lean']['X340']['top'][0]['f'] == 'volBias', it['lean']['X340']['top'][:3]
    assert {s['id'] for s in res['strategies']} >= {'A340_S', 'A340_X', 'T1000_S', 'N1000_X'}
    assert [b['band'] for b in it['bands']] == ['narrow', 'wide'] and not it['missingBands']
    print('planted: ok', it['verdict']['message'])


def check_duplicate_rows():
    """a dataset holding the same stock-day twice (the wide band's first run) still runs"""
    with tempfile.TemporaryDirectory() as d:
        make(d, True)
        head = json.load(open(os.path.join(d, 'grid.json')))
        g = np.fromfile(os.path.join(d, 'grid.bin'), dtype=np.float32).reshape(-1, head['width'])
        np.concatenate([g, g[:9]]).tofile(os.path.join(d, 'grid.bin'))  # one stock-day again, at the end
        lk = ex.Looks(d)
        assert lk.key.index.is_unique
    print('duplicate rows: ok')


def check_noise():
    res = run(False)
    it = res['iter18']
    by = {r['id']: r for r in it['table']}
    assert abs(by['A340_X']['gain']) < 0.05, by['A340_X']['gain']
    assert not any(v['pass'] for v in it['verdict']['versions']), it['verdict']['message']
    assert it['missingBands'] == ['₹250–1000'], 'a band that did not run is named'
    print('noise: ok', it['verdict']['message'])


def check_entries():
    """T / N trade only the wider / narrower-range half at each minute; A is iteration 10's limits"""
    import pandas as pd
    import ml_iter18 as i18
    keep = (ml.allowed, ml.STRATEGIES, ml.ITERATION)
    i18.configure('wide', 'main')
    try:
        assert [s['id'] for s in ml.STRATEGIES] == ['A', 'T', 'N'] and ml.UNTOUCHED == ['A', 'T', 'N'] and ml.LOCKED == 'A'
        a, w, n = ml.STRATEGIES
        assert a['lastSlot'] == 100 and a['cap'] == 2 and a['S'] == 'nbSx' and '1000' in a['name']
        part = pd.DataFrame({'date': [0] * 4 + [1] * 2, 'slot': [20] * 4 + [30] * 2, 'adrPct': [1.0, 2.0, 3.0, 4.0, 5.0, 1.0]})
        pl, ps = np.zeros(6), np.ones(6)
        _, sa = ml.allowed(part, pl, ps, a)
        _, sw = ml.allowed(part, pl, ps, w)
        _, sn = ml.allowed(part, pl, ps, n)
        assert np.isfinite(sa).all()
        assert list(np.isfinite(sw)) == [False, True, True, True, True, True], sw
        assert list(np.isfinite(sn)) == [True, False, False, False, False, False], sn
    finally:
        ml.allowed, ml.STRATEGIES, ml.ITERATION = keep
    print('entries: ok')


if __name__ == '__main__':
    check_entries()
    check_duplicate_rows()
    check_planted()
    check_noise()
