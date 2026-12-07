"""
One-off check (not an iteration): does a month's bar predict how that month goes, for iteration 10 (N1055)?
    python scripts/check_bar.py <dir> <shard>
Prints one line per month: bar, trades, R a trade, R total, and the bar vs the median of every earlier month's bar.
"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import ml_walkforward as ml
import ml_iter20 as i20

d, shard = sys.argv[1], sys.argv[2]
i20.configure(shard)
ml.STRATEGIES = [s for s in ml.STRATEGIES if s['id'] == 'N1055']
ml.UNTOUCHED = []
ml.main(d)
res = json.load(open(os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')))
s = res['strategies'][0]
net = {}
for t in s['trades']:
    net.setdefault(t[0][:7], []).append(float(t[5]))
rows, past = [], []
print('BARTABLE month | bar | trades | R/trade | R total | bar / median of earlier bars')
for m in s['months']:
    thr = m.get('thr')
    x = net.get(m['month'], [])
    rel = (thr / float(np.median(past))) if (thr and past) else None
    print(f"BARROW {shard} {m['month']} {thr if thr is not None else 'none'} {len(x)} {np.mean(x) if x else 0:.3f} {sum(x):.2f} {rel if rel is not None else 'na'}")
    if thr:
        rows.append((m['month'], thr, len(x), float(np.mean(x)) if x else 0.0, sum(x), rel))
        past.append(thr)
r = [x for x in rows if x[2] > 0]
if len(r) > 8:
    import pandas as pd
    df = pd.DataFrame(r, columns=['m', 'thr', 'n', 'avg', 'sum', 'rel'])
    print('BARSTAT', shard, 'months', len(df), 'spearman bar~R/trade', round(df['thr'].corr(df['avg'], method='spearman'), 3),
          'bar~R total', round(df['thr'].corr(df['sum'], method='spearman'), 3),
          'bar~trades', round(df['thr'].corr(df['n'], method='spearman'), 3))
    q = df['rel'].dropna()
    lo = df[df['rel'] < 0.8]; hi = df[df['rel'] >= 0.8]
    print('BARSTAT', shard, 'months with bar < 0.8x earlier median:', len(lo), 'R/trade', round(lo['sum'].sum() / max(1, lo['n'].sum()), 3), 'R total', round(lo['sum'].sum(), 1),
          '| other months:', len(hi), 'R/trade', round(hi['sum'].sum() / max(1, hi['n'].sum()), 3), 'R total', round(hi['sum'].sum(), 1))
