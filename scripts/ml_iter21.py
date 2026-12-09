"""
Algo Lab iteration 21: Nik's idea on iteration 10. Move the short's entry up by the charges, so iteration 10's own entry
becomes the true break-even after costs. Same signals, same stop, same target, same quantity; only the entry moves.

    python scripts/ml_iter21.py <dir> <main | seed2 | ...>   writes <dir>/i21-<shard>.json   (one walk-forward draw: Algo Live as now)
    python scripts/ml_iter21.py <dir> merge                  writes <dir>/i21.json           (every entry version, the rule)

The walk-forward is iteration 10's, unchanged (ml_walkforward.py with Algo Live's strategy only): it decides WHICH signals are
taken (iteration 10's models, bars and cap of 2 a day). Each version then takes exactly those signals with a limit order
placed higher (lib/ml/iter21Sim.ts, entry.bin): C = this trade's charges in ticks, H = half of that, T2 / T4 = 2 / 4 ticks;
each waiting 10, 20 or 30 minutes. An order that never fills is no trade (0R) and its slot is not reused: that is the cost
of the idea, and the version is judged on it. Results are R of iteration 10's own risk, so they compare straight.

The question is money, not R a trade: every filled trade is better by construction, so R a filled trade proves nothing.
What matters is R a month over ALL signals, and whether the orders that never fill were iteration 10's winners.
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

ITERATION = 21
SHARDS = ['main', 'seed2', 'seed3', 'seed4', 'seed5']
OFFSETS = {'C': 'the charges in ticks (iteration 10\'s entry = break-even)', 'H': 'half the charges in ticks', 'T2': '2 ticks', 'T4': '4 ticks'}
LABELS = {'C': 'the charges', 'H': 'half the charges', 'T2': '2 ticks', 'T4': '4 ticks'}
WAITS = [10, 20, 30]
VARIANTS = [f'{o}{w}' for o in OFFSETS for w in WAITS]
RULE = {'devMore': 0.10, 'minExam': 15, 'minUntouched': 15, 'draws': 4}
EXAM_FROM, SHADOW_FROM = ml.EXAM_FROM, ml.SHADOW_FROM
CHANGES = [
    'Built on iteration 10 (Algo Live as now: F on ₹250–340, short only, entries 09:35–10:55, at most 2 a day, realistic fills, ₹300 risk). Same models, same bars, same signals.',
    'Each signal is entered with a limit order to sell higher than iteration 10\'s market entry: by this trade\'s charges in ticks (so iteration 10\'s entry becomes the true break-even after costs), by half of that, by 2 ticks and by 4 ticks; each order waits 10, 20 or 30 minutes and is cancelled if price reaches the target first.',
    'Stop, target and quantity stay exactly iteration 10\'s. An order that never fills is no trade (0R) and its slot is not reused.',
    'Cautious fills, as everywhere in Algo Lab: the limit fills only when price trades through it by the stock\'s liquidity ticks; in the minute it fills the stop counts and the target does not.',
    'Rule fixed before the run (against Algo Live as now), judged on R a month over all signals, not R a filled trade: decide months at least 10% more R a month and at least its R per R of deepest drawdown; exam months (15+ signals) and untouched months (15+ signals) at least its R a month; at least its exam R a month in 4 of 5 training draws.',
]


def configure(shard):
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.SHARD = shard
    ml.SEED_OFF = 0 if shard == 'main' else int(shard.replace('seed', '') or 0)
    ml.STRATEGIES = [{**ml._REAL, 'id': 'N1055', 'name': 'Algo Live as now (iteration 10)', 'desc': 'F as Algo Live trades it: market entry.'}]
    ml.LOCKED = 'N1055'
    ml.VOL_ORDER = []
    ml.UNTOUCHED = ['N1055']
    ml._UNTOUCHED_MODELS.clear()
    ml._LOOKUP.clear()


def run(d, shard):
    if shard not in SHARDS:
        raise SystemExit(f'unknown shard {shard}')
    configure(shard)
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))
    s = res['strategies'][0]
    keep = {'shard': shard, 'runId': res.get('runId'), 'period': res.get('period'), 'stocks': res.get('stocks'),
            'trades': s['trades'], 'months': [m['month'] for m in s['months']],
            'untouched': [{'id': u['id'], 'trades': u.get('trades') or [], 'months': [m['month'] if isinstance(m, dict) else m for m in u.get('months') or []]}
                          for u in res.get('untouched') or []]}
    json.dump(keep, open(os.path.join(d, f'i21-{shard}.json'), 'w'))
    os.remove(made)


# ---- the entry records --------------------------------------------------------------------------------------------------

def load_entries(d):
    """entry.bin -> {(sym, day, slot): {col: value}}"""
    head = json.load(open(os.path.join(d, 'entry.json')))
    raw = np.fromfile(os.path.join(d, 'entry.bin'), dtype=np.float32)
    w = head['width']
    if raw.size % w:
        raise SystemExit('entry.bin is not a whole number of records')
    a = raw.reshape(-1, w)
    cols = head['cols']
    syms, dates = head['symbols'], head['dates']
    ci = {c: i for i, c in enumerate(cols)}
    out = {}
    for r in a:
        key = (syms[int(r[ci['sym']])], dates[int(r[ci['date']])], int(r[ci['slot']]))
        out[key] = {c: float(r[ci[c]]) for c in cols[3:]}
    return out


def slot_of(hhmm):
    h, m = hhmm.split(':')
    return int(h) * 60 + int(m) - 555


def frame(trades, entries):
    """[day, sym, time, side, pred, net, ...] -> one row per signal: the control's result and every version's (NaN = no fill)"""
    rows, missing = [], 0
    for t in trades:
        day, sym, tm, net = t[0], t[1], t[2], t[5]
        e = entries.get((sym, day, slot_of(tm)))
        if e is None or net is None:
            missing += 1
            continue
        rows.append({'day': day, 'time': tm, 'sym': sym, 'ctrl': float(net), 'sim': e['ctrl'], 'cTicks': e['cTicks'], **{v: e[v] for v in VARIANTS}})
    df = pd.DataFrame(rows, columns=['day', 'time', 'sym', 'ctrl', 'sim', 'cTicks'] + VARIANTS)
    if len(df):
        df = df.sort_values(['day', 'time']).reset_index(drop=True)
    df['month'] = df['day'].str.slice(0, 7) if len(df) else pd.Series(dtype=object)
    return df, missing


def period(df, part):
    if not len(df):
        return df
    m = df['month']
    if part == 'dev':
        return df[m < EXAM_FROM]
    if part == 'exam':
        return df[(m >= EXAM_FROM) & (m < SHADOW_FROM)]
    if part == 'shadow':
        return df[m >= SHADOW_FROM]
    return df


def part_months(months, part):
    if part == 'dev':
        return [m for m in months if m < EXAM_FROM]
    if part == 'exam':
        return [m for m in months if EXAM_FROM <= m < SHADOW_FROM]
    if part == 'shadow':
        return [m for m in months if m >= SHADOW_FROM]
    return list(months)


def summary(df, col, months):
    """one version over the given months: every signal counts (an unfilled order = 0R), every month counts (traded or not)"""
    n_months = max(1, len(months))
    if not len(df):
        return {'signals': 0, 'fills': 0, 'fillRate': 0.0, 'rFill': 0.0, 'sumR': 0.0, 'rMonth': 0.0, 't': 0.0, 'hit': 0.0, 'maxDD': 0.0,
                'pain': 0.0, 'worstMonth': 0.0, 'monthsGreen': 0, 'months': len(months), 'filledCtrl': None, 'missedCtrl': None, 'missed': 0}
    x = df[col].astype(float).values
    filled = np.isfinite(x)
    per = np.where(filled, x, 0.0)
    f = x[filled]
    sd = float(f.std(ddof=1)) if len(f) > 1 else 0.0
    eq = np.concatenate([[0.0], np.cumsum(per)])
    dd = float((np.maximum.accumulate(eq) - eq).max())
    s = float(per.sum())
    by_m = pd.Series(per, index=df['month'].values).groupby(level=0).sum().reindex(months, fill_value=0.0) if len(months) else pd.Series(dtype=float)
    ctrl = df['ctrl'].astype(float).values
    return {'signals': int(len(x)), 'fills': int(filled.sum()), 'fillRate': round(float(filled.mean()), 3),
            'rFill': round(float(f.mean()), 3) if len(f) else 0.0, 'sumR': round(s, 2), 'rMonth': round(s / n_months, 2),
            't': round(float(f.mean()) / (sd / math.sqrt(len(f))), 2) if sd > 0 else 0.0, 'hit': round(float((f > 0).mean()), 3) if len(f) else 0.0,
            'maxDD': round(dd, 2), 'pain': round(s / dd, 2) if dd > 0 else (round(s, 2) if s > 0 else 0.0),
            'worstMonth': round(float(by_m.min()), 2) if len(by_m) else 0.0, 'monthsGreen': int((by_m > 0).sum()), 'months': int(len(by_m)),
            # the heart of it: what iteration 10 made on the signals this version filled, and on the ones it missed
            'filledCtrl': round(float(ctrl[filled].mean()), 3) if filled.any() else None,
            'missedCtrl': round(float(ctrl[~filled].mean()), 3) if (~filled).any() else None, 'missed': int((~filled).sum())}


def rr(x):
    return '–' if x is None else f'{x:+.2f}R'


def beats(a, b, more=0.0):
    return a > b and a >= b + more * abs(b)


def merge(d):
    shards = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i21-(main|seed\d+)\.json$', f)
        if m:
            shards[m.group(1)] = json.load(open(os.path.join(d, f)))
    if 'main' not in shards:
        raise SystemExit('the main draw is missing')
    entries = load_entries(d)
    main = shards['main']
    df, missing = frame(main['trades'], entries)
    months = main['months']
    u = next((x for x in main.get('untouched') or [] if x['id'] == 'N1055'), None)
    ud, umissing = frame(u['trades'], entries) if u else (frame([], entries)[0], 0)
    umonths = (u or {}).get('months') or []
    dfs = {sh: frame(s['trades'], entries)[0] for sh, s in shards.items()}
    # the simulator against the walk-forward's own trade results: they must be the same trades
    same = int((np.abs(df['sim'] - df['ctrl']) <= 0.011).sum()) if len(df) else 0

    def row(col, vid, name, desc):
        r = {'id': vid, 'name': name, 'desc': desc,
             'dev': summary(period(df, 'dev'), col, part_months(months, 'dev')), 'exam': summary(period(df, 'exam'), col, part_months(months, 'exam')),
             'shadow': summary(period(df, 'shadow'), col, part_months(months, 'shadow')), 'all': summary(df, col, months),
             'untouched': summary(ud, col, umonths),
             'byMonth': {k: round(float(v), 2) for k, v in df.assign(_r=np.where(np.isfinite(df[col].astype(float)), df[col].astype(float), 0.0)).groupby('month')['_r'].sum().items()} if len(df) else {},
             'draws': {}}
        for sh, x in dfs.items():
            e = period(x, 'exam')
            r['draws'][sh] = {'examRMonth': summary(e, col, part_months(shards[sh]['months'], 'exam'))['rMonth'], 'examSignals': int(len(e)),
                              'devRMonth': summary(period(x, 'dev'), col, part_months(shards[sh]['months'], 'dev'))['rMonth']}
        r['money'] = {'perMonth300': round(r['all']['rMonth'] * ml.RISK)}
        return r

    table = [row('ctrl', 'N1055', 'Algo Live as now (market entry)', 'Iteration 10 exactly: sells at market, 1+ ticks under the 10-min close.')]
    for o, oname in OFFSETS.items():
        for w in WAITS:
            v = f'{o}{w}'
            table.append(row(v, v, f'Entry up by {LABELS[o]}, wait {w} min', f'Sell limit {oname} above iteration 10\'s entry, waiting {w} minutes; stop, target and quantity unchanged.'))
    by = {r['id']: r for r in table}
    ctrl = by['N1055']
    versions = []
    for r in table[1:]:
        won = [k for k, v in r['draws'].items() if k in ctrl['draws'] and v['examSignals'] > 0 and v['examRMonth'] >= ctrl['draws'][k]['examRMonth']]
        checks = [
            {'label': f'decide months: at least {round(RULE["devMore"] * 100)}% more R a month than Algo Live as now', 'ok': beats(r['dev']['rMonth'], ctrl['dev']['rMonth'], RULE['devMore'])},
            {'label': 'decide months: at least its R per R of deepest drawdown', 'ok': r['dev']['pain'] >= ctrl['dev']['pain']},
            {'label': f'exam months ({RULE["minExam"]}+ signals): at least its R a month', 'ok': r['exam']['signals'] >= RULE['minExam'] and r['exam']['rMonth'] >= ctrl['exam']['rMonth']},
            {'label': f'untouched months ({RULE["minUntouched"]}+ signals): at least its R a month', 'ok': r['untouched']['signals'] >= RULE['minUntouched'] and r['untouched']['rMonth'] >= ctrl['untouched']['rMonth']},
            {'label': f'exam R a month at least Algo Live as now\'s in {RULE["draws"]} of {len(r["draws"])} training draws', 'ok': len(won) >= RULE['draws']},
        ]
        versions.append({'id': r['id'], 'name': r['name'], 'checks': checks, 'pass': all(c['ok'] for c in checks), 'drawsBeating': len(won)})
    passed = [v for v in versions if v['pass']]
    best = max(passed, key=lambda v: by[v['id']]['all']['rMonth']) if passed else None

    # did the orders that never filled turn out to be the winners? (iteration 10's result on missed vs filled signals, all months)
    sel = []
    for r in table[1:]:
        a = r['all']
        if a['missed'] and a['filledCtrl'] is not None and a['missedCtrl'] is not None:
            sel.append({'id': r['id'], 'filledCtrl': a['filledCtrl'], 'missedCtrl': a['missedCtrl'], 'missed': a['missed'], 'fillRate': a['fillRate']})
    c20 = next((x for x in sel if x['id'] == 'C20'), None)
    if c20:
        winners = c20['missedCtrl'] > c20['filledCtrl']
        sel_msg = (f'With the entry moved up by the charges (20-minute wait), {round(c20["fillRate"] * 100)}% of signals filled. On the ones that never filled, '
                   f'iteration 10 made {rr(c20["missedCtrl"])} a trade; on the ones that did, {rr(c20["filledCtrl"])}. '
                   + ('The orders that never fill are the better trades: the idea gives away winners to improve the rest.' if winners
                      else 'The orders that never fill are not the better trades: the higher entry is not costing winners.'))
    elif by.get('C20') and by['C20']['all']['signals'] and not by['C20']['all']['missed']:
        sel_msg = 'With the entry moved up by the charges (20-minute wait), every signal filled: no winners were given away.'
    else:
        sel_msg = 'Too few signals to compare the filled and missed orders.'

    a = ctrl['all']
    if best:
        b = by[best['id']]
        msg = (f'{best["name"]} beats Algo Live as now: {b["all"]["rMonth"]:+.2f}R a month vs {a["rMonth"]:+.2f}R over all months '
               f'(about ₹{b["money"]["perMonth300"]:,} vs ₹{ctrl["money"]["perMonth300"]:,} a month at ₹300 risk), {round(b["all"]["fillRate"] * 100)}% of signals filled.')
    else:
        near = max(versions, key=lambda v: (sum(c['ok'] for c in v['checks']), by[v['id']]['all']['rMonth'])) if versions else None
        msg = 'Moving the entry up does not beat Algo Live as now: keep the market entry.'
        if near:
            nb = by[near['id']]
            msg += (f' Closest: {near["name"]} ({nb["all"]["rMonth"]:+.2f}R a month vs {a["rMonth"]:+.2f}R; failed: '
                    + ', '.join(c['label'] for c in near['checks'] if not c['ok']) + ').')
    out = {'table': table, 'versions': versions, 'rule': RULE, 'control': 'N1055', 'draws': sorted(shards),
           'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
           'selection': {'rows': sel, 'message': sel_msg},
           'check': {'signals': int(len(df)), 'missing': missing + umissing, 'simSame': same,
                     'cTicks': {'median': round(float(df['cTicks'].median()), 1) if len(df) else None,
                                'p10': round(float(df['cTicks'].quantile(0.1)), 1) if len(df) else None,
                                'p90': round(float(df['cTicks'].quantile(0.9)), 1) if len(df) else None}},
           'period': main.get('period'), 'stocks': main.get('stocks')}
    json.dump(out, open(os.path.join(d, 'i21.json'), 'w'))
    ml.log('missed vs filled', sel_msg)
    ml.log('verdict', msg)


if __name__ == '__main__':
    if sys.argv[2] == 'merge':
        merge(sys.argv[1])
    else:
        run(sys.argv[1], sys.argv[2])
