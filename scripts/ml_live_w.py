"""
Algo Live, the TP2 model (iteration 26's pick): trains the models that trade THIS month and exports them for the live
engine (lib/algoLive/model.ts, lib/algoLive/dailyList.ts), as Algo Lab's walk-forward trained them for each month it tested.

    python scripts/ml_live_w.py <dir> [YYYY-MM]   reads <dir>/grid.* (Algo Lab iteration 26's dataset, "grid-i26": it has the
                                                  2R column nbSx2) and <dir>/daily.* ("daily-i26"), writes <dir>/live-model.json

TP2: iteration 10's setup on ₹250-1000 stocks (W), traded only on the day's best 50 of a list ranked before the open, with
the target at 2R:
  * F: short only, entries 09:35-10:55 on 10-minute closes, stop ½ the usual daily range, target 1 usual daily range (2R),
    first come first served, at most 2 a day (or 4: the page switches; iteration 28), sized by risk (the page's ₹ a trade; tested at ₹300); out by 15:09 live;
  * the list: before the open every stock on the day list is scored from its daily facts (yesterday's close and today's
    opening gap: scripts/ml_iter24.py daily_facts) by the list model, and only the best 50 may be traded;
  * the intraday models (5, averaged) learn F's own outcome (nbS) on the TRAIN_MONTHS before the 3 validation months, as
    ml_live.py; the bar is the one that made the most on those 3 months with the list and the 2R target (realistic fills),
    using the walk-forward list of those months; if none made money, it stands aside;
  * the list model learns, as in the walk-forward, the average realistic result of F's bracket that morning (clipped at
    ±1.5R) from the 36 months before this one.
Both are exported as plain trees, with parity rows (and, for the list, the facts themselves, so the check can prove the live
engine works the daily facts out exactly as Python did: scripts/ml-live-check.ts).
The narrow and wide models (ml_live.py, ml_live_wide.py) are not touched by this script.
"""
import datetime
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import ml_walkforward as ml  # noqa: E402
import ml_wide as mw  # noqa: E402
import ml_iter24 as i24  # noqa: E402
from ml_live import export_model, predict_exported, PARITY_ROWS  # noqa: E402

STRATEGY = 'tp2'
ITERATION = 26
STRATEGY_NAME = 'TP2: W on the day\'s best 50, 2R target'
UNIVERSE = 'w'
CAP = 2                    # the default; the page can switch TP2 to any of CAPS (iteration 28: 4 a day passed)
CAPS = [2, 4]
LIST_TOP = 50
TARGET_ADR = 1.0           # 2R: the stop is ½ the usual daily range
TARGET_COL = 'nbSx2'       # lib/ml/iter26Meta.ts I26_TARGET_COLS
LIST_CLIP = 1.5
LIST_SEED = 2400           # iteration 24 / 26's list seed (main draw)
LIST_PARITY = 300
STRAT = {**ml._REAL, 'id': STRATEGY, 'S': TARGET_COL, 'targetAdr': TARGET_ADR, 'cap': CAP, 'listTop': LIST_TOP, 'listCol': 'listRank'}


def allowed(part, pl, ps, st):
    """ml_walkforward's limits, then only the day's best LIST_TOP (a stock-day without a rank is out)"""
    pl, ps = mw.allowed(part, pl, ps, st)
    out = ~(part[st['listCol']].values <= st['listTop'])
    pl[out] = -np.inf
    ps[out] = -np.inf
    return pl, ps


def list_model(d, df, head, month):
    """this month's list model: trained on every stock-day of the LIST_TRAIN_MONTHS months before `month`; with the facts'
    names (their order), parity rows and the raw facts of a sample of the newest days"""
    from sklearn.ensemble import HistGradientBoostingRegressor
    w = df[(df['slot'] >= i24.F_FIRST) & (df['slot'] <= i24.F_LAST)]
    sd = w.groupby(['date', 'sym'], sort=False)['nbSx'].mean().rename('quality').reset_index()
    dates, symbols = np.array(head['dates']), np.array(head['symbols'])
    sd['day'] = dates[sd['date'].values]
    sd['month'] = sd['day'].str.slice(0, 7)
    facts = i24.daily_facts(d, sd['day'].values, symbols[sd['sym'].values])
    feats = list(facts.columns)
    X = facts.values.astype(np.float32)
    y = np.clip(sd['quality'].values.astype(np.float32), -LIST_CLIP, LIST_CLIP)
    months = sorted(sd['month'].unique())
    lo = [m for m in months if m < month][-i24.LIST_TRAIN_MONTHS:]
    fit = np.isin(sd['month'].values, lo) & np.isfinite(y)
    idx = np.flatnonzero(fit)
    rng = np.random.default_rng(LIST_SEED)
    if len(idx) > 400_000:
        idx = rng.choice(idx, 400_000, replace=False)
    mdl = HistGradientBoostingRegressor(max_iter=200, learning_rate=0.05, min_samples_leaf=300, l2_regularization=1.0,
                                        random_state=int(rng.integers(1e9))).fit(X[idx], y[idx])
    exp = export_model(mdl)
    last = sd['day'].values >= sorted(sd['day'].unique())[-20]  # the newest 20 sessions
    pool = np.flatnonzero(last)
    pick = np.random.default_rng(2).choice(pool, min(LIST_PARITY, len(pool)), replace=False)
    sk = mdl.predict(X[pick])
    worst = max((abs(predict_exported([exp], X[r].astype(np.float64)) - float(sk[j])) for j, r in enumerate(pick)), default=0.0)
    ml.log('list model: trained on', lo[0] if lo else None, '-', lo[-1] if lo else None, 'rows', int(len(idx)), 'parity', worst)
    if worst > 1e-4:
        raise SystemExit('the exported list trees do not reproduce sklearn')
    num = lambda v: None if not np.isfinite(v) else float(v)  # noqa: E731
    return {
        'top': LIST_TOP, 'features': feats, 'train': [lo[0], lo[-1]] if lo else None, 'models': [exp],
        'parity': {'rows': [[num(v) for v in X[r]] for r in pick], 'pred': [float(p) for p in sk],
                   'days': [str(sd['day'].values[r]) for r in pick], 'syms': [str(symbols[int(sd['sym'].values[r])]) for r in pick],
                   'worst': worst},
    }


def main(d, month=None):
    ml.MAX_PER_DAY = max(CAPS)
    ml.MAX_PER_SIDE = max(CAPS)
    head, df = ml.load(d)
    if TARGET_COL not in df.columns:
        raise SystemExit(f'the dataset has no {TARGET_COL}: it must be Algo Lab iteration 26\'s ("grid-i26")')
    month = month or datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=5, minutes=30))).strftime('%Y-%m')
    # the walk-forward list of every day (out of sample), for the validation months' bar
    ranks, _, info = i24.list_ranks(d, df, head, LIST_SEED)
    df = df.merge(ranks[['date', 'sym', 'rank']].rename(columns={'rank': 'listRank'}), on=['date', 'sym'], how='left')
    df = ml.add_ranks(df)
    feats = [f['k'] for f in head['features']] + [c + '_rk' for c in ml.RANKED]
    X = df[feats].values.astype(np.float32)
    months = sorted(m for m in df['month'].unique() if m >= ml.DECIDE_FROM)
    ti = months.index(month) if month in months else len(months)
    if month not in months and months and month < months[-1]:
        raise SystemExit(f'{month} is before the last month of the data ({months[-1]})')
    mi = df['month'].map({m: i for i, m in enumerate(months)}).fillna(-1).astype(int).values
    fitm = (mi >= max(0, ti - ml.VAL_MONTHS - ml.TRAIN_MONTHS)) & (mi < ti - ml.VAL_MONTHS)
    val = (mi >= ti - ml.VAL_MONTHS) & (mi < ti)
    st = STRAT
    cols = np.array([i for i, f in enumerate(feats) if f not in ml.MARKET])
    y = df[st['yS']].clip(-3, 3).values.astype(np.float32)
    ml.log('TP2 live model for', month, 'train', months[max(0, ti - ml.VAL_MONTHS - ml.TRAIN_MONTHS)], '-', months[ti - ml.VAL_MONTHS - 1],
           'bar on', months[ti - ml.VAL_MONTHS], '-', months[ti - 1], 'rows', int(fitm.sum()))
    ens = ml.fit(X, y, fitm, ti + 500, cols)
    vpart = df.loc[val]
    vs = ens.predict(X[val])
    vl = np.full(len(vs), -np.inf)
    vl, vs = allowed(vpart, vl, vs, st)
    # the same trees, a bar for each cap (chosen on the 3 months before with that cap, as iteration 28 did)
    caps = {}
    for c in CAPS:
        stc = {**st, 'cap': c}
        t_c, s_c = ml.choose_bar(vpart, vl, vs, stc)
        ok_c = t_c is not None and s_c > 0
        tr_c = ml.pick_dir(vpart, vl, vs, t_c, stc) if ok_c else None
        caps[str(c)] = {'threshold': None if not ok_c else float(t_c), 'standAside': not ok_c,
                        'valTrades': 0 if tr_c is None else int(len(tr_c)), 'valR': None if tr_c is None or not len(tr_c) else round(float(tr_c['net'].mean()), 4)}
        ml.log('cap', c, 'bar', t_c, 'made', s_c, 'on', caps[str(c)]['valTrades'], 'validation trades', 'TRADE' if ok_c else 'STAND ASIDE')
    thr, ok = caps[str(CAP)]['threshold'], not caps[str(CAP)]['standAside']
    vtr = ml.pick_dir(vpart, vl, vs, thr, {**st, 'cap': CAP}) if ok else None
    lst = list_model(d, df, head, month)

    models = [export_model(m) for m in ens.models]
    gain = np.zeros(len(feats))
    ml.add_gain(gain, ens.models, cols)
    labels = {f['k']: f['l'] for f in head['features']}
    for c in ml.RANKED:
        labels[c + '_rk'] = f"Rank vs other stocks: {labels.get(c, c)} (0 = lowest, 1 = highest)"
    facts = [{'f': f, 'label': labels.get(f, f), 'share': sh} for f, sh in (ml.top_facts(gain, feats, 15) or [])]
    pool = np.flatnonzero(mi == ti) if (mi == ti).any() else np.flatnonzero(val)
    pick = np.random.default_rng(1).choice(pool, min(PARITY_ROWS, len(pool)), replace=False)
    sk = ens.predict(X[pick])
    worst = 0.0
    for j, r in enumerate(pick):
        worst = max(worst, abs(predict_exported(models, X[r, cols].astype(np.float64)) - float(sk[j])))
    ml.log('parity: exported trees vs sklearn, worst difference', worst)
    print(f'::notice title=Python parity::exported trees vs sklearn on {len(pick)} rows: worst {worst}; list {lst["parity"]["worst"]}; bars ' + ', '.join(f'{c} a day {v["threshold"]} ({v["valTrades"]} trades)' for c, v in caps.items()), flush=True)
    if worst > 1e-4:
        raise SystemExit('the exported trees do not reproduce sklearn')
    out = {
        'v': 1, 'strategy': STRATEGY, 'iteration': ITERATION, 'strategyName': STRATEGY_NAME, 'universe': UNIVERSE, 'month': month,
        'createdAt': int(datetime.datetime.now().timestamp() * 1000),
        'code': os.environ.get('GITHUB_SHA'), 'runId': head.get('runId'), 'dataTo': head.get('to'),
        'train': [months[max(0, ti - ml.VAL_MONTHS - ml.TRAIN_MONTHS)], months[ti - ml.VAL_MONTHS - 1]],
        'val': [months[ti - ml.VAL_MONTHS], months[ti - 1]],
        'features': [feats[i] for i in cols],
        'ranked': ml.RANKED,
        'threshold': None if not ok else float(thr), 'standAside': not ok,
        'valTrades': 0 if vtr is None else int(len(vtr)), 'valR': None if vtr is None or not len(vtr) else round(float(vtr['net'].mean()), 4),
        'valDays': int(vpart['day'].nunique()),
        'facts': facts, 'shares': ml.all_shares(gain, feats), 'factLabels': labels,
        'caps': caps,
        'rules': {'firstSlot': st['firstSlot'], 'lastSlot': st['lastSlot'], 'cap': CAP, 'stopAdr': 0.5, 'targetAdr': TARGET_ADR, 'exitSlot': 354, 'riskInr': ml.RISK},
        'list': lst,
        'models': models,
        'parity': {'rows': [[None if not np.isfinite(v) else float(v) for v in X[r, cols]] for r in pick[:60]],
                   'pred': [float(p) for p in sk[:60]], 'days': [str(df['day'].values[r]) for r in pick[:60]],
                   'syms': [head['symbols'][int(df['sym'].values[r])] for r in pick[:60]], 'slots': [int(df['slot'].values[r]) for r in pick[:60]],
                   'worst': worst},
    }
    with open(os.path.join(d, 'live-model.json'), 'w') as f:
        json.dump(out, f, allow_nan=False)
    ml.log('written', os.path.join(d, 'live-model.json'), 'trees', sum(len(m['trees']) for m in models), 'list trees', len(lst['models'][0]['trees']), info)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'ml-data', sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else None)
