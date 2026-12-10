"""
Algo Lab iteration 22: what held up across iterations 1-21, put together, judged on a rule fixed before the run.

    python scripts/ml_iter22.py <dir> <narrow|wide> <main|seed2..5>   writes <dir>/i22-<universe>-<shard>.json  (one draw)
    python scripts/ml_iter22.py <dir> merge                            writes <dir>/i22i.json  (the vetoes, the rule)
    python scripts/ml_iter22.py <dir> swing                            writes <dir>/i22s.json  (the daily volume-price swing)

Intraday. Iteration 10's setup (F: short a stretched stock 09:35-10:55, stop and target ½ its usual daily range, market entry,
first 2 a day, realistic fills) on the universe where its edge before costs was twice as big (₹250-1000, iterations 12-15),
in stocks liquid enough that costs stay small:
  narrow  N1055       Algo Live as now (₹250-340, ₹300 risk): the control
  wide    W           ₹250-1000, every stock, ₹300 risk
          W100        ₹250-1000, ₹100 crore+ a day, ₹300 risk
          W100_P1/P3  the same at ₹1 lakh / ₹3 lakh positions (the next size steps: big-position charges and the market
                      impact of that order)
          placebo     W100 learned from shuffled outcomes: must show no edge
  "+W3" on every version (in merge): sit out the week after a week that lost 3R or more (iteration 20: it passed 4 of 6
  checks). The models, facts and bar recipe are iteration 10's; ml_walkforward.py and lib/ml/grid.ts are not changed.

Swing. The strongest volume-price result in the ledger (iteration 20's swing re-run): buy a results-day gap up on 2x volume,
stop 2x the daily range, trailing or fixed exit (and the ML pick among the setups). It failed on the exam months, on drawdown at
₹20,000 with 3 full-size positions, and on correlation with Algo Live. The drawdown fix: each trade risks 1% of the capital.
Everything else in iteration 19's rule is unchanged.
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

ITERATION = 22
SHARDS = ['main', 'seed2', 'seed3', 'seed4', 'seed5']
CAP = 2
WEEK_STOP = -3.0
POSITIONS = {'P1': 100_000, 'P3': 300_000}
FLOOR_CR = 100
RISK = 300
RULE = {'netR': 0.04, 't': 2.0, 'minDev': 150, 'minExam': 15, 'minUntouched': 15, 'placeboR': 0.02}
EXAM_FROM, SHADOW_FROM = ml.EXAM_FROM, ml.SHADOW_FROM
CHANGES = [
    'Built from what held up across iterations 1–21 (the review of all of them): iteration 10\'s setup itself carries the edge (about +0.09R a trade before costs in every run), costs and slippage take about as much at ₹250–340, and on ₹250–1000 the edge before costs was about twice as big (iterations 12–15).',
    'Intraday: F exactly as Algo Live trades it (short, 09:35–10:55, stop and target ½ the usual daily range, market entry, first 2 a day, realistic fills scaled to the price), on ₹250–1000: every stock, and stocks trading ₹100 crore+ a day; at ₹300 risk and at ₹1 lakh and ₹3 lakh positions (big-position charges plus the market impact of that order). Control: Algo Live as now (₹250–340, ₹300 risk). Placebo kept.',
    'Every version also with "sit out the week after a −3R week" (iteration 20: passed 4 of 6 checks), decided only from weeks already closed.',
    'Swing: results day gap up on 2× volume (iteration 20\'s strongest result: +0.35R a trade, t 2.9) and the ML pick among the setups, re-tested with each trade risking 1% of ₹20,000 instead of a full third of it, the fix for its drawdown; iteration 19\'s rule otherwise unchanged.',
    'Rule fixed before the run, intraday (each version against Algo Live as now): decide months +0.04R a trade after costs, t 2+, 150+ trades; more R a month than the control; exam months (15+ trades) profitable and at least the control\'s R a month; untouched months (15+ trades) profitable; positive in all 5 training draws, their average above the control\'s best draw; the placebo shows no edge. Of those, the most R a month at ₹300 risk wins; the largest size that also passes says how far to step up.',
]


def strategies(universe):
    if universe == 'narrow':
        return [{**ml._REAL, 'id': 'N1055', 'name': 'Algo Live as now (₹250–340, ₹300 risk)', 'desc': 'Iteration 10 as Algo Live trades it.'}]
    floor = FLOOR_CR * 1e7
    out = [
        {**ml._REAL, 'id': 'W', 'name': '₹250–1000, every stock, ₹300 risk', 'desc': 'F as live on every ₹250–1000 stock (₹17 crore+ a day), realistic fills scaled to the price.'},
        {**ml._REAL, 'id': 'W100', 'minTurnover': floor, 'name': f'₹250–1000, ₹{FLOOR_CR} cr+ a day, ₹300 risk', 'desc': f'The same, only stocks trading ₹{FLOOR_CR} crore+ a day.'},
    ]
    for k, pos in POSITIONS.items():
        out.append({**ml._REAL, 'id': f'W100_{k}', 'S': f'nbSx_{k.lower()}', 'minTurnover': floor, 'pos': pos,
                    'name': f'₹250–1000, ₹{FLOOR_CR} cr+ a day, ₹{pos // 100_000} lakh positions',
                    'desc': f'The same at ₹{pos // 100_000} lakh positions: big-position charges and the market impact of that order.'})
    out.append({**ml._REAL, 'id': 'placebo', 'yS': 'nbS_shuf', 'minTurnover': floor, 'name': f'Placebo, ₹250–1000, ₹{FLOOR_CR} cr+ (shuffled outcomes)',
                'desc': 'Learned from outcomes shuffled among stocks of the same month and minute; traded on the real ones: must show no edge.'})
    return out


def add_sizes(df):
    """realistic fills at each position size: the charges of a big position (nbS3 - nbS: the same fills at ~₹3 lakh and at
    ₹300 risk differ only in charges, a flat share of the trade above ~₹67k) and the market impact of the order"""
    big = df['nbSx'].values + (df['nbS3'].values - df['nbS'].values)
    for k, pos in POSITIONS.items():
        df[f'nbSx_{k.lower()}'] = big - mw.impact_r(df, pos)
    return df


def configure(universe, shard):
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.MAX_PER_DAY = CAP
    ml.MAX_PER_SIDE = CAP
    ml.allowed = mw.allowed  # the turnover floor (no market gate here)
    ml.SHARD = shard
    ml.SEED_OFF = 0 if shard == 'main' else int(shard.replace('seed', '') or 0)
    st = strategies(universe)
    ml.STRATEGIES = st if shard == 'main' else [s for s in st if s['id'] != 'placebo']
    ml.LOCKED = 'N1055' if universe == 'narrow' else 'W100'
    ml.VOL_ORDER = []
    ml.UNTOUCHED = [s['id'] for s in st if s['id'] != 'placebo']
    ml._UNTOUCHED_MODELS.clear()
    ml._LOOKUP.clear()
    load0 = mw._load

    def load(d):
        head, df = load0(d)
        if universe == 'narrow':
            df = df[df['inNarrow'].values == 1].reset_index(drop=True)
        else:
            note_stop_pct(df)
        return head, add_sizes(df)
    ml.load = load


STOP_PCT = {'v': None}  # the stop as % of price for a typical W100 trade (½ the usual daily range, median at 09:35)


def note_stop_pct(df):
    try:
        first = df[df['slot'].values == df['slot'].min()]
        ok = mw.turnover_rs(first) >= FLOOR_CR * 1e7
        STOP_PCT['v'] = round(float(np.median(first['adrPct'].values[ok])) * 0.5, 3) if ok.any() else None  # grid.ts WIDE_STOP_ADR
    except Exception:  # noqa: BLE001
        STOP_PCT['v'] = None


def run(d, universe, shard):
    if universe not in ('narrow', 'wide') or shard not in SHARDS:
        raise SystemExit(f'unknown universe / shard {universe} {shard}')
    configure(universe, shard)
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))
    for s in res['strategies']:  # never more than 2 a day
        per = {}
        for t in s['trades']:
            per[t[0]] = per.get(t[0], 0) + 1
        if max(per.values(), default=0) > CAP:
            raise SystemExit(f"{s['id']}: more than {CAP} trades on one day")
    keep = {'universe': universe, 'shard': shard, 'runId': res.get('runId'), 'period': res.get('period'), 'stocks': res.get('stocks'),
            'stopPct': STOP_PCT['v'] if universe == 'wide' else None,
            'strategies': [{'id': s['id'], 'name': s['name'], 'desc': s.get('desc'), 'trades': s['trades'], 'months': [m['month'] for m in s['months']]} for s in res['strategies']],
            'untouched': [{'id': u['id'], 'trades': u.get('trades') or [], 'months': [m['month'] if isinstance(m, dict) else m for m in u.get('months') or []]}
                          for u in res.get('untouched') or []]}
    json.dump(keep, open(os.path.join(d, f'i22-{universe}-{shard}.json'), 'w'))
    os.remove(made)


# ---- merge: vetoes, statistics, the rule --------------------------------------------------------------------------------

def frame(rows):
    df = pd.DataFrame([r[:6] for r in rows], columns=['day', 'sym', 'time', 'side', 'pred', 'net'])
    if not len(df):
        return df.assign(month=pd.Series(dtype=object), week=pd.Series(dtype=object))
    df['net'] = df['net'].astype(float)
    df = df.sort_values(['day', 'time']).reset_index(drop=True)
    df['month'] = df['day'].str.slice(0, 7)
    df['week'] = pd.to_datetime(df['day']).dt.strftime('%G-W%V')
    return df


def week_veto(df):
    """sit out the calendar week right after a week that lost 3R or more; decided only from weeks already closed, and a week
    sat out has no result of its own (so it never triggers another)"""
    if not len(df):
        return df
    start = {w: pd.Timestamp.fromisocalendar(int(w.split('-W')[0]), int(w.split('-W')[1]), 1) for w in df['week'].unique()}
    keep, prev_week, prev_sum = [], None, 0.0
    for w in sorted(start, key=lambda x: start[x]):
        if prev_week is not None and prev_sum <= WEEK_STOP and (start[w] - start[prev_week]).days == 7:
            prev_week, prev_sum = w, 0.0  # sat out
            continue
        keep.append(w)
        prev_week, prev_sum = w, float(df.loc[df['week'] == w, 'net'].sum())
    return df[df['week'].isin(set(keep))].reset_index(drop=True)


def part(df, months, which):
    if which == 'dev':
        keep = [m for m in months if m < EXAM_FROM]
    elif which == 'exam':
        keep = [m for m in months if EXAM_FROM <= m < SHADOW_FROM]
    elif which == 'shadow':
        keep = [m for m in months if m >= SHADOW_FROM]
    else:
        keep = list(months)
    return (df[df['month'].isin(keep)] if len(df) else df), keep


def summary(df, months):
    n_m = max(1, len(months))
    if not len(df):
        return {'n': 0, 'netR': 0.0, 't': 0.0, 'sumR': 0.0, 'rMonth': 0.0, 'maxDD': 0.0, 'pain': 0.0, 'worstMonth': 0.0, 'monthsGreen': 0, 'months': len(months)}
    x = df['net'].values.astype(float)
    sd = float(x.std(ddof=1)) if len(x) > 1 else 0.0
    eq = np.concatenate([[0.0], np.cumsum(x)])
    dd = float((np.maximum.accumulate(eq) - eq).max())
    by_m = df.groupby('month')['net'].sum().reindex(months, fill_value=0.0)
    s = float(x.sum())
    return {'n': int(len(x)), 'netR': round(float(x.mean()), 3), 't': round(float(x.mean()) / (sd / math.sqrt(len(x))), 2) if sd > 0 else 0.0,
            'sumR': round(s, 2), 'rMonth': round(s / n_m, 2), 'maxDD': round(dd, 2), 'pain': round(s / dd, 2) if dd > 0 else round(max(s, 0.0), 2),
            'worstMonth': round(float(by_m.min()), 2), 'monthsGreen': int((by_m > 0).sum()), 'months': int(len(by_m))}


def risk_inr(vid, stop_pct):
    """rupees at risk a trade for a version: ₹300, or the position x the typical stop (% of price)"""
    m = re.search(r'_P(\d)', vid)
    if not m:
        return RISK
    pos = POSITIONS[f'P{m.group(1)}']
    return round(pos * (stop_pct or 1.5) / 100)


def merge(d):
    got = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i22-(narrow|wide)-(main|seed\d+)\.json$', f)
        if m:
            got[(m.group(1), m.group(2))] = json.load(open(os.path.join(d, f)))
    if ('narrow', 'main') not in got or ('wide', 'main') not in got:
        raise SystemExit('a main draw is missing')
    stop_pct = got[('wide', 'main')].get('stopPct')
    rows, base = [], {}
    for universe in ('narrow', 'wide'):
        main = got[(universe, 'main')]
        for s in main['strategies']:
            base[s['id']] = (universe, s)
    order = ['N1055', 'W', 'W100', 'W100_P1', 'W100_P3', 'placebo']
    for vid in [v for v in order if v in base]:
        universe, s = base[vid]
        main = got[(universe, 'main')]
        u = next((x for x in main.get('untouched') or [] if x['id'] == vid), None)
        for veto in ('', 'W3'):
            if veto and vid == 'placebo':
                continue
            f = (lambda x: week_veto(x)) if veto else (lambda x: x)
            df = f(frame(s['trades']))
            months = s['months']
            row = {'id': vid + ('+W3' if veto else ''), 'base': vid, 'veto': veto, 'universe': universe,
                   'name': s['name'] + (' · sit out the week after a −3R week' if veto else ''), 'desc': s.get('desc'),
                   'dev': summary(*part(df, months, 'dev')), 'exam': summary(*part(df, months, 'exam')),
                   'shadow': summary(*part(df, months, 'shadow')), 'all': summary(df, months),
                   'untouched': summary(f(frame(u['trades'])), u['months']) if u else summary(frame([]), []),
                   'byMonth': {k: round(float(v), 2) for k, v in df.groupby('month')['net'].sum().items()} if len(df) else {},
                   'draws': {}}
            for (uu, sh), r in got.items():
                if uu != universe:
                    continue
                x = next((y for y in r['strategies'] if y['id'] == vid), None)
                if x is None:
                    continue
                dx = f(frame(x['trades']))
                row['draws'][sh] = {'dev': summary(*part(dx, x['months'], 'dev'))['netR'], 'exam': summary(*part(dx, x['months'], 'exam'))['netR'],
                                    'devRMonth': summary(*part(dx, x['months'], 'dev'))['rMonth']}
            ri = risk_inr(vid, stop_pct)
            row['money'] = {'riskInr': ri, 'perMonth': round(row['all']['rMonth'] * ri), 'devPerMonth': round(row['dev']['rMonth'] * ri)}
            rows.append(row)
    by = {r['id']: r for r in rows}
    ctrl = by['N1055']
    pl = by.get('placebo')
    placebo_ok = pl is None or not (pl['dev']['netR'] >= RULE['placeboR'] and pl['dev']['t'] >= 1.0)
    ctrl_best = max([v['dev'] for v in ctrl['draws'].values()], default=ctrl['dev']['netR'])
    versions = []
    for r in rows:
        if r['base'] in ('N1055', 'placebo'):
            continue
        dv = [v['dev'] for v in r['draws'].values()]
        checks = [
            {'label': f'decide months: +{RULE["netR"]}R a trade after costs, t {RULE["t"]}+, {RULE["minDev"]}+ trades',
             'ok': r['dev']['netR'] >= RULE['netR'] and r['dev']['t'] >= RULE['t'] and r['dev']['n'] >= RULE['minDev']},
            {'label': 'decide months: more R a month than Algo Live as now', 'ok': r['dev']['rMonth'] > ctrl['dev']['rMonth']},
            {'label': f'exam months ({RULE["minExam"]}+ trades): profitable and at least Algo Live as now\'s R a month',
             'ok': r['exam']['n'] >= RULE['minExam'] and r['exam']['sumR'] > 0 and r['exam']['rMonth'] >= ctrl['exam']['rMonth']},
            {'label': f'untouched months ({RULE["minUntouched"]}+ trades): profitable', 'ok': r['untouched']['n'] >= RULE['minUntouched'] and r['untouched']['sumR'] > 0},
            {'label': 'positive in all 5 training draws, their average above Algo Live as now\'s best draw',
             'ok': len(dv) >= 5 and all(x > 0 for x in dv) and float(np.mean(dv)) > ctrl_best},
            {'label': 'the placebo shows no edge', 'ok': placebo_ok},
        ]
        versions.append({'id': r['id'], 'name': r['name'], 'checks': checks, 'pass': all(c['ok'] for c in checks), 'riskInr': r['money']['riskInr']})
    passed = [v for v in versions if v['pass']]
    at300 = [v for v in passed if v['riskInr'] == RISK]
    best = max(at300, key=lambda v: by[v['id']]['all']['rMonth']) if at300 else None
    sized = [v for v in passed if v['riskInr'] != RISK]
    biggest = max(sized, key=lambda v: v['riskInr']) if sized else None
    if best:
        b = by[best['id']]
        msg = (f'{best["name"]} beats Algo Live as now: {b["all"]["rMonth"]:+.2f}R a month vs {ctrl["all"]["rMonth"]:+.2f}R '
               f'({b["dev"]["netR"]:+.2f}R a trade, t {b["dev"]["t"]} on the decide months; about ₹{b["money"]["perMonth"]:,} a month at ₹300 risk).')
        if biggest:
            msg += f' It also holds at {by[biggest["id"]]["name"].split(", ")[-1].replace(" · sit out the week after a −3R week", "")} (about ₹{by[biggest["id"]]["money"]["perMonth"]:,} a month).'
    else:
        near = max(versions, key=lambda v: (sum(c['ok'] for c in v['checks']), by[v['id']]['all']['rMonth'])) if versions else None
        msg = 'Nothing beats Algo Live as now on the rule: keep iteration 10.'
        if near:
            msg += f' Closest: {near["name"]} (failed: ' + ', '.join(c['label'] for c in near['checks'] if not c['ok']) + ').'
    out = {'table': rows, 'versions': versions, 'rule': RULE, 'control': 'N1055', 'draws': sorted({sh for (_, sh) in got}),
           'verdict': {'pick': best['id'] if best else None, 'size': biggest['id'] if best and biggest else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
           'stopPct': stop_pct, 'period': got[('wide', 'main')].get('period'), 'stocks': got[('wide', 'main')].get('stocks')}
    json.dump(out, open(os.path.join(d, 'i22i.json'), 'w'))
    ml.log('verdict', msg)


def swing(d):
    """the results-day volume swing (and the ML pick), each trade risking 1% of ₹20,000; iteration 19's rule otherwise"""
    import ml_swing as sw
    sw.ITERATION = ITERATION
    sw.SETUPS = ['RES', 'ML']
    # 'cash' (what the rule, the card and the export read) is now the risk-sized mode; MTF and the ₹25 lakh check as before
    sw.MODES = {
        'cash': {'name': '₹20,000 cash, 3 positions, each risking 1% (₹200)', 'capital': 20_000, 'lev': 1, 'maxPos': 3, 'riskPct': 0.01},
        'mtf': sw.MODES['mtf'], 'scale': sw.MODES['scale'],
    }
    sw.CHANGES = [c for c in CHANGES if c.startswith('Swing')] + [
        'Judged on ₹20,000 with each trade risking 1% (₹200): a position is at most a third of the capital and its stop (2× the daily range) loses at most ₹200. Full-size positions (a third of ₹20,000 each) are shown beside it.']
    sw.main(d, out='i22s.json')


if __name__ == '__main__':
    if sys.argv[2] == 'merge':
        merge(sys.argv[1])
    elif sys.argv[2] == 'swing':
        swing(sys.argv[1])
    else:
        run(sys.argv[1], sys.argv[2], sys.argv[3])
