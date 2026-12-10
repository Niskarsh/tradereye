"""
Algo Lab iteration 26: refining W on the daily list. Iteration 24 ranked every ₹250-1000 stock before the open and let W
(iteration 10's setup, ₹300 risk, 2 a day) trade only the day's best 50: about the same edge as the full list, a much
smaller pool to score at each close and shallower drops. This iteration keeps that as the control (C) and tests four things
on top of it, each against C with a rule fixed before the run:

  1. what the list learns: R50 = the same list, its model learning W's short result with the clip widened from ±1.5R to ±3R
     (the clip W's own models use), so stocks whose shorts run far count fully instead of being capped;
  2. a harder bar for the second slot: S = the first trade may be any of the 50, the second only a top-20 stock (on C and R50);
     and the target: TP2 / TP3 = C's very same signals and bar recipe with the target at 2R / 3R (1 / 1.5 usual daily
     ranges) instead of 1R; the stop stays ½ the range (1R), realistic fills as nbSx (dataset columns nbSx2 / nbSx3);
  3. sizing, on the best of 1-2 (picked on the decide months by the rule): two sets of steps, A never above ₹300
     (rank 1-30 1x, 31-50 0.75x) and B (rank 1-10 1.5x, 11-30 1x, 31-50 0.75x), each sized by the morning rank, by how far
     the signal cleared its bar (thirds, cut on earlier months only) or by both (the average): 6 versions;
  4. cutting size in losing streaks, on the best of 3: half size while the last 20 / 10 / 5 trades (from earlier days) are
     net negative, back to normal once they are not.

    python scripts/ml_iter26.py <dir> <main|seed2..5>   writes <dir>/i26-<shard>.json   (one walk-forward draw)
    python scripts/ml_iter26.py <dir> merge             writes <dir>/i26.json           (sizing, streaks, the rule)

1 and 2 change which trades are taken (models rerun); 3 and 4 only change the size of the same trades, so they are applied
to each draw's trades in merge. Results are in R of ₹300 (a 1.5x trade that loses its stop is -1.5R).
ml_walkforward.py, ml_wide.py and ml_iter24.py are not changed.
"""
import json
import os
import re
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(__file__))
import ml_walkforward as ml  # noqa: E402
import ml_wide as mw  # noqa: E402
import ml_iter22 as i22  # noqa: E402
import ml_iter24 as i24  # noqa: E402

ITERATION = 26
SHARDS = ['main', 'seed2', 'seed3', 'seed4', 'seed5']
LIST_SIZE = 50
SLOT2_TOP = 20
CLIP_HIT, CLIP_R = 1.5, 3.0  # iteration 24's list label clip, and the wider one (W's own models)
SEED = 2400  # iteration 24's: C's list is built exactly as iteration 24's
RANK_STEPS = {'A': [(30, 1.0), (50, 0.75)], 'B': [(10, 1.5), (30, 1.0), (50, 0.75)]}
SIGNAL_STEPS = {'A': (0.75, 1.0, 1.0), 'B': (0.75, 1.0, 1.5)}  # bottom, middle, top third of how far the signal cleared its bar
MIN_PRIOR = 30  # earlier trades needed to cut the signal into thirds (before that: 1x)
STREAKS = [20, 10, 5]
STREAK_SIZE = 0.5
RULE = {'minDev': 150, 'minExam': 15, 'minUntouched': 15, 'draws': 4}
CHANGES = [
    'Built on iteration 24: W (iteration 10\'s setup on ₹250–1000, ₹300 risk, 2 a day) on the day\'s best 50, ranked before the open, is the control C: about the same edge as the full list, a much smaller pool to score at each close.',
    'What the list learns: R50 is the same list with its label clip widened from ±1.5R to ±3R (as W\'s own models), so stocks whose shorts run far count fully.',
    'A harder bar for the second slot: the first trade of the day may be any of the 50, the second only a top-20 stock (on C and on R50).',
    'The target: TP2 / TP3 are C\'s same signals with the target at 2R / 3R (1 / 1.5 usual daily ranges) instead of 1R; the stop stays 1R.',
    'Sizing on the best of those (picked on the decide months by the rule): A never above ₹300 (rank 1–30 1×, 31–50 0.75×) and B (rank 1–10 1.5×, 11–30 1×, 31–50 0.75×), each by the morning rank, by how far the signal cleared its bar (thirds, cut on earlier months only) or both (the average).',
    'Losing streaks, on the best sizing: half size while the last 20 / 10 / 5 trades (from earlier days) are net negative, back to normal once they are not.',
    'Rule fixed before the run, each against C (R of ₹300): decide months more R a month, t at least C\'s, 150+ trades; exam months (15+ trades) at least C\'s R a month; untouched months (15+ trades) profitable; above C\'s decide R a month in 4 of 5 training draws; sizing and streak versions also no deeper drop than C. Of those that pass, the most R a month wins; if none, C stays.',
]


# ---- the daily lists ------------------------------------------------------------------------------------------------------

def walk(X, y, mvec, months, rng):
    """iteration 24's walk-forward list model (same steps, so the same random draws give the same ranks)"""
    from sklearn.ensemble import HistGradientBoostingRegressor
    pred = np.full(len(y), np.nan)
    model, fit_at = None, None

    def fit(mask):
        idx = np.flatnonzero(mask & np.isfinite(y))
        if len(idx) < 3000:
            return None
        if len(idx) > 400_000:
            idx = rng.choice(idx, 400_000, replace=False)
        return HistGradientBoostingRegressor(max_iter=200, learning_rate=0.05, min_samples_leaf=300, l2_regularization=1.0,
                                             random_state=int(rng.integers(1e9))).fit(X[idx], y[idx])
    for i, m in enumerate(months):
        if i < i24.LIST_MIN_MONTHS:
            continue
        if fit_at is None or i - fit_at >= i24.LIST_REFIT:
            lo = months[max(0, i - i24.LIST_TRAIN_MONTHS)]
            mdl = fit((mvec >= lo) & (mvec < m))
            if mdl is not None:
                model, fit_at = mdl, i
        if model is not None:
            sel = mvec == m
            pred[sel] = model.predict(X[sel])
    dev = (mvec >= months[min(i24.LIST_MIN_MONTHS, len(months) - 1)]) & (mvec < ml.EXAM_FROM)
    frozen = fit(dev)
    if frozen is not None:
        sel = ~np.isfinite(pred)
        if sel.any():
            pred[sel] = frozen.predict(X[sel])
    return pred


def list_ranks(d, df, head, seed):
    """every stock-day's out-of-sample rank in both lists (1 = best): listRank (iteration 24's label) and listRankR (wider clip)"""
    w = df[(df['slot'] >= i24.F_FIRST) & (df['slot'] <= i24.F_LAST)]
    sd = w.groupby(['date', 'sym'], sort=False)['nbSx'].mean().rename('quality').reset_index()
    dates, symbols = np.array(head['dates']), np.array(head['symbols'])
    sd['day'] = dates[sd['date'].values]
    sd['month'] = sd['day'].str.slice(0, 7)
    facts = i24.daily_facts(d, sd['day'].values, symbols[sd['sym'].values])
    feats = list(facts.columns)
    X = facts.values.astype(np.float32)
    q = sd['quality'].values.astype(np.float32)
    months = sorted(sd['month'].unique())
    mvec = sd['month'].values
    for col, clip, s in (('listRank', CLIP_HIT, seed), ('listRankR', CLIP_R, seed + 77)):
        sd['_s'] = walk(X, np.clip(q, -clip, clip), mvec, months, np.random.default_rng(s))
        sd[col] = sd.groupby('date')['_s'].rank(ascending=False, method='first')
    weights = None
    try:
        import ml_iter23 as i23
        wf = facts.assign(month=mvec, good=(q > 0).astype(float))
        weights = i23.weights(wf, feats, 'good', ml.EXAM_FROM)
    except Exception:  # noqa: BLE001
        weights = None
    return sd[['date', 'sym', 'day', 'listRank', 'listRankR']], weights, {'stocksPerDay': round(float(sd.groupby('date').size().mean()), 1)}


# ---- the versions that change which trades are taken -------------------------------------------------------------------

BASES = ['C', 'R50', 'SC', 'SR', 'TP2', 'TP3']
LIST_COL = {'C': 'listRank', 'SC': 'listRank', 'R50': 'listRankR', 'SR': 'listRankR', 'TP2': 'listRank', 'TP3': 'listRank'}
TARGETS = {'TP2': ('nbSx2', 2), 'TP3': ('nbSx3', 3)}  # dataset column (lib/ml/iter26Meta.ts I26_TARGET_COLS), target in R


def strategies():
    base = {**ml._REAL}
    return [
        {**base, 'id': 'W', 'name': 'W on the full list (reference)', 'desc': 'Iteration 22\'s W on every ₹250–1000 stock: for reference, not in the rule.'},
        {**base, 'id': 'C', 'listTop': LIST_SIZE, 'listCol': 'listRank', 'name': 'C: W on the day\'s best 50 (control)', 'desc': 'Iteration 24\'s L50, flat ₹300.'},
        {**base, 'id': 'R50', 'listTop': LIST_SIZE, 'listCol': 'listRankR', 'name': 'R50: the list learns R with a ±3R clip', 'desc': 'C with the list\'s label clip widened from ±1.5R to ±3R.'},
        {**base, 'id': 'SC', 'listTop': LIST_SIZE, 'listCol': 'listRank', 'slot2Top': SLOT2_TOP, 'name': 'SC: C, second trade only a top-20 stock', 'desc': 'C; the first trade any of the 50, the second only a top-20 stock.'},
        {**base, 'id': 'SR', 'listTop': LIST_SIZE, 'listCol': 'listRankR', 'slot2Top': SLOT2_TOP, 'name': 'SR: R50, second trade only a top-20 stock', 'desc': 'R50; the first trade any of the 50, the second only a top-20 stock.'},
    ] + [{**base, 'id': tid, 'listTop': LIST_SIZE, 'listCol': 'listRank', 'S': col,  # only the traded result moves (gross / bigger-size columns stay 1R's, unused here)
          'name': f'{tid}: C with a {r}R target', 'desc': f'C\'s same signals; target {r}R ({r / 2:g}× the usual daily range), stop still 1R.'}
         for tid, (col, r) in TARGETS.items()]


def allowed(part, pl, ps, st):
    pl, ps = mw.allowed(part, pl, ps, st)
    if st.get('listTop'):
        col = st['listCol']
        out = ~(part[col].values <= st['listTop'])  # NaN rank (no list that day) = out
        pl[out] = -np.inf
        ps[out] = -np.inf
    return pl, ps


_PICK = ml.pick_dir


def pick_dir(part, pl, ps, thr, st):
    """as ml_walkforward.pick_dir (first close that clears the bar, first come first served), but with slot2Top the second
    trade of a day may only be a stock ranked that high on the list (the first may be any listed stock)"""
    if not st.get('slot2Top'):
        return _PICK(part, pl, ps, thr, st)
    best = np.maximum(pl, ps)
    side = np.where(pl >= ps, 1, -1)
    m = best > thr
    if not m.any():
        return pd.DataFrame(columns=ml.EMPTY)
    col = st['listCol']
    c = part.loc[m, ['day', 'sym', 'slot', col, st['L'], st['S'], st['Lg'], st['Sg'], st['L1'], st['S1'], st['L3'], st['S3']]].copy()
    c['pred'] = best[m]
    c['side'] = side[m]
    c = c.sort_values(['day', 'sym', 'slot']).drop_duplicates(['day', 'sym'], keep='first')
    c = c.sort_values(['day', 'slot', 'pred'], ascending=[True, True, False])
    cap = min(st.get('cap') or ml.MAX_PER_DAY, ml.MAX_PER_DAY, ml.MAX_PER_SIDE)  # shorts only: one cap
    k = c.groupby('day', sort=False).cumcount().values
    first = c[k == 0]
    rest = c[(k > 0) & (c[col].values <= st['slot2Top'])]
    rest = rest.groupby('day', sort=False).head(max(0, cap - 1))
    c = pd.concat([first, rest]).sort_values(['day', 'slot', 'pred'], ascending=[True, True, False])
    c['net'] = np.where(c['side'] == 1, c[st['L']], c[st['S']])
    c['gross'] = np.where(c['side'] == 1, c[st['Lg']], c[st['Sg']])
    c['p1'] = np.where(c['side'] == 1, c[st['L1']], c[st['S1']])
    c['p3'] = np.where(c['side'] == 1, c[st['L3']], c[st['S3']])
    return c[ml.EMPTY]


EXTRA = {}
RANKS = {}


def configure(shard):
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.MAX_PER_DAY = 2
    ml.MAX_PER_SIDE = 2
    ml.allowed = allowed
    ml.pick_dir = pick_dir
    ml.SHARD = shard
    ml.SEED_OFF = 0 if shard == 'main' else int(shard.replace('seed', '') or 0)
    ml.STRATEGIES = strategies()
    ml.LOCKED = 'C'
    ml.VOL_ORDER = []
    ml.UNTOUCHED = [s['id'] for s in ml.STRATEGIES]
    ml._UNTOUCHED_MODELS.clear()
    ml._LOOKUP.clear()
    load0 = mw._load

    def load(d):
        head, df = load0(d)
        ranks, weights, info = list_ranks(d, df, head, SEED + ml.SEED_OFF)
        EXTRA.update({'weights': weights, **info})
        syms = head['symbols']
        RANKS.clear()
        RANKS.update({(dy, syms[int(s)]): (a, b) for dy, s, a, b in zip(ranks['day'].values, ranks['sym'].values, ranks['listRank'].values, ranks['listRankR'].values)})
        df = df.merge(ranks[['date', 'sym', 'listRank', 'listRankR']], on=['date', 'sym'], how='left')
        ml.log('daily lists', info, 'ranked stock-days', int(np.isfinite(df['listRank']).sum()))
        return head, df
    ml.load = load


def _rk(day, sym):
    a, b = RANKS.get((day, sym), (np.nan, np.nan))
    return [None if not np.isfinite(a) else int(a), None if not np.isfinite(b) else int(b)]


def run(d, shard):
    if shard not in SHARDS:
        raise SystemExit(f'unknown shard {shard}')
    configure(shard)
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))
    keep = {'shard': shard, 'runId': res.get('runId'), 'period': res.get('period'), 'stocks': res.get('stocks'), **EXTRA,
            'strategies': [{'id': s['id'], 'name': s['name'], 'desc': s.get('desc'), 'trades': s['trades'],
                            'ranks': [_rk(t[0], t[1]) for t in s['trades']],
                            'months': [m['month'] for m in s['months']], 'thr': {m['month']: m.get('thr') for m in s['months']}} for s in res['strategies']],
            'untouched': [{'id': u['id'], 'trades': u.get('trades') or [], 'ranks': [_rk(t[0], t[1]) for t in u.get('trades') or []], 'thr': u.get('thr'),
                           'months': [m['month'] if isinstance(m, dict) else m for m in u.get('months') or []]}
                          for u in res.get('untouched') or []]}
    json.dump(keep, open(os.path.join(d, f'i26-{shard}.json'), 'w'))
    os.remove(made)


# ---- sizing and streaks (the same trades, other sizes) ---------------------------------------------------------------------

def frame(s, thr=None):
    """a strategy's trades with their list ranks and the bar of their month (thr: a month -> bar map, or one bar)"""
    rows = [list(t[:6]) + list(r) for t, r in zip(s['trades'], s.get('ranks') or [[None, None]] * len(s['trades']))]
    df = pd.DataFrame(rows, columns=['day', 'sym', 'time', 'side', 'pred', 'net', 'rank', 'rankR'])
    if not len(df):
        return df.assign(month=pd.Series(dtype=object), bar=pd.Series(dtype=float), net0=pd.Series(dtype=float))
    df['net'] = df['net'].astype(float)
    df['net0'] = df['net']
    df['month'] = df['day'].str.slice(0, 7)
    bars = s.get('thr') if thr is None else thr
    df['bar'] = df['month'].map(bars).astype(float) if isinstance(bars, dict) else float(bars) if bars is not None else np.nan
    for c in ('rank', 'rankR', 'pred'):
        df[c] = pd.to_numeric(df[c], errors='coerce')
    return df.sort_values(['day', 'time']).reset_index(drop=True)


def rank_size(rank, steps):
    out = np.full(len(rank), steps[-1][1])
    for top, m in reversed(steps):
        out[rank <= top] = m
    return out


def _ratio(df):
    b = df['bar'].values
    return np.where(b > 0, df['pred'].values / np.where(b > 0, b, 1), np.nan)


def signal_size(df, steps, ref=None):
    """how far the signal cleared its bar, in thirds; the cut points come only from earlier months' trades (or from ref, a set
    of ratios, for the untouched months, whose model learned on the decide months)"""
    r = _ratio(df)
    out = np.ones(len(df))
    lo_m, mid_m, hi_m = steps
    for m in sorted(df['month'].unique()):
        sel = (df['month'] == m).values
        prior = ref if ref is not None else r[(df['month'] < m).values]
        prior = prior[np.isfinite(prior)] if prior is not None else np.array([])
        if len(prior) < MIN_PRIOR:
            continue
        q1, q2 = np.quantile(prior, [1 / 3, 2 / 3])
        x = r[sel]
        out[sel] = np.where(~np.isfinite(x), 1.0, np.where(x < q1, lo_m, np.where(x < q2, mid_m, hi_m)))
    return out


def streak_size(df, n):
    """half size while the last n trades from earlier days (their own result at ₹300) are net negative"""
    out = np.ones(len(df))
    past = []
    for day, idx in df.groupby('day', sort=True).groups.items():
        if len(past) >= n and sum(past[-n:]) < 0:
            out[np.asarray(list(idx))] = STREAK_SIZE
        past.extend(df.loc[idx, 'net0'].tolist())
    return out


def sizing_versions(base):
    """the 6 sizing versions on base: id -> (name, how, step set)"""
    out = {}
    for k in ('A', 'B'):
        top = '₹300 max' if k == 'A' else 'up to ₹450'
        out[f'{base}-rank{k}'] = (f'{base}, sized by morning rank ({k}: {top})', 'rank', k)
        out[f'{base}-sig{k}'] = (f'{base}, sized by signal strength ({k}: {top})', 'sig', k)
        out[f'{base}-both{k}'] = (f'{base}, sized by rank and signal ({k}: {top})', 'both', k)
    return out


def sized(df, base, how, k, ref=None):
    """the trades at the version's size (R of ₹300); keeps net0 (the ₹300 result) and size"""
    if not len(df):
        return df.assign(size=pd.Series(dtype=float))
    rank = df['rankR' if LIST_COL[base] == 'listRankR' else 'rank'].values.astype(float)
    rank = np.where(np.isfinite(rank), rank, LIST_SIZE)
    a = rank_size(rank, RANK_STEPS[k])
    b = signal_size(df, SIGNAL_STEPS[k], ref)
    size = a if how == 'rank' else b if how == 'sig' else (a + b) / 2
    return df.assign(size=size, net=df['net0'].values * size)


def streaked(df, n):
    if not len(df):
        return df
    m = streak_size(df, n)
    return df.assign(size=df['size'].values * m, net=df['net'].values * m)


# ---- the rule -------------------------------------------------------------------------------------------------------------

def row_of(rid, name, desc, df, months, udf, umonths, draws, size_check=False):
    row = {'id': rid, 'name': name, 'desc': desc, 'sizeCheck': size_check,
           'dev': i22.summary(*i22.part(df, months, 'dev')), 'exam': i22.summary(*i22.part(df, months, 'exam')),
           'shadow': i22.summary(*i22.part(df, months, 'shadow')), 'all': i22.summary(df, months),
           'untouched': i22.summary(udf, umonths) if udf is not None else i22.summary(df.iloc[0:0], []),
           'byMonth': {k: round(float(v), 2) for k, v in df.groupby('month')['net'].sum().items()} if len(df) else {},
           'draws': draws}
    row['money'] = {'perMonth': round(row['all']['rMonth'] * 300)}
    if 'size' in df.columns and len(df):
        row['size'] = {'mean': round(float(df['size'].mean()), 3), 'max': round(float(df['size'].max()), 2), 'half': round(float((df['size'] < 1).mean()), 3)}
    return row


def checks_of(r, c):
    beat = sum(1 for k, v in r['draws'].items() if k in c['draws'] and v > c['draws'][k])
    out = [
        {'label': f'decide months: more R a month than C, t at least C\'s, {RULE["minDev"]}+ trades',
         'ok': r['dev']['rMonth'] > c['dev']['rMonth'] and r['dev']['t'] >= c['dev']['t'] and r['dev']['n'] >= RULE['minDev']},
        {'label': f'exam months ({RULE["minExam"]}+ trades): at least C\'s R a month', 'ok': r['exam']['n'] >= RULE['minExam'] and r['exam']['rMonth'] >= c['exam']['rMonth']},
        {'label': f'untouched months ({RULE["minUntouched"]}+ trades): profitable', 'ok': r['untouched']['n'] >= RULE['minUntouched'] and r['untouched']['sumR'] > 0},
        {'label': f'above C\'s decide R a month in {RULE["draws"]} of {len(r["draws"])} training draws', 'ok': beat >= RULE['draws']},
    ]
    if r.get('sizeCheck'):
        out.append({'label': 'deepest drop no deeper than C\'s', 'ok': r['all']['maxDD'] <= c['all']['maxDD']})
    return out, beat


def merge(d):
    got = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i26-(main|seed\d+)\.json$', f)
        if m:
            got[m.group(1)] = json.load(open(os.path.join(d, f)))
    if 'main' not in got:
        raise SystemExit('the main draw is missing')
    main = got['main']

    def strat(sh, sid):
        return next((y for y in got[sh]['strategies'] if y['id'] == sid), None)

    def unt(sid):
        return next((x for x in main.get('untouched') or [] if x['id'] == sid), None)

    def dev_rm(df, months):
        return i22.summary(*i22.part(df, months, 'dev'))['rMonth']

    rows, versions, stage = [], [], {}
    by = {}

    def add(row, rule=True):
        rows.append(row)
        by[row['id']] = row
        if rule and row['id'] != 'C':
            ch, beat = checks_of(row, by['C'])
            versions.append({'id': row['id'], 'name': row['name'], 'checks': ch, 'pass': all(x['ok'] for x in ch), 'drawsBeating': beat})

    def passed(ids):
        ok = [v for v in versions if v['id'] in ids and v['pass']]
        return max(ok, key=lambda v: by[v['id']]['dev']['rMonth'])['id'] if ok else None

    # 1-2: the versions that change which trades are taken (C first: the others are judged against it)
    for sid in ['C', 'W', 'R50', 'SC', 'SR', 'TP2', 'TP3']:
        s = strat('main', sid)
        if s is None:
            continue
        df = frame(s)
        u = unt(sid)
        draws = {sh: dev_rm(frame(x), x['months']) for sh in got if (x := strat(sh, sid)) is not None}
        add(row_of(sid, s['name'], s.get('desc'), df, s['months'], frame(u, u.get('thr')) if u else None, u['months'] if u else [], draws), rule=sid != 'W')
    base = passed(['R50', 'SC', 'SR', 'TP2', 'TP3']) or 'C'
    stage['base'] = base

    # 3: sizing on the base (the same trades, other sizes), in every draw
    bs = strat('main', base)
    bdf = frame(bs)
    ref = _ratio(bdf[bdf['month'] < ml.EXAM_FROM]) if len(bdf) else None
    bu = unt(base)
    budf = frame(bu, bu.get('thr')) if bu else None
    sv = sizing_versions(base)
    sized_main = {}
    for vid, (name, how, k) in sv.items():
        df = sized(bdf, base, how, k)
        sized_main[vid] = (df, how, k)
        draws = {sh: dev_rm(sized(frame(x), base, how, k), x['months']) for sh in got if (x := strat(sh, base)) is not None}
        udf = sized(budf, base, how, k, ref) if budf is not None else None
        add(row_of(vid, name, f'{base}\'s trades; size by {how} ({k}).', df, bs['months'], udf, bu['months'] if bu else [], draws, size_check=True))
    sz = passed(list(sv)) or base
    stage['sizing'] = sz

    # 4: losing streaks on the best sizing (or the base at ₹300)
    how, k = (sv[sz][1], sv[sz][2]) if sz in sv else (None, None)

    def at_size(df, ref_=None):
        return sized(df, base, how, k, ref_) if how else df.assign(size=1.0)
    for n in STREAKS:
        vid = f'T{n}'
        df = streaked(at_size(bdf), n)
        draws = {sh: dev_rm(streaked(at_size(frame(x)), n), x['months']) for sh in got if (x := strat(sh, base)) is not None}
        udf = streaked(at_size(budf, ref), n) if budf is not None else None
        add(row_of(vid, f'{sz}, half size while the last {n} trades are net negative', f'{sz}; 0.5x while the last {n} trades (earlier days) are net negative.',
                   df, bs['months'], udf, bu['months'] if bu else [], draws, size_check=True))
    stage['streak'] = passed([f'T{n}' for n in STREAKS])

    ok = [v for v in versions if v['pass']]
    best = max(ok, key=lambda v: by[v['id']]['all']['rMonth']) if ok else None
    c = by['C']
    if best:
        b = by[best['id']]
        msg = (f'{best["name"]} beats C (W on the day\'s best 50): {b["dev"]["rMonth"]:+.2f}R a month vs {c["dev"]["rMonth"]:+.2f}R on the decide months, '
               f'{b["all"]["rMonth"]:+.2f}R vs {c["all"]["rMonth"]:+.2f}R overall (about ₹{b["money"]["perMonth"]:,} a month at ₹300 = 1R), deepest drop {b["all"]["maxDD"]:.1f}R vs {c["all"]["maxDD"]:.1f}R.')
    else:
        near = max(versions, key=lambda v: (sum(x['ok'] for x in v['checks']), by[v['id']]['dev']['rMonth'])) if versions else None
        msg = 'Nothing beats C: W goes in on the day\'s best 50 as it is (flat ₹300, any of the 50 for both trades).'
        if near:
            msg += f' Closest: {near["name"]} (failed: ' + ', '.join(x['label'] for x in near['checks'] if not x['ok']) + ').'
    out = {'table': rows, 'versions': versions, 'rule': RULE, 'control': 'C', 'reference': 'W', 'draws': sorted(got), 'stages': stage,
           'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
           'weights': main.get('weights'), 'stocksPerDay': main.get('stocksPerDay'), 'period': main.get('period'), 'stocks': main.get('stocks')}
    json.dump(out, open(os.path.join(d, 'i26.json'), 'w'))
    ml.log('verdict', msg)


if __name__ == '__main__':
    if sys.argv[2] == 'merge':
        merge(sys.argv[1])
    else:
        run(sys.argv[1], sys.argv[2])
