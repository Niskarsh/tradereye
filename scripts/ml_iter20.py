"""
Algo Lab iteration 20, intraday part: is selectivity the answer? Built on iteration 10 (Algo Live as now).

    python scripts/ml_iter20.py <dir> <main | seed2 | ...>   writes <dir>/i20i-<shard>.json   (one walk-forward draw)
    python scripts/ml_iter20.py <dir> merge                  writes <dir>/i20i.json           (score check, vetoes, the rule)
    python scripts/ml_iter20.py <dir> swing                  writes <dir>/i20s.json           (iteration 19's swing test, fixed data)

Everything is iteration 10's strategy on ₹250-340 (F as Algo Live trades it, realistic fills, ₹300 risk, entries 09:35-10:55,
at most 2 a day), iteration 10's models and facts. Only how picky it is changes:
  N1055  Algo Live as now: each month's bar is the one that made the most on the 3 months before
  S5     a stricter bar: only bars that let through about 1 trade a day on average (~5 a week) on those months
  S3     stricter still: about 0.6 a day (~3 a week)
Never "the first 5 that qualify": the bar is set on past months only, so a quiet week simply has fewer trades. The cap of 2 a
day stays. All three share the same models (only the bar differs), so differences are the bar, not training luck.
On top of each, two day-level vetoes, decided only from days already closed:
  +M4    stop for the rest of the month once the month is 4R down
  +W3    sit out the week after a week that lost 3R or more
And a score check (no new version): Algo Live as now's own trades split into fifths by how far the model's score cleared that
month's bar. If the strongest fifth is not clearly better than the weakest on months the model never saw, being pickier
cannot help. ml_walkforward.py is not changed.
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

ITERATION = 20
SHARDS = ['main', 'seed2', 'seed3', 'seed4', 'seed5']
BASES = ['N1055', 'S5', 'S3']
VETOES = {'': 'no veto', 'M4': 'stop for the month at −4R', 'W3': 'sit out the week after a −3R week'}
MONTH_STOP = -4.0
WEEK_STOP = -3.0
RULE = {'devT': 2.0, 'devPain': 1.2, 'minExam': 15, 'minUntouched': 15, 'draws': 4}
EXAM_FROM, SHADOW_FROM = ml.EXAM_FROM, ml.SHADOW_FROM
CHANGES = [
    'Intraday, built on iteration 10 (Algo Live as now: F on ₹250–340, short only, entries 09:35–10:55, at most 2 a day, realistic fills, ₹300 risk). Same models, same facts; only how picky it is changes.',
    'Stricter bars, set each month on the 3 months before (never filled first-come): about 1 trade a day (~5 a week) and about 0.6 a day (~3 a week); the cap of 2 a day stays.',
    'Day-level vetoes on top of each, decided only from days already closed: stop for the rest of the month once it is 4R down; sit out the week after a week that lost 3R or more.',
    'Score check: Algo Live as now\'s own trades in fifths by how far the score cleared that month\'s bar. If the top fifth is not clearly better than the bottom on unseen months, selectivity cannot help.',
    'Rule fixed before the run (against Algo Live as now): decide months t 2.0+ and 20% more R per R of deepest drawdown; profitable on the exam months (15+ trades) with at least its R a trade; untouched months (15+ trades) at least its R a trade; at least its exam R a trade in 4 of 5 training draws; all months at least its R per R of drawdown.',
    'Swing: iteration 19 re-run on corrected daily data. Its 2015–2018 candles had come back dated 2025–2028 (a timestamp guess), which mixed two price levels from 2025 on and made every swing number meaningless; 1,064 stocks were also lost when one 4-year piece failed. Fixed, plus splits and bonuses evened out (Dhan\'s daily candles are not adjusted).',
]


def strategies():
    return [
        {**ml._REAL, 'id': 'N1055', 'name': 'Algo Live as now (iteration 10)', 'desc': 'F as Algo Live trades it: the bar that made the most on the 3 months before.'},
        {**ml._REAL, 'id': 'S5', 'name': 'Stricter bar: ~5 a week', 'perDay': 1.0, 'minVal': 20,
         'desc': 'Only bars that let through about 1 trade a day on average on the 3 months before; at most 2 a day.'},
        {**ml._REAL, 'id': 'S3', 'name': 'Stricter bar: ~3 a week', 'perDay': 0.6, 'minVal': 15,
         'desc': 'Only bars that let through about 0.6 trades a day on average on the 3 months before; at most 2 a day.'},
    ]


def choose_bar(vpart, vl, vs, st):
    """ml_walkforward's choose_bar, with a strict version's own minimum number of trades on the bar months (a bar for ~3 a
    week cannot reach the usual 30 in 3 months)"""
    vb = np.maximum(vl, vs)
    vb = vb[np.isfinite(vb)]
    qs = ml.TOP_QUANTS + [0.98, 0.95] if st.get('perDay') else ml.QUANTS
    cands = sorted({float(q) for q in np.quantile(vb, qs) if q > 0}) if len(vb) else []
    days = max(1, vpart['day'].nunique())
    need = st.get('minVal', 10 * ml.VAL_MONTHS)
    best_thr, best_sum = None, -1e18
    for thr in cands:
        tr = ml.pick_dir(vpart, vl, vs, thr, st)
        if len(tr) < need:
            continue
        if st.get('perDay') and len(tr) / days > st['perDay']:
            continue
        if tr['net'].sum() > best_sum:
            best_thr, best_sum = thr, float(tr['net'].sum())
    return best_thr, best_sum


def configure(shard):
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.SHARD = shard
    ml.SEED_OFF = 0 if shard == 'main' else int(shard.replace('seed', '') or 0)
    ml.STRATEGIES = strategies()
    ml.LOCKED = 'N1055'
    ml.VOL_ORDER = []
    ml.UNTOUCHED = [s['id'] for s in ml.STRATEGIES]
    ml._UNTOUCHED_MODELS.clear()
    ml._LOOKUP.clear()
    ml.choose_bar = choose_bar


def run(d, shard):
    if shard not in SHARDS:
        raise SystemExit(f'unknown shard {shard}')
    configure(shard)
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))
    # what merge needs: every trade and each month's bar (the rest of ml.json stays out: the five draws would be huge)
    keep = {'shard': shard, 'runId': res.get('runId'), 'period': res.get('period'), 'stocks': res.get('stocks'),
            'strategies': [{'id': s['id'], 'name': s['name'], 'desc': s.get('desc'), 'tradeCols': s['tradeCols'], 'trades': s['trades'],
                            'months': [{'month': m['month'], 'thr': m.get('thr'), 'note': m.get('note')} for m in s['months']]} for s in res['strategies']],
            'untouched': [{'id': u['id'], 'thr': u.get('thr'), 'note': u.get('note'), 'trades': u.get('trades') or [],
                           'months': [m['month'] if isinstance(m, dict) else m for m in u.get('months') or []]} for u in res.get('untouched') or []]}
    json.dump(keep, open(os.path.join(d, f'i20i-{shard}.json'), 'w'))
    os.remove(made)


# ---- trades, vetoes, statistics -----------------------------------------------------------------------------------------

def frame(rows):
    """[day, sym, time, side, pred, net, ...] -> DataFrame in time order, with month and ISO week"""
    df = pd.DataFrame([r[:6] for r in rows], columns=['day', 'sym', 'time', 'side', 'pred', 'net'])
    if not len(df):
        return df.assign(month=pd.Series(dtype=object), week=pd.Series(dtype=object))
    df['net'] = df['net'].astype(float)
    df = df.sort_values(['day', 'time']).reset_index(drop=True)
    df['month'] = df['day'].str.slice(0, 7)
    df['week'] = pd.to_datetime(df['day']).dt.strftime('%G-W%V')
    return df


def veto(df, kind):
    """keep only the trades a day-level veto lets through; each day's decision uses only days already closed"""
    if not kind or not len(df):
        return df
    by_day = df.groupby('day', sort=True)['net'].sum()
    allowed = set()
    if kind == 'M4':
        month, mtd = None, 0.0
        for day, r in by_day.items():
            if day[:7] != month:
                month, mtd = day[:7], 0.0
            if mtd > MONTH_STOP:
                allowed.add(day)
                mtd += r
    elif kind == 'W3':
        monday = {day: (pd.Timestamp(day) - pd.Timedelta(days=pd.Timestamp(day).weekday())) for day in by_day.index}
        weeks = {}
        for day, r in by_day.items():
            weeks.setdefault(monday[day], []).append((day, r))
        last_week, last_sum = None, 0.0
        for w in sorted(weeks):
            # sit out only the calendar week right after a week that lost WEEK_STOP or more (a quiet week in between resets it)
            follows = last_week is not None and (w - last_week).days == 7
            took = not (follows and last_sum <= WEEK_STOP)
            if took:
                allowed.update(day for day, _ in weeks[w])
            last_week, last_sum = w, (sum(r for _, r in weeks[w]) if took else 0.0)
    else:
        raise ValueError(kind)
    return df[df['day'].isin(allowed)].reset_index(drop=True)


def stats(net):
    net = np.asarray(net, dtype=float)
    n = len(net)
    if n == 0:
        return {'n': 0, 'netR': 0.0, 't': 0.0, 'sumR': 0.0, 'hit': 0.0}
    sd = float(net.std(ddof=1)) if n > 1 else 0.0
    return {'n': n, 'netR': round(float(net.mean()), 3), 't': round(float(net.mean()) / (sd / math.sqrt(n)), 2) if sd > 0 else 0.0,
            'sumR': round(float(net.sum()), 2), 'hit': round(float((net > 0).mean()), 3)}


def drawdown(net):
    eq = np.concatenate([[0.0], np.cumsum(np.asarray(net, dtype=float))])
    return float((np.maximum.accumulate(eq) - eq).max())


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


def summary(df, months):
    """the numbers a version is judged on, over the given months (every month counts, traded or not)"""
    s = stats(df['net']) if len(df) else stats([])
    dd = drawdown(df['net']) if len(df) else 0.0
    n_months = max(1, len(months))
    by_m = df.groupby('month')['net'].sum().reindex(months, fill_value=0.0) if len(months) else pd.Series(dtype=float)
    s.update({'maxDD': round(dd, 2), 'pain': round(s['sumR'] / dd, 2) if dd > 0 else (round(s['sumR'], 2) if s['sumR'] > 0 else 0.0),
              'rMonth': round(s['sumR'] / n_months, 2), 'worstMonth': round(float(by_m.min()), 2) if len(by_m) else 0.0,
              'monthsGreen': int((by_m > 0).sum()), 'months': int(len(by_m)),
              'perWeek': round(len(df) / (n_months * 4.33), 2), 'maxPerDay': int(df.groupby('day').size().max()) if len(df) else 0})
    return s


def months_of(s, part):
    ms = [m['month'] for m in s['months']]
    if part == 'dev':
        return [m for m in ms if m < EXAM_FROM]
    if part == 'exam':
        return [m for m in ms if EXAM_FROM <= m < SHADOW_FROM]
    if part == 'shadow':
        return [m for m in ms if m >= SHADOW_FROM]
    return ms


# ---- the score check ----------------------------------------------------------------------------------------------------

def score_check(main):
    """Algo Live as now's trades by how far the score cleared that month's bar (score ÷ bar), in fifths cut on the decide
    months; the same cuts applied to the exam and untouched months (never seen when the cuts were made)"""
    s = next(x for x in main['strategies'] if x['id'] == 'N1055')
    thr = {m['month']: m['thr'] for m in s['months']}
    df = frame(s['trades'])
    if not len(df):
        return None
    df['ratio'] = [p / thr[m] if thr.get(m) else np.nan for p, m in zip(df['pred'], df['month'])]
    u = next((x for x in main.get('untouched') or [] if x['id'] == 'N1055'), None)
    ud = frame(u['trades']) if u else frame([])
    if len(ud):
        ud['ratio'] = ud['pred'] / u['thr'] if u.get('thr') else np.nan
    dev = period(df, 'dev').dropna(subset=['ratio'])
    if len(dev) < 50:
        return None
    cuts = [float(x) for x in np.quantile(dev['ratio'], [0.2, 0.4, 0.6, 0.8])]

    def fifth(x):
        return np.searchsorted(cuts, x, side='right')

    unseen = pd.concat([period(df, 'exam'), period(df, 'shadow'), ud], ignore_index=True).dropna(subset=['ratio'])
    rows = []
    for q in range(5):
        a = dev[fifth(dev['ratio'].values) == q]
        b = unseen[fifth(unseen['ratio'].values) == q] if len(unseen) else unseen
        rows.append({'fifth': q + 1, 'from': None if q == 0 else round(cuts[q - 1], 3), 'to': None if q == 4 else round(cuts[q], 3),
                     'dev': stats(a['net']), 'unseen': stats(b['net']) if len(b) else stats([])})
    top, bottom = rows[4]['unseen'], rows[0]['unseen']
    spread = round(top['netR'] - bottom['netR'], 3) if top['n'] and bottom['n'] else None
    steps_up = sum(1 for i in range(4) if rows[i + 1]['unseen']['netR'] >= rows[i]['unseen']['netR'])
    rho = None
    if len(unseen) >= 30:
        r_ = pd.Series(unseen['ratio'].values).rank().corr(pd.Series(unseen['net'].values).rank())
        rho = None if not np.isfinite(r_) else round(float(r_), 3)
    works = spread is not None and spread >= 0.15 and steps_up >= 3 and (rho or 0) > 0
    if spread is None:
        msg = 'Too few unseen trades to say whether a higher score means a better trade.'
    elif works:
        msg = f'A higher score does mean a better trade on months the model never saw: the top fifth made {rr(top["netR"])} a trade, the bottom fifth {rr(bottom["netR"])}. Being pickier has something to work with.'
    else:
        msg = f'A higher score does not reliably mean a better trade on months the model never saw (top fifth {rr(top["netR"])}, bottom fifth {rr(bottom["netR"])} a trade, {steps_up} of 4 steps up). Being pickier mostly removes trades at random.'
    return {'cuts': [round(c, 3) for c in cuts], 'rows': rows, 'spread': spread, 'stepsUp': steps_up, 'rank': rho, 'works': works, 'message': msg,
            'unseenTrades': int(len(unseen))}


def rr(x):
    return f'{x:+.2f}R'


# ---- merge: every version in every draw, the rule -----------------------------------------------------------------------

def merge(d):
    shards = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i20i-(main|seed\d+)\.json$', f)
        if m:
            shards[m.group(1)] = json.load(open(os.path.join(d, f)))
    if 'main' not in shards:
        raise SystemExit('the main draw is missing')
    main = shards['main']

    def version(sh, base, vk):
        s = next((x for x in sh['strategies'] if x['id'] == base), None)
        if s is None:
            return None, None
        return veto(frame(s['trades']), vk), s

    rows = []
    for base in BASES:
        for vk, vname in VETOES.items():
            vid = base + (f'+{vk}' if vk else '')
            df, s = version(main, base, vk)
            if s is None:
                continue
            u = next((x for x in main.get('untouched') or [] if x['id'] == base), None)
            ud = veto(frame(u['trades']), vk) if u else frame([])
            allm = months_of(s, 'all')
            row = {'id': vid, 'base': base, 'veto': vk, 'name': s['name'] + ('' if not vk else f' + {vname}'), 'desc': s.get('desc'),
                   'dev': summary(period(df, 'dev'), months_of(s, 'dev')), 'exam': summary(period(df, 'exam'), months_of(s, 'exam')),
                   'shadow': summary(period(df, 'shadow'), months_of(s, 'shadow')), 'all': summary(df, allm),
                   'untouched': summary(ud, (u or {}).get('months') or (sorted(ud['month'].unique().tolist()) if len(ud) else [])),
                   'standAside': sum(1 for m in s['months'] if m.get('thr') is None or m.get('note')),
                   'byMonth': {k: round(float(v), 2) for k, v in df.groupby('month')['net'].sum().items()} if len(df) else {},
                   'draws': {}}
            for sh_id, sh in shards.items():
                ddf, _ = version(sh, base, vk)
                if ddf is not None:
                    e = period(ddf, 'exam')
                    row['draws'][sh_id] = {'exam': stats(e['net'])['netR'] if len(e) else 0.0, 'examN': int(len(e)),
                                           'dev': stats(period(ddf, 'dev')['net'])['netR'] if len(ddf) else 0.0}
            rows.append(row)
    by = {r['id']: r for r in rows}
    ctrl = by['N1055']
    # the same pain: the risk a trade at which this version's deepest drawdown (all months) equals Algo Live as now's at ₹300
    for r in rows:
        dd, cdd = r['all']['maxDD'], ctrl['all']['maxDD']
        risk = ml.RISK * cdd / dd if dd > 0 else None
        r['money'] = {'perMonth300': round(r['all']['rMonth'] * ml.RISK), 'samePainRisk': round(risk) if risk else None,
                      'samePainPerMonth': round(r['all']['rMonth'] * risk) if risk else None}
    versions = []
    for r in rows:
        if r['id'] == 'N1055':
            continue
        beats = [k for k, v in r['draws'].items() if k in ctrl['draws'] and v['examN'] > 0 and v['exam'] >= ctrl['draws'][k]['exam']]
        checks = [
            {'label': f'decide months: t {RULE["devT"]}+ and {round((RULE["devPain"] - 1) * 100)}% more R per R of deepest drawdown than Algo Live as now',
             'ok': r['dev']['t'] >= RULE['devT'] and r['dev']['pain'] >= RULE['devPain'] * ctrl['dev']['pain']},
            {'label': f'profitable on the exam months ({RULE["minExam"]}+ trades)', 'ok': r['exam']['n'] >= RULE['minExam'] and r['exam']['sumR'] > 0},
            {'label': 'exam R a trade at least Algo Live as now\'s', 'ok': r['exam']['netR'] >= ctrl['exam']['netR']},
            {'label': f'untouched months ({RULE["minUntouched"]}+ trades): R a trade at least Algo Live as now\'s',
             'ok': r['untouched']['n'] >= RULE['minUntouched'] and r['untouched']['netR'] >= ctrl['untouched']['netR']},
            {'label': f'exam R a trade at least Algo Live as now\'s in {RULE["draws"]} of {len(r["draws"])} training draws', 'ok': len(beats) >= RULE['draws']},
            {'label': 'all months: at least Algo Live as now\'s R per R of deepest drawdown', 'ok': r['all']['pain'] >= ctrl['all']['pain']},
        ]
        versions.append({'id': r['id'], 'name': r['name'], 'checks': checks, 'pass': all(c['ok'] for c in checks), 'drawsBeating': len(beats)})
    passed = [v for v in versions if v['pass']]
    best = max(passed, key=lambda v: by[v['id']]['all']['pain']) if passed else None
    score = score_check(main)
    if best:
        b = by[best['id']]
        msg = (f'{best["name"]} beats Algo Live as now: {rr(b["dev"]["netR"])} a trade on the decide months (t {b["dev"]["t"]}) vs {rr(ctrl["dev"]["netR"])}, '
               f'{b["all"]["perWeek"]} trades a week, and at the same deepest drawdown it makes about ₹{b["money"]["samePainPerMonth"]:,} a month '
               f'(risking ₹{b["money"]["samePainRisk"]:,} a trade) vs ₹{ctrl["money"]["perMonth300"]:,} for Algo Live as now at ₹300.')
    else:
        near = max(versions, key=lambda v: sum(c['ok'] for c in v['checks'])) if versions else None
        msg = 'Selectivity does not beat Algo Live as now: keep iteration 10.'
        if near:
            msg += f' Closest: {near["name"]} (failed: {", ".join(c["label"] for c in near["checks"] if not c["ok"])}).'
    out = {'table': rows, 'versions': versions, 'rule': RULE, 'control': 'N1055', 'score': score, 'draws': sorted(shards),
           'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
           'vetoes': {'monthStop': MONTH_STOP, 'weekStop': WEEK_STOP}, 'period': main.get('period'), 'stocks': main.get('stocks')}
    json.dump(out, open(os.path.join(d, 'i20i.json'), 'w'))
    ml.log('score check', score['message'] if score else 'n/a')
    ml.log('verdict', msg)


def swing(d):
    """iteration 19's swing test unchanged, on the corrected daily data, filed as iteration 20"""
    import ml_swing as sw
    sw.ITERATION = ITERATION
    sw.CHANGES = [c for c in sw.CHANGES] + ['Re-run in iteration 20 on corrected daily data: dates fixed (2015–2018 had come back as 2025–2028), stocks no longer dropped when one 4-year piece fails, splits and bonuses evened out.']
    sw.main(d, out='i20s.json')


if __name__ == '__main__':
    if sys.argv[2] == 'merge':
        merge(sys.argv[1])
    elif sys.argv[2] == 'swing':
        swing(sys.argv[1])
    else:
        run(sys.argv[1], sys.argv[2])
