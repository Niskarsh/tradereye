"""
Writes tests/fixtures/daily-facts.json: a made-up daily.bin (gaps, a split, a late listing, missing Nifty closes, results
meetings including one on a weekend, a bonus inside the checked sessions) and Python's own daily facts for its last 30 sessions (scripts/ml_iter24.py
daily_facts), so tests/algoLiveDailyList.test.ts can prove lib/algoLive/dailyList.ts works them out the same way.
Run: python3 tests/py/make_daily_facts_fixture.py
"""
import datetime
import json
import os
import sys
import tempfile

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '..', '..', 'scripts'))
import ml_iter24 as i24  # noqa: E402

rng = np.random.default_rng(7)
dates, d = [], datetime.date(2024, 1, 1)
while len(dates) < 420:
    if d.weekday() < 5:
        dates.append(d.isoformat())
    d += datetime.timedelta(days=1)
D, syms = len(dates), ['AAA', 'BBB', 'SPLT', 'NEWL', 'BONUS']
rows = []
for s, sym in enumerate(syms):
    px = 400.0 + 50 * s
    for t in range(D):
        if sym == 'NEWL' and t < 150:
            continue
        if sym == 'BBB' and rng.random() < 0.06:
            continue  # did not trade that session
        if sym == 'SPLT' and t == 300:
            px /= 2  # 1:2 split
        if sym == 'BONUS' and t == D - 3:
            px /= 3  # a 2:1 bonus three sessions before the end: one of the rows checked opens on it
        o = px * (1 + rng.normal(0, 0.006))
        c = o * (1 + rng.normal(0, 0.015))
        h, l = max(o, c) * (1 + abs(rng.normal(0, 0.006))), min(o, c) * (1 - abs(rng.normal(0, 0.006)))
        v = rng.integers(2e5, 3e6) * (2 if sym == 'SPLT' and t >= 300 else 1)
        rows.append([s, t, o, h, l, c, v])
        px = c
nifty = [None if rng.random() < 0.03 else float(20000 * np.exp(0.0004 * t + 0.01 * np.sin(t / 9))) for t in range(D)]
results = {'AAA': [dates[D - 5], dates[D - 20], '2025-07-19'], 'BBB': [dates[D - 1]], 'SPLT': [dates[D - 2]]}
with tempfile.TemporaryDirectory() as tmp:
    a = np.array(rows, dtype=np.float32)
    a.tofile(os.path.join(tmp, 'daily.bin'))
    json.dump({'v': 1, 'cols': ['sym', 'day', 'o', 'h', 'l', 'c', 'v'], 'symbols': syms, 'dates': dates, 'nifty': nifty, 'results': results}, open(os.path.join(tmp, 'daily.json'), 'w'))
    want = [(dates[t], sym) for t in range(D - 30, D) for sym in syms]
    f = i24.daily_facts(tmp, np.array([w[0] for w in want]), np.array([w[1] for w in want]))
    back = np.fromfile(os.path.join(tmp, 'daily.bin'), dtype=np.float32).reshape(-1, 7)
num = lambda v: None if not np.isfinite(v) else float(v)  # noqa: E731
out = {
    'dates': dates, 'nifty': nifty, 'results': results, 'symbols': syms,
    'candles': {sym: [[dates[int(r[1])], *[float(x) for x in r[2:]]] for r in back if int(r[0]) == s] for s, sym in enumerate(syms)},
    'features': list(f.columns),
    'rows': [{'day': w[0], 'sym': w[1], 'facts': [num(v) for v in f.iloc[i].values]} for i, w in enumerate(want)],
}
json.dump(out, open(os.path.join(here, '..', 'fixtures', 'daily-facts.json'), 'w'))
print(len(out['rows']), 'rows,', len(out['features']), 'facts')
