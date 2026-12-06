"""
Iteration 19 (swing longs) on made-up daily candles:
  * one trade by hand: a gap through the stop fills at the open, a stop inside the day at the stop, a target at the target,
    a time exit at the close, a trailing stop only moves up;
  * delivery charges as lib/setups/costs.ts;
  * the portfolio: never more positions than slots, one per stock, a slot frees when its trade has left;
  * no look-ahead: a signal does not change when later days change;
  * the whole run: a planted breakout drift is found (beats random entries), pure noise passes nothing.
Run: python3 tests/py/test_ml_swing.py
"""
import json
import os
import sys
import tempfile

import numpy as np
import pandas as pd

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
import ml_swing as sw  # noqa: E402


def dates_between(a, b):
    return [d.strftime('%Y-%m-%d') for d in pd.bdate_range(a, b)]


def write(d, dates, syms, o, h, l, c, v, nifty, results=None, live=None):
    rows = []
    for s in range(len(syms)):
        for t in range(len(dates)):
            if np.isfinite(c[t, s]):
                rows.append([s, t, o[t, s], h[t, s], l[t, s], c[t, s], v[t, s]])
    np.array(rows, np.float32).tofile(os.path.join(d, 'daily.bin'))
    json.dump({'cols': ['sym', 'day', 'o', 'h', 'l', 'c', 'v'], 'symbols': syms, 'dates': dates, 'nifty': [float(x) for x in nifty],
               'results': results or {}, 'liveMonths': live or [], 'notes': {}}, open(os.path.join(d, 'daily.json'), 'w'))


def tiny(d, path):
    """one stock (plus filler) with a hand-made path; returns Data and indicators"""
    dates = dates_between('2020-01-01', '2021-06-30')
    D = len(dates)
    base = np.full(D, 200.0)
    base[-len(path):] = path
    o = np.vstack([base, base]).T.copy()
    c = o.copy()
    h = c + 2
    l = c - 2
    v = np.full((D, 2), 1e6)
    write(d, dates, ['AAA', 'BBB'], o, h, l, c, v, np.full(D, 20000.0))
    dt = sw.Data(d)
    return dt, sw.indicators(dt)


def check_trade_by_hand():
    with tempfile.TemporaryDirectory() as d:
        dt, ind = tiny(d, [200.0] * 5)
        D = dt.D
        t = D - 20  # signal day; bought at the next open
        adr = ind['adr'][t, 0]
        assert abs(adr - 4.0) < 1e-6
        o, h, l, c = dt.f['o'], dt.f['h'], dt.f['l'], dt.f['c']
        e = t + 1
        entry = o[e, 0] * (1 + sw.SLIP)
        stop = entry - sw.STOP_ADR * adr
        # 1) gap through the stop on day 3: fills at that open
        o[e + 2, 0] = c[e + 2, 0] = stop - 5
        h[e + 2, 0], l[e + 2, 0] = stop - 4, stop - 7
        r = sw.simulate(dt, ind, [t], [0], 'time10').iloc[0]
        assert r['kind'] == -1 and r['x'] == e + 2 and abs(r['exit'] - (stop - 5) * (1 - sw.SLIP)) < 1e-6, r
        # 2) inside the day: at the stop
        o[e + 2, 0] = c[e + 2, 0] = 200.0
        h[e + 2, 0], l[e + 2, 0] = 202, stop - 1
        r = sw.simulate(dt, ind, [t], [0], 'time10').iloc[0]
        assert r['kind'] == -1 and abs(r['exit'] - stop * (1 - sw.SLIP)) < 1e-6
        # 3) target 2R (fixed recipe) inside the day
        l[e + 2, 0] = 198
        h[e + 3, 0] = entry + 2 * (entry - stop) + 1
        r = sw.simulate(dt, ind, [t], [0], 'fixed').iloc[0]
        assert r['kind'] == 1 and r['x'] == e + 3 and abs(r['exit'] - (entry + 2 * (entry - stop))) < 1e-6
        # 4) time exit: the close of day 5, 0.1% worse
        r = sw.simulate(dt, ind, [t], [0], 'time5').iloc[0]
        assert r['kind'] == 0 and r['x'] == e + 4 and abs(r['exit'] - c[e + 4, 0] * (1 - sw.SLIP)) < 1e-6
        # 5) stop first when a day touches both
        l[e + 3, 0] = stop - 1
        r = sw.simulate(dt, ind, [t], [0], 'fixed').iloc[0]
        assert r['kind'] == -1 and r['x'] == e + 3
    print('trade by hand: ok')


def check_trail():
    with tempfile.TemporaryDirectory() as d:
        path = [200 + 3 * i for i in range(12)] + [230.0] * 12  # up for 12 days, then flat
        dt, ind = tiny(d, path)
        t = dt.D - 25
        r = sw.simulate(dt, ind, [t], [0], 'trail').iloc[0]
        # flat at 230 with lows 228: the trailing stop (10-day low) climbs to 228 and is hit only if a low goes below it;
        # the flat lows equal it, so it exits at the stop, well above the first stop
        first_stop = dt.f['o'][t + 1, 0] * (1 + sw.SLIP) - sw.STOP_ADR * ind['adr'][t, 0]
        assert r['kind'] == -1 and r['exit'] > first_stop + 10, (r, first_stop)
    print('trailing stop: ok')


def check_costs():
    # lib/setups/costs.ts deliveryCharges(100, 500, 520): STT 102 + txn 3.0294 + sebi 0.102 + stamp 7.5 + dp 12.5 + GST
    want = 102 + 3.0294 + 0.102 + 7.5 + 12.5 + 0.18 * (3.0294 + 0.102 + 12.5)
    assert abs(sw.delivery_charges(100, 500, 520) - want) < 1e-6
    print('costs: ok')


def world(d, planted, seed=3, n=40):
    rng = np.random.default_rng(seed)
    dates = dates_between('2015-06-01', '2026-11-30')
    D = len(dates)
    c = np.zeros((D, n))
    v = rng.uniform(4e5, 8e5, size=(D, n))
    px0 = rng.uniform(150, 600, size=n)
    px = px0.copy()
    drift_left = np.zeros(n)
    for t in range(D):
        step = rng.normal(0.0, 0.02, size=n) - 0.01 * np.log(px / px0)  # pulled back to its start: no trend to ride
        if planted:
            step += np.where(drift_left > 0, 0.006, 0.0)
            drift_left = np.maximum(drift_left - 1, 0)
        px = px * (1 + step)
        c[t] = px
        if planted and t > 60:
            hh = c[max(0, t - 20):t].max(axis=0)
            br = (c[t] >= hh) & (v[t] >= 0)
            v[t] = np.where(br, v[t] * 2.5, v[t])  # breakouts come with volume (so B20 sees them)
            drift_left = np.where(br & (drift_left == 0), 6, drift_left)  # ... and drift up for 6 days
    o = np.vstack([c[0], c[:-1]]) * (1 + rng.normal(0, 0.002, size=(D, n)))
    h = np.maximum(o, c) * (1 + np.abs(rng.normal(0, 0.006, size=(D, n))))
    l = np.minimum(o, c) * (1 - np.abs(rng.normal(0, 0.006, size=(D, n))))
    nifty = 10000 * np.cumprod(1 + rng.normal(0.0004, 0.01, size=D))
    write(d, dates, [f'S{i}' for i in range(n)], o, h, l, c, v, nifty)


def check_empty():
    """a version with no signals at all still gives a row (no trades), not an error"""
    with tempfile.TemporaryDirectory() as d:
        world(d, False, n=10)
        dt = sw.Data(d)
        ind = sw.indicators(dt)
        cand = pd.DataFrame({'t': np.zeros(0, int), 's': np.zeros(0, int), 'score': np.zeros(0)})
        tr = sw.portfolio(dt, ind, cand, sw.simulate(dt, ind, cand['t'].values, cand['s'].values, 'fixed'), 'cash', np.random.default_rng(0))
        assert len(tr) == 0 and sw.money(dt, tr, 'cash', 'dev')['inrMonth'] == 0
    print('empty version: ok')


def check_portfolio():
    with tempfile.TemporaryDirectory() as d:
        world(d, False, n=20)
        dt = sw.Data(d)
        ind = sw.indicators(dt)
        sig = sw.signals(dt, ind, np.zeros((dt.D, dt.S), bool))['PB']
        sim = sw.simulate(dt, ind, sig['t'].values, sig['s'].values, 'time10')
        tr = sw.portfolio(dt, ind, sig, sim, 'cash', np.random.default_rng(0))
        assert len(tr) > 20
        for day in range(dt.D):
            live = tr[(tr['e'] <= day) & (tr['x'] >= day)]
            # a slot freed on day x is taken by a signal on day x, bought on x + 1: at most 3 held on any day
            assert len(live) <= 3, (day, len(live))
            assert live['s'].is_unique
        assert (tr['qty'] * tr['entry'] <= 20000 / 3 + 1e-6).all()
    print('portfolio: ok')


def check_no_lookahead():
    with tempfile.TemporaryDirectory() as d:
        world(d, True, n=15)
        dt = sw.Data(d)
        a = sw.signals(dt, sw.indicators(dt), np.zeros((dt.D, dt.S), bool))
        cut = dt.D - 300
        for k in ('o', 'h', 'l', 'c', 'v'):
            dt.f[k][cut + 1:] *= 1.7
        b = sw.signals(dt, sw.indicators(dt), np.zeros((dt.D, dt.S), bool))
        for k in a:
            x = a[k][a[k]['t'] <= cut].reset_index(drop=True)
            y = b[k][b[k]['t'] <= cut].reset_index(drop=True)
            assert x[['t', 's']].equals(y[['t', 's']]), k
    print('no look-ahead: ok')


def run(planted):
    with tempfile.TemporaryDirectory() as d:
        world(d, planted)
        sw.ML_DRAWS = 2
        sw.main(d)
        return json.load(open(os.path.join(d, 'i19.json')))


def check_splits():
    """a 1:2 split (a 50% overnight drop) and a data jump are evened out; a real 15% gap is left alone"""
    D = 6
    o = np.array([[100, 100], [101, 100], [51, 100], [52, 85], [52, 86], [53, 86]], float)
    c = np.array([[100, 100], [102, 100], [51.5, 100], [52, 86], [53, 86], [53, 86]], float)
    f = {'o': o.copy(), 'h': c + 1, 'l': c - 1, 'c': c.copy(), 'v': np.full((D, 2), 1000.0)}
    n = sw.adjust_actions(f)
    assert n == 1, n
    assert abs(f['c'][1, 0] - 102 * 51 / 102) < 1e-9 and f['c'][2, 0] == 51.5  # earlier prices scaled, later untouched
    assert abs(f['v'][0, 0] - 1000 * 102 / 51) < 1e-6  # volume the other way
    assert (f['c'][:, 1] == c[:, 1]).all()  # the 15% gap in the second stock is trading, not an action
    print('splits: ok')


def check_whole_run():
    res = run(True)
    it = res['iter19']
    by = {r['id']: r for r in it['table']}
    assert len(it['table']) == 5 * 4 * 2, len(it['table'])  # no results days: RES left out
    b = by['B20-time5']
    assert b['dev']['n'] > 300 and b['dev']['netR'] > 0.15 and b['vsRandom'] > 0.1, (b['dev'], b['vsRandom'])
    assert by['PB-time5']['vsRandom'] < b['vsRandom']
    assert {'cash', 'mtf', 'scale'} <= set(b['money'])
    assert res['v'] == 3 and res['iteration'] == 19 and res['strategies']
    print('planted:', it['verdict']['message'])
    res = run(False)
    it = res['iter19']
    assert not any(r['pass'] for r in it['table']), [r['id'] for r in it['table'] if r['pass']]
    print('noise:', it['verdict']['message'])


if __name__ == '__main__':
    check_costs()
    check_trade_by_hand()
    check_trail()
    check_empty()
    check_portfolio()
    check_no_lookahead()
    check_splits()
    check_whole_run()
