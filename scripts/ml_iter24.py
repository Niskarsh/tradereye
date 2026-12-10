"""
Algo Lab iteration 24: the daily list. Iteration 22 widened the pool (W: iteration 10's setup on every ₹250-1000 stock, ₹300
risk, 2 a day). This one shrinks it again to the stocks where that edge lives: before each day, every stock is scored on
facts known before the open (daily candles and the opening gap), and W trades only the day's best 30 / 50 / 100.

    python scripts/ml_iter24.py <dir> <main|seed2..5>   writes <dir>/i24-<shard>.json   (one walk-forward draw)
    python scripts/ml_iter24.py <dir> merge             writes <dir>/i24.json           (weights, the rule)

The list model learns, walk-forward, how good W's short was on a stock that morning (the average realistic-fill result of
F's bracket over 09:35-10:55, every close, whether W traded it or not), from that stock's daily facts. Its ranks are
out-of-sample for every day (the untouched months from a model frozen on the decide months). W's own models, bars and
cap are unchanged: the list only decides which stocks W may trade. A random list of 50 shows whether a smaller list helps
by itself. ml_walkforward.py and lib/ml/grid.ts are not changed.
"""
import json
import math
import os
import re
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(__file__))
import ml_walkforward as ml  # noqa: E402
import ml_wide as mw  # noqa: E402
import ml_iter22 as i22  # noqa: E402

ITERATION = 24
SHARDS = ['main', 'seed2', 'seed3', 'seed4', 'seed5']
SIZES = [30, 50, 100]
RANDOM_SIZE = 50
F_FIRST, F_LAST = 20, 100
LIST_TRAIN_MONTHS, LIST_REFIT, LIST_MIN_MONTHS = 36, 3, 9
SEED = 2400
RULE = {'better': 0.02, 't': 2.0, 'minDev': 150, 'keep': 0.9, 'minExam': 15, 'minUntouched': 15, 'draws': 4}
CHANGES = [
    'Built on iteration 22\'s pick, W: iteration 10\'s setup exactly as Algo Live trades it on every ₹250–1000 stock (₹300 risk, first 2 a day, realistic fills). Widen the pool to find where the edge lives, then shrink it to those stocks.',
    'Before each day, every stock is scored on facts known before the open (its daily candles to yesterday and today\'s opening gap): a walk-forward model of how good W\'s short was on that stock that morning (F\'s bracket at every close 09:35–10:55, whether W traded it or not). W then trades only the day\'s best 30, 50 or 100; its own models, bars and cap are unchanged.',
    'A random list of 50 a day beside them: a smaller list alone must not explain any gain. A weights table shows which daily facts mark the stocks where the edge lives.',
    'Rule fixed before the run, each list against W on the full list: decide months +0.02R a trade or more above W with t 2+ (150+ trades) and at least 90% of W\'s R a month; exam months (15+ trades) at least W\'s R a month; untouched months (15+ trades) profitable and at least W\'s R a trade; above W\'s R a trade in 4 of 5 training draws; above the random list of 50. Of those, the most R a month wins.',
]


# ---- the daily facts, known before the open -----------------------------------------------------------------------------

def daily_facts(d, days, syms):
    """one row per (day, symbol) wanted: the facts at yesterday's close (scripts/ml_iter23.py daily_features) and today's
    opening gap, from the daily candles (daily.bin)"""
    import ml_swing as sw
    import ml_iter23 as i23
    dt = sw.Data(d)
    res = sw.results_flags(dt)
    ind = i23.daily_indicators(dt, res)
    di = {str(x): i for i, x in enumerate(dt.dates)}
    si = {s: i for i, s in enumerate(dt.symbols)}
    t = np.array([di.get(x, -1) for x in days])
    s = np.array([si.get(x, -1) for x in syms])
    ok = (t >= 1) & (s >= 0)
    out = pd.DataFrame(index=np.arange(len(days)))
    if ok.any():
        f = i23.daily_features(dt, ind, res, t[ok] - 1, s[ok])
        f['gapU'] = (dt.f['o'][t[ok], s[ok]] - dt.f['c'][t[ok] - 1, s[ok]]) / ind['adr'][t[ok] - 1, s[ok]]
        f['resultsToday'] = res[t[ok], s[ok]].astype(float)  # a results day is announced before the open
        f.index = np.flatnonzero(ok)
        out = out.join(f)
    return out


def list_ranks(d, df, head, seed):
    """every stock-day's out-of-sample rank in its day's list (1 = best): walk-forward on the months before (the untouched
    months from a model frozen on the decide months); NaN where no model existed yet"""
    from sklearn.ensemble import HistGradientBoostingRegressor
    w = df[(df['slot'] >= F_FIRST) & (df['slot'] <= F_LAST)]
    sd = w.groupby(['date', 'sym'], sort=False)['nbSx'].mean().rename('quality').reset_index()
    dates, symbols = np.array(head['dates']), np.array(head['symbols'])
    sd['day'] = dates[sd['date'].values]
    sd['month'] = sd['day'].str.slice(0, 7)
    facts = daily_facts(d, sd['day'].values, symbols[sd['sym'].values])
    feats = list(facts.columns)
    X = facts.values.astype(np.float32)
    y = sd['quality'].values.astype(np.float32)
    y = np.clip(y, -1.5, 1.5)
    months = sorted(sd['month'].unique())
    pred = np.full(len(sd), np.nan)
    rng = np.random.default_rng(seed)
    model, fit_at = None, None
    mvec = sd['month'].values

    def fit(mask):
        idx = np.flatnonzero(mask & np.isfinite(y))
        if len(idx) < 3000:
            return None
        if len(idx) > 400_000:
            idx = rng.choice(idx, 400_000, replace=False)
        return HistGradientBoostingRegressor(max_iter=200, learning_rate=0.05, min_samples_leaf=300, l2_regularization=1.0,
                                             random_state=int(rng.integers(1e9))).fit(X[idx], y[idx])
    for i, m in enumerate(months):
        if i < LIST_MIN_MONTHS:
            continue
        if fit_at is None or i - fit_at >= LIST_REFIT:
            lo = months[max(0, i - LIST_TRAIN_MONTHS)]
            mdl = fit((mvec >= lo) & (mvec < m))
            if mdl is not None:
                model, fit_at = mdl, i
        if model is not None:
            sel = mvec == m
            pred[sel] = model.predict(X[sel])
    # the first months (no history yet) and the untouched months: a model frozen on the decide months
    dev = (mvec >= months[min(LIST_MIN_MONTHS, len(months) - 1)]) & (mvec < ml.EXAM_FROM)
    frozen = fit(dev)
    if frozen is not None:
        sel = ~np.isfinite(pred)
        if sel.any():
            pred[sel] = frozen.predict(X[sel])
    sd['score'] = pred
    sd['rank'] = sd.groupby('date')['score'].rank(ascending=False, method='first')
    sd['randRank'] = sd.assign(_r=rng.random(len(sd))).groupby('date')['_r'].rank(method='first')
    weights = None
    try:
        import ml_iter23 as i23
        wf = facts.assign(month=mvec, good=(sd['quality'].values > 0).astype(float))
        weights = i23.weights(wf, feats, 'good', ml.EXAM_FROM)
    except Exception:  # noqa: BLE001
        weights = None
    return sd[['date', 'sym', 'rank', 'randRank']], weights, {'stocksPerDay': round(float(sd.groupby('date').size().mean()), 1)}


def strategies():
    base = {**ml._REAL}
    out = [{**base, 'id': 'W', 'name': 'W: ₹250–1000, every stock (the full list)', 'desc': 'Iteration 22\'s pick: F as Algo Live trades it on every ₹250–1000 stock.'}]
    for k in SIZES:
        out.append({**base, 'id': f'L{k}', 'listTop': k, 'name': f'W on the day\'s best {k} (daily list)', 'desc': f'W, trading only the {k} stocks the daily list ranked best before the open.'})
    out.append({**base, 'id': f'R{RANDOM_SIZE}', 'randTop': RANDOM_SIZE, 'name': f'W on a random {RANDOM_SIZE} a day', 'desc': 'W on a list of the same size picked at random: a smaller list alone.'})
    return out


def allowed(part, pl, ps, st):
    pl, ps = mw.allowed(part, pl, ps, st)
    for key, col in (('listTop', 'listRank'), ('randTop', 'randRank')):
        if st.get(key) and col in part.columns:
            out = ~(part[col].values <= st[key])  # NaN rank (no list that day) = out
            pl[out] = -np.inf
            ps[out] = -np.inf
    return pl, ps


EXTRA = {}


def configure(shard):
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.MAX_PER_DAY = 2
    ml.MAX_PER_SIDE = 2
    ml.allowed = allowed
    ml.SHARD = shard
    ml.SEED_OFF = 0 if shard == 'main' else int(shard.replace('seed', '') or 0)
    ml.STRATEGIES = strategies()
    ml.LOCKED = 'W'
    ml.VOL_ORDER = []
    ml.UNTOUCHED = [s['id'] for s in ml.STRATEGIES]
    ml._UNTOUCHED_MODELS.clear()
    ml._LOOKUP.clear()
    load0 = mw._load

    def load(d):
        head, df = load0(d)
        ranks, weights, info = list_ranks(d, df, head, SEED + ml.SEED_OFF)
        EXTRA.update({'weights': weights, **info})
        df = df.merge(ranks.rename(columns={'rank': 'listRank'}), on=['date', 'sym'], how='left')
        ml.log('daily list', info, 'ranked stock-days', int(np.isfinite(df['listRank']).sum()))
        return head, df
    ml.load = load


def run(d, shard):
    if shard not in SHARDS:
        raise SystemExit(f'unknown shard {shard}')
    configure(shard)
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))
    keep = {'shard': shard, 'runId': res.get('runId'), 'period': res.get('period'), 'stocks': res.get('stocks'), **EXTRA,
            'strategies': [{'id': s['id'], 'name': s['name'], 'desc': s.get('desc'), 'trades': s['trades'], 'months': [m['month'] for m in s['months']]} for s in res['strategies']],
            'untouched': [{'id': u['id'], 'trades': u.get('trades') or [], 'months': [m['month'] if isinstance(m, dict) else m for m in u.get('months') or []]}
                          for u in res.get('untouched') or []]}
    json.dump(keep, open(os.path.join(d, f'i24-{shard}.json'), 'w'))
    os.remove(made)


def merge(d):
    got = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i24-(main|seed\d+)\.json$', f)
        if m:
            got[m.group(1)] = json.load(open(os.path.join(d, f)))
    if 'main' not in got:
        raise SystemExit('the main draw is missing')
    main = got['main']
    rows = []
    for s in main['strategies']:
        df = i22.frame(s['trades'])
        months = s['months']
        u = next((x for x in main.get('untouched') or [] if x['id'] == s['id']), None)
        row = {'id': s['id'], 'name': s['name'], 'desc': s.get('desc'),
               'dev': i22.summary(*i22.part(df, months, 'dev')), 'exam': i22.summary(*i22.part(df, months, 'exam')),
               'shadow': i22.summary(*i22.part(df, months, 'shadow')), 'all': i22.summary(df, months),
               'untouched': i22.summary(i22.frame(u['trades']), u['months']) if u else i22.summary(i22.frame([]), []),
               'byMonth': {k: round(float(v), 2) for k, v in df.groupby('month')['net'].sum().items()} if len(df) else {}, 'draws': {}}
        for sh, r in got.items():
            x = next((y for y in r['strategies'] if y['id'] == s['id']), None)
            if x is not None:
                row['draws'][sh] = i22.summary(*i22.part(i22.frame(x['trades']), x['months'], 'dev'))['netR']
        row['money'] = {'perMonth': round(row['all']['rMonth'] * 300)}
        rows.append(row)
    by = {r['id']: r for r in rows}
    w, rnd = by['W'], by.get(f'R{RANDOM_SIZE}')
    versions = []
    for r in rows:
        if not r['id'].startswith('L'):
            continue
        beat = sum(1 for k, v in r['draws'].items() if k in w['draws'] and v > w['draws'][k])
        checks = [
            {'label': f'decide months: +{RULE["better"]}R a trade or more above W, t {RULE["t"]}+, {RULE["minDev"]}+ trades',
             'ok': r['dev']['netR'] >= w['dev']['netR'] + RULE['better'] and r['dev']['t'] >= RULE['t'] and r['dev']['n'] >= RULE['minDev']},
            {'label': f'decide months: at least {round(RULE["keep"] * 100)}% of W\'s R a month', 'ok': r['dev']['rMonth'] >= RULE['keep'] * w['dev']['rMonth']},
            {'label': f'exam months ({RULE["minExam"]}+ trades): at least W\'s R a month', 'ok': r['exam']['n'] >= RULE['minExam'] and r['exam']['rMonth'] >= w['exam']['rMonth']},
            {'label': f'untouched months ({RULE["minUntouched"]}+ trades): profitable and at least W\'s R a trade',
             'ok': r['untouched']['n'] >= RULE['minUntouched'] and r['untouched']['sumR'] > 0 and r['untouched']['netR'] >= w['untouched']['netR']},
            {'label': f'above W\'s R a trade in {RULE["draws"]} of {len(r["draws"])} training draws', 'ok': beat >= RULE['draws']},
            {'label': f'above the random list of {RANDOM_SIZE} (decide R a trade)', 'ok': rnd is None or r['dev']['netR'] > rnd['dev']['netR']},
        ]
        versions.append({'id': r['id'], 'name': r['name'], 'checks': checks, 'pass': all(c['ok'] for c in checks), 'drawsBeating': beat})
    passed = [v for v in versions if v['pass']]
    best = max(passed, key=lambda v: by[v['id']]['all']['rMonth']) if passed else None
    if best:
        b = by[best['id']]
        msg = (f'{best["name"]} beats W on the full list: {b["dev"]["netR"]:+.2f}R a trade vs {w["dev"]["netR"]:+.2f}R on the decide months, '
               f'{b["all"]["rMonth"]:+.2f}R a month vs {w["all"]["rMonth"]:+.2f}R (about ₹{b["money"]["perMonth"]:,} a month at ₹300 risk).')
    else:
        near = max(versions, key=lambda v: (sum(c['ok'] for c in v['checks']), by[v['id']]['all']['rMonth'])) if versions else None
        msg = 'No daily list beats W on the full list: keep the full list (a shorter list would still cut the work at each close).'
        if near:
            msg += f' Closest: {near["name"]} (failed: ' + ', '.join(c['label'] for c in near['checks'] if not c['ok']) + ').'
    out = {'table': rows, 'versions': versions, 'rule': RULE, 'control': 'W', 'draws': sorted(got),
           'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
           'weights': main.get('weights'), 'stocksPerDay': main.get('stocksPerDay'), 'period': main.get('period'), 'stocks': main.get('stocks')}
    json.dump(out, open(os.path.join(d, 'i24.json'), 'w'))
    ml.log('verdict', msg)


if __name__ == '__main__':
    if sys.argv[2] == 'merge':
        merge(sys.argv[1])
    else:
        run(sys.argv[1], sys.argv[2])
