"""
Algo Lab iteration 27: how far TP2 scales. Iteration 26 picked TP2 (W on the day's best 50, 2R target) and its 15:09
re-check held. At ₹300 risk that is a few hundred rupees a month; the money is in size. This rides iteration 26's very C and
TP2 trades again (every draw and the untouched months), out by 15:09, at ₹300, ₹1k, ₹3k, ₹10k, ₹30k and ₹50k risk:

  * the result after the charges of that size (lib/ml/grid.ts ride at that quantity),
  * minus the market impact of the order: 1.25 x sqrt(position / the stock's daily turnover) in R (scripts/ml_wide.py
    IMPACT_K, the square-root rule desks use),
  * the capital the day's positions need at 5x intraday margin (both trades of a day counted as open together),
  * and how big each order is against the stock's daily turnover.

    python scripts/ml_iter27.py <dir> keep    <dir>/i26-<draw>.json (iteration 26's run) -> <dir>/i26-keep.json (C and TP2)
    python scripts/ml_iter27.py <dir> merge   <dir>/i26-keep.json + <dir>/i27-rows.json -> <dir>/i27.json

Rule fixed before the run: TP2 scales to a size if at that size (1) its decide R a month is at least 75% of its own at ₹300,
(2) it is above C's decide R a month at the same size in 4 of 5 draws, (3) its exam months make money, (4) its untouched
months (15+ trades) make money. The largest size that passes is the verdict, with its rupees a month and capital.
"""
import json
import os
import re
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import ml_iter22 as i22  # noqa: E402
import ml_iter26 as i26  # noqa: E402

ITERATION = 27
RISKS = [300, 1000, 3000, 10000, 30000, 50000]  # lib/ml/iter27Meta.ts I27_RISKS
PER_RISK = ['c', 'tp2', 'cPos', 'tp2Pos']       # lib/ml/iter27Meta.ts I27_PER_RISK
IMPACT_K, REF_PRICE, LEVERAGE = 1.25, 340, 5     # scripts/ml_wide.py
KEEP_R, MIN_UNTOUCHED, DRAWS = 0.75, 15, 4
VERSIONS = {'C': 'c', 'TP2': 'tp2'}
CHANGES = [
    'Built on iteration 26\'s pick TP2 (W on the day\'s best 50, 2R target), out by 15:09 as its re-check: the very trades C and TP2 took (every draw and the untouched months) ridden again from S3 at ₹300, ₹1k, ₹3k, ₹10k, ₹30k and ₹50k risk.',
    'Each size pays its own charges, and the market impact of its order: 1.25 × √(position ÷ the stock\'s daily turnover) in R. Capital = the day\'s positions ÷ 5 (intraday margin), both trades counted as open together.',
    'Rule fixed before the run: TP2 scales to a size if there its decide R a month is at least 75% of its own at ₹300, it beats C at the same size in 4 of 5 draws, and its exam and untouched months (15+ trades) make money. The largest such size is the verdict.',
]


def keep(d):
    got = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i26-(main|seed\d+)\.json$', f)
        if m:
            x = json.load(open(os.path.join(d, f)))
            got[m.group(1)] = {'period': x.get('period'), 'stocks': x.get('stocks'), 'stocksPerDay': x.get('stocksPerDay'),
                               'strategies': [s for s in x['strategies'] if s['id'] in VERSIONS],
                               'untouched': [u for u in x.get('untouched') or [] if u['id'] in VERSIONS]}
    if 'main' not in got:
        print('no iteration 26 run files: the S3 copy will be used')
        return
    json.dump(got, open(os.path.join(d, 'i26-keep.json'), 'w'))
    print('kept', ', '.join(sorted(got)))


def merge(d):
    keepd = json.load(open(os.path.join(d, 'i26-keep.json')))
    rows = json.load(open(os.path.join(d, 'i27-rows.json')))['rows']
    col = {(risk, k): i * len(PER_RISK) + j for i, risk in enumerate(RISKS) for j, k in enumerate(PER_RISK)}

    def turnover(x):
        v, p = x.get('avgVol'), x.get('priceRs')
        return v * min(p, REF_PRICE) if v and p and v > 0 and p > 0 else None

    def at(s, ver, risk):
        """the strategy's trades at this size: result after charges minus impact; with each trade's position and its share
        of turnover (a trade not found again is left out)"""
        tr, rk, pos, share = [], [], [], []
        for t, r in zip(s['trades'], s.get('ranks') or [[None, None]] * len(s['trades'])):
            x = rows.get(f'{t[1]}|{t[0]}|{t[2]}')
            if x is None:
                continue
            net, p = x['v'][col[(risk, VERSIONS[ver])]], x['v'][col[(risk, VERSIONS[ver] + 'Pos')]]
            if net is None or p is None:
                continue
            tv = turnover(x)
            imp = IMPACT_K * np.sqrt(p / tv) if tv else 0.0
            tr.append(list(t[:5]) + [net - imp] + list(t[6:]))
            rk.append(r)
            pos.append((t[0], p))
            share.append(p / tv if tv else np.nan)
        return {**s, 'trades': tr, 'ranks': rk}, pos, np.array(share, dtype=float)

    def strat(sh, sid):
        return next((y for y in keepd[sh]['strategies'] if y['id'] == sid), None)

    def unt(sid):
        return next((x for x in keepd['main'].get('untouched') or [] if x['id'] == sid), None)

    def dev_rm(s):
        df = i26.frame(s)
        return i22.summary(*i22.part(df, s['months'], 'dev'))['rMonth']

    table = []
    for risk in RISKS:
        for ver in VERSIONS:
            s, pos, share = at(strat('main', ver), ver, risk)
            u = unt(ver)
            uu = at(u, ver, risk)[0] if u else None
            draws = {sh: dev_rm(at(x, ver, risk)[0]) for sh in keepd if (x := strat(sh, ver)) is not None}
            row = i26.row_of(f'{ver}-{risk}', f'{ver} at ₹{risk:,} risk', f'{ver}\'s trades at ₹{risk:,} risk, out by 15:09, charges and impact of that size.',
                             i26.frame(s), s['months'], i26.frame(uu, uu.get('thr')) if uu else None, uu['months'] if uu else [], draws)
            daily = {}
            for day, p in pos:
                daily[day] = daily.get(day, 0.0) + p
            cap = np.array(list(daily.values())) / LEVERAGE if daily else np.array([0.0])
            ok = share[np.isfinite(share)]
            row.update({'risk': risk, 'version': ver,
                        'money': {'perMonth': round(row['all']['rMonth'] * risk)},
                        'capital': {'max': round(float(cap.max())), 'p95': round(float(np.quantile(cap, 0.95)))},
                        'orderShare': {'median': round(float(np.median(ok)), 6) if len(ok) else None, 'max': round(float(ok.max()), 6) if len(ok) else None}})
            table.append(row)
    by = {r['id']: r for r in table}
    base = by['TP2-300']['dev']['rMonth']
    versions = []
    for risk in RISKS:
        t, c = by[f'TP2-{risk}'], by[f'C-{risk}']
        beat = sum(1 for k, v in t['draws'].items() if k in c['draws'] and v > c['draws'][k])
        checks = [
            {'label': f'decide months: at least {KEEP_R:.0%} of its own R a month at ₹300', 'ok': base > 0 and t['dev']['rMonth'] >= KEEP_R * base},
            {'label': f'above C at the same size in {DRAWS} of {len(t["draws"])} draws (decide R a month)', 'ok': beat >= DRAWS},
            {'label': 'exam months make money', 'ok': t['exam']['n'] > 0 and t['exam']['sumR'] > 0},
            {'label': f'untouched months ({MIN_UNTOUCHED}+ trades) make money', 'ok': t['untouched']['n'] >= MIN_UNTOUCHED and t['untouched']['sumR'] > 0},
        ]
        versions.append({'id': t['id'], 'name': t['name'], 'checks': checks, 'pass': all(x['ok'] for x in checks), 'drawsBeating': beat})
    ok = [v for v in versions if v['pass']]
    top = max(ok, key=lambda v: by[v['id']]['risk']) if ok else None
    fits = [r for r in RISKS if by[f'TP2-{r}']['capital']['max'] <= 20_000]
    fit = max(fits) if fits else None
    if top:
        b = by[top['id']]
        msg = (f'TP2 scales up to ₹{b["risk"]:,} risk a trade: {b["dev"]["rMonth"]:+.2f}R a month on the decide months ({b["dev"]["rMonth"] / base:.0%} of its ₹300 edge), '
               f'about ₹{b["money"]["perMonth"]:,} a month overall, needing up to ₹{b["capital"]["max"]:,} of capital (95% of days ₹{b["capital"]["p95"]:,}).')
    else:
        msg = 'No size passes the rule, not even ₹300 (see the checks).'
    if fit:
        f = by[f'TP2-{fit}']
        msg += f' With ₹20,000 today: up to ₹{fit:,} risk (about ₹{f["money"]["perMonth"]:,} a month, capital up to ₹{f["capital"]["max"]:,}).'
    else:
        msg += ' With ₹20,000 today not even ₹300 risk fits every day.'
    out = {'iteration': ITERATION, 'changes': CHANGES, 'table': table, 'versions': versions,
           'verdict': {'pick': top['id'] if top else None, 'outcome': 'scales' if top else 'does-not-scale', 'message': msg, 'fitsToday': fit},
           'draws': sorted(keepd), 'risks': RISKS, 'period': keepd['main'].get('period'), 'stocks': keepd['main'].get('stocks')}
    json.dump(out, open(os.path.join(d, 'i27.json'), 'w'))
    print(msg)


if __name__ == '__main__':
    {'keep': keep, 'merge': merge}[sys.argv[2]](sys.argv[1])
