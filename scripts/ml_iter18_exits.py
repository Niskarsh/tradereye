"""
Algo Lab iteration 18, step 3: dynamic exits on iteration 10's trades, the rule fixed before the run, one result file.

    python scripts/ml_iter18_exits.py <dir>     reads <dir>/i18-<shard>.json, grid.*, steps.*     writes <dir>/i18.json

Every trade F takes is looked at the close of each of its 10-min candles (lib/ml/iter18.ts wrote, for every moment F could
trade, one record per look: the facts then, and what exiting / break-even / trailing from that look would have made). Here:
  * exit models, one per action, predict what acting at a look adds over holding (R after charges). They are trained month
    by month on the looks of ALL of F's possible trades in the months before (never the month they act in, never the
    untouched months), so they learn from what happened after every possible exit;
  * the bar for acting: a trade acts at its first look where the best action's predicted gain clears the bar; the bar is
    the one that made the most on that entry version's own trades of the 6 months before (their predictions were out of
    sample too), "never act" when nothing beats holding;
  * X uses every fact, X0 the same without the volume-price facts, Rnd acts as often as X, with X's actions, at random looks;
  * the untouched months use models trained on the decide months before the exam, with the bar from the 6 months before it.
"""
import json
import os
import re
import sys

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

sys.path.insert(0, os.path.dirname(__file__))
import ml_walkforward as ml  # noqa: E402
import ml_iter17_layers as lay  # noqa: E402
from ml_iter18 import ITERATION, CHANGES  # noqa: E402

ARMS = ['A', 'W']
KINDS = ['S', 'X', 'X0', 'R']  # held as now, dynamic exits, without the volume-price facts, random exits
ACTIONS = ['x', 'be', 'tr']
ACTION_NAMES = {'x': 'Exit at market', 'be': 'Stop to break-even after costs', 'tr': 'Trail the stop above each candle'}
TRAIN_MONTHS = 24     # exit models learn from at most this many months before
MIN_TRAIN_MONTHS = 6  # and act only once they have this many
BAR_MONTHS = 6        # the bar is set on the entry version's own trades of these months before
MIN_BAR_TRADES = 30
BARS = [0.0, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3]
MAX_LOOKS = 300_000   # training looks per model (a random sample)
RULE = {'beat': 0.03, 't': 2.0, 'draws': 4, 'random': 0.03, 'vp': 0.02}
EXTRA = ['adrPct']    # facts taken from the entry moment's row
NAMES = {
    'A_S': 'A. Iteration 10, held as now', 'A_X': 'A + dynamic exits', 'A_X0': 'A + dynamic exits without volume-price', 'A_R': 'A + random exits (placebo)',
    'W_S': 'W. Wider-range half, held as now', 'W_X': 'W + dynamic exits', 'W_X0': 'W + dynamic exits without volume-price', 'W_R': 'W + random exits (placebo)',
}


def log(*a):
    ml.log(*a)


def exit_model(seed):
    return HistGradientBoostingRegressor(max_iter=150, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=200,
                                         l2_regularization=1.0, early_stopping=False, random_state=seed)


# ---- data -------------------------------------------------------------------------------------------------------------

class Looks:
    """every look of every F moment, sorted by (grid row, look); with the row's day, stock, slot and month"""

    def __init__(self, d):
        head = json.load(open(os.path.join(d, 'grid.json')))
        sh = json.load(open(os.path.join(d, 'steps.json')))
        self.cols = sh['cols']
        a = np.fromfile(os.path.join(d, 'steps.bin'), dtype=np.float32)
        if a.size % sh['width']:
            raise SystemExit('steps.bin is not a whole number of records')
        a = a.reshape(-1, sh['width'])
        order = np.lexsort((a[:, 1], a[:, 0]))
        self.a = a[order]
        del a
        self.row = self.a[:, 0].astype(np.int64)
        self.j = self.a[:, 1].astype(np.int32)
        raw = np.memmap(os.path.join(d, 'grid.bin'), dtype=np.float32, mode='r').reshape(-1, head['width'])
        gc = head['cols']
        self.dates = np.array(head['dates'])
        self.symbols = np.array(head['symbols'])
        # every grid row F could trade (09:35-10:55 closes), by (day, stock, slot): trades find their row here
        slot = np.asarray(raw[:, gc.index('slot')]).astype(np.int32)
        f_rows = np.flatnonzero((slot >= 20) & (slot <= 100) & (slot % 10 == 0))
        g = {c: np.asarray(raw[f_rows, gc.index(c)]) for c in ['date', 'sym'] + EXTRA}
        days = self.dates[g['date'].astype(int)]
        self.key = pd.Series(f_rows, index=pd.MultiIndex.from_arrays([days, self.symbols[g['sym'].astype(int)], slot[f_rows]]))
        self.row_extra = {c: pd.Series(g[c], index=f_rows) for c in EXTRA}
        month_of = pd.Series(np.array([x[:7] for x in days]), index=f_rows)
        self.month = month_of.reindex(self.row).values
        if pd.isna(self.month).any():
            raise SystemExit('look records point at rows F cannot trade')
        self.month = self.month.astype(str)
        self.extra = {c: self.row_extra[c].reindex(self.row).values for c in EXTRA}
        b = np.flatnonzero(np.r_[True, self.row[1:] != self.row[:-1]])
        e = np.r_[b[1:], len(self.row)]
        self.span = dict(zip(self.row[b].tolist(), zip(b.tolist(), e.tolist())))
        self.facts_all = [c for c in self.cols if c not in ('row', 'j', 'net0', 'x', 'be', 'tr')]
        log('looks', len(self.row), 'moments with looks', len(b), 'F moments', len(f_rows))

    def c(self, name):
        if name in EXTRA:
            return self.extra[name]
        return self.a[:, self.cols.index(name)]

    def X(self, idx, facts):
        return np.column_stack([self.c(f)[idx].astype(np.float32) for f in facts])


def fact_sets(lk, vp_keys):
    full = lk.facts_all + EXTRA
    basic = [f for f in full if f not in set(vp_keys)]
    return {'X': full, 'X0': basic}


# ---- the exit models, month by month (out of sample) -----------------------------------------------------------------

def oos_predictions(lk, need, months_all, exam_from, facts, seed, gain_acc):
    """predicted gain of each action over holding, for the looks in `need` (bool mask), each from models that never saw its
    month. Untouched months: models from the decide months before the exam."""
    P = np.full((3, len(lk.row)), np.nan, dtype=np.float32)
    y = {a: (lk.c(a).astype(np.float64) - lk.c('net0')).clip(-3, 3) for a in ACTIONS}
    ok_be = np.isfinite(lk.c('be'))
    decide_ok = lk.month >= ml.DECIDE_FROM
    rng = np.random.default_rng(seed)
    col_ix = np.arange(len(facts))

    def fit_for(train_months, test_mask, s):
        tm = np.isin(lk.month, train_months) & decide_ok
        for i, a in enumerate(ACTIONS):
            idx = np.flatnonzero(tm & (ok_be if a == 'be' else True))
            if len(idx) < 2000:
                continue
            if len(idx) > MAX_LOOKS:
                idx = np.sort(rng.choice(idx, MAX_LOOKS, replace=False))
            m_ = exit_model(s + i).fit(lk.X(idx, facts), y[a][idx])
            ml.add_gain(gain_acc, [m_], col_ix)
            ti = np.flatnonzero(test_mask)
            if len(ti):
                P[i, ti] = m_.predict(lk.X(ti, facts))
        P[1, test_mask & ~ok_be] = np.nan

    decide_months = [m for m in months_all if m >= ml.DECIDE_FROM]
    for k, m in enumerate(decide_months):
        test = need & (lk.month == m)
        if not test.any():
            continue
        train = [x for x in decide_months[:k]][-TRAIN_MONTHS:]
        if len(train) < MIN_TRAIN_MONTHS:
            continue
        fit_for(train, test, seed + 31 * k)
    held = need & (lk.month < ml.DECIDE_FROM)
    if held.any():
        pre = [x for x in decide_months if x < exam_from][-TRAIN_MONTHS:]
        if len(pre) >= MIN_TRAIN_MONTHS:
            fit_for(pre, held, seed + 9999)
    return P


# ---- a policy on a set of trades --------------------------------------------------------------------------------------

def trade_looks(lk, rows):
    """for each trade (its grid row), the index range of its looks"""
    se = np.array([lk.span.get(int(r), (0, 0)) for r in rows], dtype=np.int64).reshape(-1, 2)
    return se


def policy(lk, P, se, bar, net0):
    """result, action and look of each trade: it acts at its first look where the best predicted gain clears `bar`"""
    n = len(se)
    out, act, at = net0.astype(float).copy(), np.full(n, '', dtype=object), np.zeros(n, int)
    if bar is None:
        return out, act, at
    lens = se[:, 1] - se[:, 0]
    has = lens > 0
    if not has.any():
        return out, act, at
    idx = np.concatenate([np.arange(s, e) for s, e in se[has]])
    tid = np.repeat(np.flatnonzero(has), lens[has])
    p = P[:, idx]
    best = np.where(np.isnan(p), -np.inf, p).max(axis=0)
    go = best > bar
    if not go.any():
        return out, act, at
    first_pos, first = np.unique(tid[go], return_index=True)
    li = idx[go][first]
    which = np.where(np.isnan(P[:, li]), -np.inf, P[:, li]).argmax(axis=0)
    vals = np.stack([lk.c(a)[li] for a in ACTIONS])
    out[first_pos] = vals[which, np.arange(len(li))]
    act[first_pos] = np.array(ACTIONS)[which]
    at[first_pos] = lk.j[li]
    return out, act, at


def walk_bars(lk, P, t, se, months_all):
    """X on one entry version's trades: each month's bar from its own trades of the months before; returns per-trade result,
    action, look, and the bar used each month"""
    net0 = t['net'].astype(float).values
    res, act, at = net0.copy(), np.full(len(t), '', dtype=object), np.zeros(len(t), int)
    tm = t['month'].values
    bars = []
    cache = {}

    def run(bar, mask):
        key = (bar, mask.tobytes())
        if key not in cache:
            cache[key] = policy(lk, P, se[mask], bar, net0[mask])
        return cache[key]

    for m in sorted(set(tm)):
        test = tm == m
        if m < ml.DECIDE_FROM:
            continue
        past = [x for x in months_all if x < m and x >= ml.DECIDE_FROM][-BAR_MONTHS:]
        pm = np.isin(tm, past)
        bar = None
        if pm.sum() >= MIN_BAR_TRADES:
            best, best_v = None, float(net0[pm].sum())
            for b in BARS:
                v = float(run(b, pm)[0].sum())
                if v > best_v + 1e-9:
                    best, best_v = b, v
            bar = best
        r, a_, j_ = policy(lk, P, se[test], bar, net0[test])
        res[test], act[test], at[test] = r, a_, j_
        bars.append({'month': m, 'bar': bar})
    return res, act, at, bars


def untouched_bar(lk, P, t, se, exam_from, months_all):
    """the bar for the untouched months: from the version's decide trades of the 6 months before the exam"""
    net0 = t['net'].astype(float).values
    past = [x for x in months_all if x < exam_from and x >= ml.DECIDE_FROM][-BAR_MONTHS:]
    pm = np.isin(t['month'].values, past)
    if pm.sum() < MIN_BAR_TRADES:
        return None
    best, best_v = None, float(net0[pm].sum())
    for b in BARS:
        v = float(policy(lk, P, se[pm], b, net0[pm])[0].sum())
        if v > best_v + 1e-9:
            best, best_v = b, v
    return best


def random_twin(lk, t, se, res_x, act_x, seed):
    """as many actions as X each month, X's actions, at random looks of random trades"""
    rng = np.random.default_rng(seed)
    net0 = t['net'].astype(float).values
    out = net0.copy()
    tm = t['month'].values
    for m in sorted(set(tm)):
        test = np.flatnonzero(tm == m)
        acts = [a for a in act_x[test] if a]
        cand = test[(se[test, 1] - se[test, 0]) > 0]
        if not acts or not len(cand):
            continue
        pick = rng.choice(cand, min(len(acts), len(cand)), replace=False)
        for i, a in zip(pick, rng.permutation(acts)):
            li = int(rng.integers(se[i, 0], se[i, 1]))
            v = lk.c(a)[li]
            out[i] = v if np.isfinite(v) else lk.c('x')[li]
    return out


# ---- statistics -------------------------------------------------------------------------------------------------------

def paired(diff):
    diff = np.asarray(diff, float)
    n = len(diff)
    if n < 2 or diff.std(ddof=1) == 0:
        return 0.0
    return round(float(diff.mean() / (diff.std(ddof=1) / np.sqrt(n))), 2)


def period(t, r, mask):
    s = ml.stats(r[mask])
    by_m = pd.Series(r[mask]).groupby(t['month'].values[mask]).sum()
    s['monthsGreen'], s['monthsTraded'] = int((by_m > 0).sum()), int(len(by_m))
    return s


def exit_report(t, res, act, at, dev):
    """what each action did on the decide months, against holding: R it saved, R it cut from winners"""
    net0 = t['net'].astype(float).values
    diff = res - net0
    out = {'trades': int(dev.sum()), 'acted': int((dev & (act != '')).sum()), 'byAction': [], 'byLook': []}
    for a in ACTIONS:
        m = dev & (act == a)
        d = diff[m]
        out['byAction'].append({'action': a, 'name': ACTION_NAMES[a], 'n': int(m.sum()), 'sumR': round(float(d.sum()), 2),
                                'saved': round(float(d[d > 0].sum()), 2), 'savedN': int((d > 0).sum()),
                                'cut': round(float(d[d < 0].sum()), 2), 'cutN': int((d < 0).sum()),
                                'wouldWin': int((m & (net0 > 0)).sum()), 'wouldLose': int((m & (net0 <= 0)).sum())})
    for lo, hi, name in ((1, 1, '10 min'), (2, 3, '20-30 min'), (4, 6, '40-60 min'), (7, 12, '70-120 min'), (13, 99, 'after 2 hours')):
        m = dev & (act != '') & (at >= lo) & (at <= hi)
        out['byLook'].append({'look': name, 'n': int(m.sum()), 'sumR': round(float(diff[m].sum()), 2)})
    return out


def shares(gain, facts, labels, vp):
    tot = float(gain.sum())
    if tot <= 0:
        return None
    order = np.argsort(-gain)
    return {'vpShare': round(float(sum(gain[i] for i, f in enumerate(facts) if f in vp) / tot), 3),
            'top': [{'f': facts[i], 'label': labels.get(facts[i], facts[i]), 'share': round(float(gain[i] / tot), 4), 'vp': facts[i] in vp} for i in order[:12] if gain[i] > 0]}


# ---- the run ----------------------------------------------------------------------------------------------------------

def load_shards(d):
    shards = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i18-(main|seed\d+)\.json$', f)
        if m:
            shards[m.group(1)] = json.load(open(os.path.join(d, f)))
    if 'main' not in shards:
        raise SystemExit('the main training draw is missing')
    return shards


def attach_rows(lk, t):
    if not len(t):
        return t.assign(row=pd.Series(dtype=np.int64), adrPct=pd.Series(dtype=float))
    key = pd.MultiIndex.from_arrays([t['day'].values, t['symbol'].values, t['slot'].astype(int).values])
    rows = lk.key.reindex(key).values
    miss = pd.isna(rows)
    if miss.mean() > 0.001:
        raise SystemExit(f'{int(miss.sum())} of {len(t)} trades have no row among F\'s moments')
    t = t[~miss].copy()
    t['row'] = rows[~miss].astype(np.int64)
    # the look records' no-action result must be the trade's own result (checked on trades that have looks)
    se = trade_looks(lk, t['row'].values)
    has = se[:, 1] > se[:, 0]
    n0 = np.where(has, lk.c('net0')[np.where(has, se[:, 0], 0)], np.nan)
    bad = has & (np.abs(n0 - t['net'].astype(float).values) > 0.002)
    if bad.mean() > 0.001:
        raise SystemExit(f'look records do not match the trades ({int(bad.sum())} of {len(t)})')
    t['adrPct'] = lk.row_extra['adrPct'].reindex(t['row'].values).values
    return t


def main(d):
    shards = load_shards(d)
    lk = Looks(d)
    labels, vp_keys = load_labels()
    sets = fact_sets(lk, vp_keys)
    main_r = shards['main']
    exam_from, shadow_from = main_r['examFrom'], main_r.get('shadowFrom', ml.SHADOW_FROM)
    draws = sorted(shards, key=lambda s: (s != 'main', s))
    months_all = sorted(set(lk.month.tolist()))

    def strat(shard, sid):
        return next((s for s in shards[shard]['strategies'] if s['id'] == sid), None)

    def untouched(sid):
        return next((u for u in shards['main'].get('untouched') or [] if u['id'] == sid), None)

    # every trade of every version and draw (and the untouched ones), with its grid row
    trades = {}
    for shard in draws:
        for arm in ARMS:
            st = strat(shard, arm)
            if st is not None:
                trades[(arm, shard)] = attach_rows(lk, lay.trades_of(st))
    held = {arm: attach_rows(lk, lay.trades_of(untouched(arm))) for arm in ARMS if untouched(arm) and untouched(arm).get('trades')}
    need_rows = np.unique(np.concatenate([t['row'].values for t in list(trades.values()) + list(held.values())] or [np.zeros(0, np.int64)]))
    need = np.isin(lk.row, need_rows)
    log('looks of traded moments', int(need.sum()))

    preds, gains = {}, {}
    for k, facts in sets.items():
        gains[k] = np.zeros(len(facts))
        preds[k] = oos_predictions(lk, need, months_all, exam_from, facts, 1800 + (7 if k == 'X0' else 0), gains[k])
        log('exit models done', k)

    table, strategies, reports, bars_log, per_draw = [], [], {}, {}, {}
    for arm in ARMS:
        if (arm, 'main') not in trades:
            continue
        base = strat('main', arm)
        for shard in draws:
            t = trades.get((arm, shard))
            if t is None:
                continue
            se = trade_looks(lk, t['row'].values)
            net0 = t['net'].astype(float).values
            dev = (t['month'] >= ml.DECIDE_FROM).values & (t['month'] < exam_from).values
            exam = (t['month'] >= exam_from).values & (t['month'] < shadow_from).values
            res = {'S': (net0, None, None)}
            for k in ('X', 'X0'):
                r, a_, j_, bars = walk_bars(lk, preds[k], t, se, months_all)
                res[k] = (r, a_, j_)
                if shard == 'main':
                    bars_log[f'{arm}_{k}'] = bars
                    reports[f'{arm}_{k}'] = exit_report(t, r, a_, j_, dev)
            res['R'] = (random_twin(lk, t, se, res['X'][0], res['X'][1], 4100 + draws.index(shard)), None, None)
            for k in KINDS:
                r = res[k][0]
                per_draw.setdefault(f'{arm}_{k}', {})[shard] = {'n': int(dev.sum()), 'netR': round(float(r[dev].mean()), 3) if dev.any() else 0,
                                                                't': ml.stats(r[dev])['t'], 'sumR': round(float(r[dev].sum()), 2)}
            if shard != 'main':
                continue
            gross_shift = (t['gross'].astype(float) - t['net'].astype(float)).fillna(0).values
            for k in KINDS:
                sid = f'{arm}_{k}'
                r = res[k][0]
                s = lay.restat(base, t, r, base['months'], exam_from, shadow_from, sid, NAMES[sid], f'{base["desc"]} {NAMES[sid]}.', gross_shift)
                strategies.append(s)
                un = None
                if arm in held and len(held[arm]):
                    ht = held[arm]
                    hse = trade_looks(lk, ht['row'].values)
                    hn = ht['net'].astype(float).values
                    if k == 'S':
                        hr = hn
                    elif k in ('X', 'X0'):
                        hr = policy(lk, preds[k], hse, untouched_bar(lk, preds[k], t, se, exam_from, months_all), hn)[0]
                    else:
                        hx = policy(lk, preds['X'], hse, untouched_bar(lk, preds['X'], t, se, exam_from, months_all), hn)
                        hr = random_twin(lk, ht, hse, hx[0], hx[1], 4999)
                    hm = sorted(set(ht['month']))
                    o, ms = lay.held_stats(ht, hr, hm)
                    un = {**o, 'months': ms}
                table.append({'id': sid, 'arm': arm, 'kind': k, 'name': NAMES[sid], 'dev': s['dev'], 'exam': s['exam'], 'shadow': s['shadow'], 'untouched': un,
                              'gain': round(float((r - net0)[dev].mean()), 3) if dev.any() else 0, 'pairedT': paired((r - net0)[dev]),
                              'examSumR': round(float(r[exam].sum()), 2), 'perMonthR': round(s['dev']['sumR'] / max(1, s['dev'].get('monthsTotal') or 1), 2)})
                log(sid, 'dev', s['dev']['netR'], 't', s['dev']['t'], 'n', s['dev']['n'], 'gain', table[-1]['gain'], 'paired t', table[-1]['pairedT'],
                    'exam', s['exam']['netR'], 'untouched', (un or {}).get('netR'))
    for row in table:
        row['draws'] = per_draw.get(row['id'], {})

    verdict = rule(table)
    best = verdict['pick'] or 'A_S'
    lean = {k: shares(gains[k], sets[k], labels, set(vp_keys)) for k in sets}
    result = {
        **{k: main_r[k] for k in ('v', 'runId', 'createdAt', 'code', 'period', 'examFrom', 'rows', 'stocks', 'days', 'setup', 'baselineTight',
                                  'decideFrom', 'shadowFrom', 'factLabels') if k in main_r},
        'iteration': ITERATION, 'changes': CHANGES, 'best': best, 'locked': 'A_S', 'overall': next(s for s in strategies if s['id'] == best)['overall'],
        'untouched': [], 'volChoice': None, 'strategies': strategies, 'noise': noise_of(per_draw.get('A_S', {})),
        'iter18': {'table': table, 'rule': RULE, 'verdict': verdict, 'exits': reports, 'bars': bars_log, 'lean': lean,
                   'actions': ACTION_NAMES, 'settings': {'trainMonths': TRAIN_MONTHS, 'minTrainMonths': MIN_TRAIN_MONTHS, 'barMonths': BAR_MONTHS, 'bars': BARS, 'maxLooks': MAX_LOOKS},
                   'looks': int(len(lk.row))},
    }
    json.dump(result, open(os.path.join(d, 'i18.json'), 'w'))
    log('verdict', verdict['message'])


def load_labels():
    """the facts' plain names and the volume-price set, from lib/ml/iter18.ts (the one source)"""
    src = open(os.path.join(os.path.dirname(__file__), '..', 'lib', 'ml', 'iter18.ts')).read()
    labels, vp = {'adrPct': 'Usual daily range (% of price)'}, []
    for k, l, v in re.findall(r"\['(\w+)', '((?:[^'\\]|\\.)*)', (true|false)\]", src):
        labels[k] = l.replace("\\'", "'")
        if v == 'true':
            vp.append(k)
    if len(vp) < 5:
        raise SystemExit('could not read the volume-price facts from lib/ml/iter18.ts')
    return labels, vp


def noise_of(draws):
    ds = [{'draw': k, 'n': v['n'], 'netR': v['netR'], 't': v['t'], 'devNetR': v['netR'], 'devT': v['t'], 'devGreen': [0, 0]} for k, v in draws.items()]
    if len(ds) < 2:
        return None
    dv = [x['devNetR'] for x in ds]
    return {'strategy': 'A_S', 'draws': ds, 'devMin': min(dv), 'devMax': max(dv), 'devMean': round(sum(dv) / len(dv), 3)}


def rule(table):
    """the rule fixed before the run (CHANGES in scripts/ml_iter18.py)"""
    by = {r['id']: r for r in table}
    versions = []
    for arm in ARMS:
        s = by.get(f'{arm}_S')
        if s is None:
            continue
        for k in ('X', 'X0'):
            r, rnd = by.get(f'{arm}_{k}'), by.get(f'{arm}_R')
            if r is None:
                continue
            beats = [sh for sh, v in r['draws'].items() if sh in s['draws'] and v['netR'] > s['draws'][sh]['netR']]
            un_ok = r['untouched'] is not None and s['untouched'] is not None and r['untouched']['netR'] >= s['untouched']['netR']
            checks = [
                {'label': f'adds +{RULE["beat"]}R a trade on the decide months', 'ok': r['gain'] >= RULE['beat'] - 1e-9},
                {'label': f'paired t {RULE["t"]}+', 'ok': r['pairedT'] >= RULE['t']},
                {'label': 'profitable on the exam and not worse than holding there', 'ok': bool(r['exam'].get('pass')) and r['examSumR'] >= s['examSumR']},
                {'label': 'not worse than holding on the untouched months', 'ok': bool(un_ok)},
                {'label': f'beats holding in {RULE["draws"]} of {len(r["draws"])} training draws', 'ok': len(beats) >= RULE['draws']},
                {'label': f'beats random exits by +{RULE["random"]}R', 'ok': rnd is not None and r['dev']['netR'] - rnd['dev']['netR'] >= RULE['random'] - 1e-9},
            ]
            versions.append({'id': r['id'], 'arm': arm, 'kind': k, 'name': r['name'], 'gain': r['gain'], 'checks': checks, 'pass': all(c['ok'] for c in checks)})
    vp = {}
    for arm in ARMS:
        x, x0 = by.get(f'{arm}_X'), by.get(f'{arm}_X0')
        xv = next((v for v in versions if v['id'] == f'{arm}_X'), None)
        if x and x0:
            gap = round(x['dev']['netR'] - x0['dev']['netR'], 3)
            vp[arm] = {'gap': gap, 'credit': bool(xv and xv['pass'] and gap >= RULE['vp'] - 1e-9)}
    passed = [v for v in versions if v['pass']]
    pick = max(passed, key=lambda v: by[v['id']]['perMonthR']) if passed else None
    if pick:
        msg = f'{pick["name"]} passes: {pick["gain"]:+.3f}R a trade over holding on the decide months.'
        if vp.get(pick['arm'], {}).get('credit'):
            msg += ' Volume-price adds to it (X beats X0).'
    else:
        near = max(versions, key=lambda v: sum(c['ok'] for c in v['checks'])) if versions else None
        msg = 'No exit version passes the rule: iteration 10\'s fixed stop and target stay.'
        if near:
            msg += f' Closest: {near["name"]} ({near["gain"]:+.3f}R a trade; failed: {", ".join(c["label"] for c in near["checks"] if not c["ok"])}).'
    return {'pick': pick['id'] if pick else None, 'outcome': 'better' if pick else 'not-better', 'message': msg, 'versions': versions, 'volumePrice': vp}


if __name__ == '__main__':
    main(sys.argv[1])
