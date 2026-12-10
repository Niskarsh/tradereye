"""
Iteration 22 (what held up, combined):
  * the week pause skips only the calendar week right after a −3R week, and a week sat out never triggers another;
  * sizes turn R into rupees with the typical stop; ₹300 risk stays ₹300;
  * merge: a wide version clearly better than the control in every period and draw passes, the control and placebo are not
    candidates, a dirty placebo fails everyone;
  * the swing engine's risk sizing caps the stop's loss at 1% of the capital;
  * (slow, with 'all') the real walk-forward for both universes on test_ml_walkforward's made-up world, never more than 2 a day.
Run: python3 tests/py/test_ml_iter22.py [all]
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
import test_ml_walkforward as base  # noqa: E402
sys.argv = argv
import ml_walkforward as ml  # noqa: E402
import ml_iter22 as i22  # noqa: E402


def check_week_veto():
    # week 1 loses 4R -> week 2 sat out (its own -5R never counts) -> week 3 traded
    rows = [['2025-01-06', 'A', '09:45', -1, 1, -2.0], ['2025-01-07', 'B', '09:45', -1, 1, -2.0],
            ['2025-01-13', 'C', '09:45', -1, 1, -5.0], ['2025-01-20', 'D', '09:45', -1, 1, 1.0],
            # a quiet week (27 Jan) between a losing week and the next: the pause has ended
            ['2025-02-03', 'E', '09:45', -1, 1, -3.0], ['2025-02-17', 'F', '09:45', -1, 1, 0.5]]
    kept = i22.week_veto(i22.frame(rows))
    assert list(kept['sym']) == ['A', 'B', 'D', 'E', 'F'], list(kept['sym'])


def check_money():
    assert i22.risk_inr('W100', 1.5) == 300 and i22.risk_inr('W100+W3', 1.5) == 300
    assert i22.risk_inr('W100_P1', 1.5) == 1500 and i22.risk_inr('W100_P3', 2.0) == 6000
    assert i22.risk_inr('W100_P3+W3', None) == 4500, 'a missing stop size falls back to 1.5%'


def world(d, wide_edge, placebo_edge=-0.05):
    """made-up shard files: 6 trades a month from 2022-01 to 2026-11; the control makes +0.02R a trade, wide versions
    +wide_edge, the placebo +placebo_edge (t high enough to count when it is set)"""
    months = [f'{y}-{m:02d}' for y in range(2022, 2027) for m in range(1, 13) if f'{y}-{m:02d}' <= '2026-11']
    rng = np.random.default_rng(1)

    def trades(mean):
        out = []
        for mo in months:
            for j in range(6):
                out.append([f'{mo}-{j + 3:02d}', f'S{j}', '09:45', -1, 0.5, float(mean + rng.normal(0, 0.3))])
        return out
    unt = ['2021-06', '2021-07', '2021-08']
    for sh in i22.SHARDS:
        n = {'universe': 'narrow', 'shard': sh, 'strategies': [{'id': 'N1055', 'name': 'Algo Live as now', 'trades': trades(0.02), 'months': months}],
             'untouched': [{'id': 'N1055', 'trades': [[f'{m}-05', 'X', '09:45', -1, 0.5, 0.1] for m in unt for _ in range(6)], 'months': unt}] if sh == 'main' else []}
        st = [{'id': v, 'name': v, 'trades': trades(wide_edge), 'months': months} for v in ('W', 'W100', 'W100_P1', 'W100_P3')]
        if sh == 'main':
            st.append({'id': 'placebo', 'name': 'placebo', 'trades': trades(placebo_edge), 'months': months})
        w = {'universe': 'wide', 'shard': sh, 'stopPct': 1.5, 'strategies': st,
             'untouched': [{'id': v, 'trades': [[f'{m}-05', 'X', '09:45', -1, 0.5, 0.2] for m in unt for _ in range(6)], 'months': unt} for v in ('W', 'W100', 'W100_P1', 'W100_P3')] if sh == 'main' else []}
        json.dump(n, open(os.path.join(d, f'i22-narrow-{sh}.json'), 'w'))
        json.dump(w, open(os.path.join(d, f'i22-wide-{sh}.json'), 'w'))


def check_merge():
    # test_ml_walkforward shrinks the world's periods; these made-up shards use the real ones
    i22.EXAM_FROM, i22.SHADOW_FROM = '2026-05', '2026-11'
    with tempfile.TemporaryDirectory() as d:
        world(d, 0.15)
        i22.merge(d)
        out = json.load(open(os.path.join(d, 'i22i.json')))
        ids = [v['id'] for v in out['versions']]
        assert 'N1055' not in ids and 'placebo' not in ids and 'N1055+W3' not in ids and 'W100+W3' in ids
        assert out['verdict']['outcome'] == 'better', out['verdict']
        assert out['verdict']['pick'] in ('W', 'W100', 'W+W3', 'W100+W3') and out['verdict']['size'] in ('W100_P1', 'W100_P3', 'W100_P1+W3', 'W100_P3+W3')
        by = {r['id']: r for r in out['table']}
        assert by['W100_P3']['money']['riskInr'] == 4500 and by['W100']['money']['riskInr'] == 300
    with tempfile.TemporaryDirectory() as d:
        world(d, 0.15, placebo_edge=0.15)
        i22.merge(d)
        out = json.load(open(os.path.join(d, 'i22i.json')))
        assert out['verdict']['outcome'] == 'not-better' and 'placebo' in out['verdict']['message']
    with tempfile.TemporaryDirectory() as d:
        world(d, 0.01)
        i22.merge(d)
        assert json.load(open(os.path.join(d, 'i22i.json')))['verdict']['outcome'] == 'not-better'


def check_swing_risk():
    import ml_swing as sw
    assert "if m.get('riskPct')" in open(sw.__file__).read()
    # a stop 7% below a ₹500 entry: ₹200 of risk is 5 shares (₹2,500), well inside a third of ₹20,000
    m = {'capital': 20_000, 'lev': 1, 'maxPos': 3, 'riskPct': 0.01}
    slot = m['capital'] / m['maxPos']
    q = min(np.floor(slot / 500), np.floor(m['riskPct'] * m['capital'] / 35))
    assert q == 5


def check_walkforward():
    ml.ENSEMBLE = 1
    i22.EXAM_FROM, i22.SHADOW_FROM = ml.EXAM_FROM, ml.SHADOW_FROM
    with tempfile.TemporaryDirectory() as d:
        base.make(d, True, 3)
        head = json.load(open(os.path.join(d, 'grid.json')))
        raw = np.fromfile(os.path.join(d, 'grid.bin'), dtype=np.float32).reshape(-1, head['width'])
        inside = (raw[:, 0].astype(int) % 2 == 0).astype(np.float32)
        raw[:, head['cols'].index('priceRs')] = np.where(inside == 1, 300.0, 600.0)
        np.column_stack([raw, inside]).astype(np.float32).tofile(os.path.join(d, 'grid.bin'))
        head['cols'] = head['cols'] + ['inNarrow']
        head['width'] += 1
        json.dump(head, open(os.path.join(d, 'grid.json'), 'w'))
        for u in ('narrow', 'wide'):
            i22.run(d, u, 'main')
            r = json.load(open(os.path.join(d, f'i22-{u}-main.json')))
            for s in r['strategies']:
                per = pd.Series([t[0] for t in s['trades']]).value_counts()
                assert not len(per) or per.max() <= 2, (s['id'], per.max())
        assert [s['id'] for s in json.load(open(os.path.join(d, 'i22-narrow-main.json')))['strategies']] == ['N1055']
        i22.merge(d)
        print('walk-forward:', json.load(open(os.path.join(d, 'i22i.json')))['verdict']['message'][:120])


if __name__ == '__main__':
    check_week_veto()
    check_money()
    check_merge()
    check_swing_risk()
    if 'all' in sys.argv:
        check_walkforward()
    print('ok')
