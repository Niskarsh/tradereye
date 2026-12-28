"""
Algo Lab iteration 31: position size by confidence. Nik's idea (28 Dec 2026): the max risk of a trade stays fixed, and a less
sure trade gets only part of it, because we deal in probabilities, not in knowing. TP2 at 4 a day (what Algo Live trades) is
the control: every trade at full size. The trades are the same in every version; only their size changes, never above 1x.

First the question everything rests on: does a higher score win more on months the model never saw? The control's trades in
fifths by how far the score cleared its bar (cut points from earlier months only), with their average result and win rate.

Then the sizes, each worked out from earlier months' trades only:
  PR  the odds: what trades with such a score made so far, on average (a line through the earlier trades, pulled towards "the
      score says nothing" as far as the evidence is thin), as a share of the best of them: 0.3x to 1x. If the score has shown
      nothing so far, every trade is full size
  T3  by score thirds: top 1x, middle 0.75x, bottom 0.5x
  SK  by score thirds: top and middle 1x, the bottom third skipped
  RK  by the morning list's rank: 1-15 1x, 16-30 0.75x, 31-50 0.5x
  BO  the average of T3 and RK

Smaller sizes always make less in all when the trades make money, so "more R a month" cannot be the test. What sizing must do
is put more on the better trades: more R per R risked, and a smoother ride for the same money. A random twin (the same sizes
dealt to the trades at random, 1000 times) shows how much of any gain is luck.

    python scripts/ml_iter31.py <dir> <main|seed2..5>   writes <dir>/i31-<shard>.json   (one walk-forward draw)
    python scripts/ml_iter31.py <dir> merge             writes <dir>/i31.json           (the sizes and the rule)

The data is iteration 26's own or the backtest's TP2 dataset (no Dhan).

Rule fixed before the run, each version against full size:
  1. decide months: more R per R risked, and above 95% of its random twins;
  2. decide months: at least 1.1x the R per R of deepest drop;
  3. more R per R risked in 4 of 5 training draws;
  4. exam months: at least full size's R per R risked;
  5. untouched months (15+ trades): profitable, at least full size's R per R risked.
Of those that pass, the one making the most at full size's deepest drop wins; if none, every trade stays at full size.
"""
import json
import os
import re
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(__file__))
import ml_walkforward as ml  # noqa: E402
import ml_iter22 as i22  # noqa: E402
import ml_iter26 as i26  # noqa: E402

ITERATION = 31
SHARDS = ['main', 'seed2', 'seed3', 'seed4', 'seed5']
CAP = 4
BASE = 'FULL'
MIN_PRIOR = 60  # earlier trades needed before a version sizes at all (before that: full size)
FLOOR = 0.3  # PR never goes below this: a smaller position is not worth its place
THIRDS = {'T3': (0.5, 0.75, 1.0), 'SK': (0.0, 1.0, 1.0)}  # bottom, middle, top
RANKS = [(15, 1.0), (30, 0.75), (50, 0.5)]
TWINS = 1000
RULE = {'twins': 0.95, 'pain': 1.1, 'draws': 4, 'minUntouched': 15}
VERSIONS = {
    'PR': 'By the odds so far (0.3× to 1×)',
    'T3': 'Score thirds: 1× / 0.75× / 0.5×',
    'SK': 'Score thirds: bottom third skipped',
    'RK': 'Morning rank: 1–15 1×, 16–30 0.75×, 31–50 0.5×',
    'BO': 'Score thirds and rank, averaged',
}
CHANGES = [
    'Nik\'s idea: the max risk of a trade stays fixed and a less sure trade gets only part of it. TP2 at 4 a day, exactly as Algo Live trades it, is the control (every trade at full size); the trades are the same in every version, only their size changes, never above 1×.',
    'First, does a higher score win more on months the model never saw? The control\'s trades in fifths by how far the score cleared its bar, cut points from earlier months only.',
    'Sizes, from earlier months\' trades only: PR by the odds so far (what trades with such a score made on average, pulled towards "the score says nothing" where the evidence is thin; 0.3× to 1×); T3 score thirds 1 / 0.75 / 0.5×; SK the bottom third skipped; RK by the morning rank; BO the average of T3 and RK.',
    'Judged on R per R risked and R per R of deepest drop, because smaller sizes always make less in all. Random twins (the same sizes dealt at random, 1000 times) show what luck alone would do.',
    'Rule fixed before the run, against full size: decide months more R per R risked and above 95% of the random twins; at least 1.1× the R per R of deepest drop; more R per R risked in 4 of 5 training draws; exam months at least full size\'s; untouched months (15+ trades) profitable and at least full size\'s. Of those, the most R a month at full size\'s deepest drop wins; if none, full size stays.',
]


def strategies():
    return [{**ml._REAL, 'listTop': i26.LIST_SIZE, 'listCol': 'listRank', 'S': 'nbSx2', 'id': BASE, 'cap': CAP,
             'name': 'Full size every trade (control)', 'desc': f'TP2, first {CAP} a day, every trade at full size (Algo Live today).'}]


def configure(shard):
    i26.configure(shard)
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.MAX_PER_DAY = CAP
    ml.MAX_PER_SIDE = CAP
    ml.STRATEGIES = strategies()
    ml.LOCKED = BASE
    ml.UNTOUCHED = [BASE]


def run(d, shard):
    if shard not in SHARDS:
        raise SystemExit(f'unknown shard {shard}')
    configure(shard)
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))

    def ranks(trades):
        return [i26._rk(t[0], t[1]) for t in trades]
    keep = {'shard': shard, 'runId': res.get('runId'), 'period': res.get('period'), 'stocks': res.get('stocks'),
            'strategies': [{'id': s['id'], 'name': s['name'], 'desc': s.get('desc'), 'trades': s['trades'], 'ranks': ranks(s['trades']),
                            'months': [m['month'] for m in s['months']], 'thr': {m['month']: m.get('thr') for m in s['months']}} for s in res['strategies']],
            'untouched': [{'id': u['id'], 'trades': u.get('trades') or [], 'ranks': ranks(u.get('trades') or []), 'thr': u.get('thr'),
                           'months': [m['month'] if isinstance(m, dict) else m for m in u.get('months') or []]} for u in res.get('untouched') or []]}
    json.dump(keep, open(os.path.join(d, f'i31-{shard}.json'), 'w'))
    os.remove(made)


# ---- the sizes ------------------------------------------------------------------------------------------------------------

def score_of(df):
    """how far the score cleared that month's bar"""
    return i26._ratio(df)


def odds_size(prior_x, prior_y, x):
    """PR: the expected result at score x from the earlier trades (x, y), as a share of the best of them"""
    ok = np.isfinite(prior_x)
    px, py = prior_x[ok], prior_y[ok]
    if len(px) < MIN_PRIOR or px.std() == 0:
        return np.ones(len(x))
    lo, hi = np.quantile(px, [0.02, 0.98])  # a freak score must not steer the line
    px = np.clip(px, lo, hi)
    mx, my = px.mean(), py.mean()
    sxx = ((px - mx) ** 2).sum()
    b = ((px - mx) * (py - my)).sum() / sxx
    if b <= 0:
        return np.ones(len(x))  # a higher score has not meant a better trade so far: it says nothing
    resid = py - my - b * (px - mx)
    se2 = (resid ** 2).sum() / max(1, len(px) - 2) / sxx
    b *= b * b / (b * b + se2)  # thin evidence: pulled towards nothing
    best = my + b * (np.quantile(px, 0.8) - mx)
    if best <= 0:
        return np.ones(len(x))  # nothing has made money so far: a share of it means nothing
    mu = my + b * (np.clip(np.where(np.isfinite(x), x, mx), lo, hi) - mx)
    return np.clip(np.round(mu / best / 0.05) * 0.05, FLOOR, 1.0)


def thirds_size(prior_x, x, steps):
    px = prior_x[np.isfinite(prior_x)]
    if len(px) < MIN_PRIOR:
        return np.ones(len(x))
    q1, q2 = np.quantile(px, [1 / 3, 2 / 3])
    return np.where(~np.isfinite(x), 1.0, np.where(x < q1, steps[0], np.where(x < q2, steps[1], steps[2])))


def sizes(df, vid, ref=None):
    """each trade's size, month by month from the months before it (ref: for the untouched months, the decide months' trades)"""
    x, y = score_of(df), df['net0'].values.astype(float)
    if vid == 'RK':
        r = df['rank'].values.astype(float)
        return i26.rank_size(np.where(np.isfinite(r), r, i26.LIST_SIZE), RANKS)
    if vid == 'BO':
        return (sizes(df, 'T3', ref) + sizes(df, 'RK', ref)) / 2
    out = np.ones(len(df))
    for m in sorted(df['month'].unique()):
        sel, before = (df['month'] == m).values, (df['month'] < m).values
        px, py = (score_of(ref), ref['net0'].values.astype(float)) if ref is not None else (x[before], y[before])
        out[sel] = odds_size(px, py, x[sel]) if vid == 'PR' else thirds_size(px, x[sel], THIRDS[vid])
    return out


def sized(df, vid, ref=None):
    s = sizes(df, vid, ref) if vid != BASE and len(df) else np.ones(len(df))
    return df.assign(size=s, net=df['net0'].values * s)


def per_risked(df):
    """R made per R put at risk"""
    s = float(df['size'].sum()) if len(df) else 0.0
    return float(df['net'].sum()) / s if s > 0 else 0.0


def twins_beaten(df, seed=31):
    """the share of random deals of the same sizes that this one beats, on R per R risked"""
    s, y = df['size'].values, df['net0'].values
    if not len(df) or s.std() == 0:
        return 0.0
    rng = np.random.default_rng(seed)
    mine = float((s * y).sum())
    return float(np.mean([mine > float((rng.permutation(s) * y).sum()) for _ in range(TWINS)]))


# ---- does the score know? --------------------------------------------------------------------------------------------------

def score_check(df):
    """the control's trades in fifths by score, each trade placed by the cut points of the months before it"""
    x = score_of(df)
    fifth = np.full(len(df), -1)
    for m in sorted(df['month'].unique()):
        px = x[(df['month'] < m).values]
        px = px[np.isfinite(px)]
        if len(px) < MIN_PRIOR:
            continue
        sel = (df['month'] == m).values
        fifth[sel] = np.searchsorted(np.quantile(px, [.2, .4, .6, .8]), x[sel], side='right')
    rows = []
    for q in range(5):
        a = df[(fifth == q)]
        rows.append({'fifth': q + 1, 'n': int(len(a)), 'netR': round(float(a['net0'].mean()), 3) if len(a) else None, 'win': round(float((a['net0'] > 0).mean()), 3) if len(a) else None})
    ok = fifth >= 0
    xs, ys = pd.Series(x[ok]), pd.Series(df['net0'].values[ok])
    corr = float(xs.corr(ys, method='spearman')) if ok.sum() > 10 else 0.0
    corr = corr if np.isfinite(corr) else 0.0
    t = corr * np.sqrt(max(1, ok.sum() - 2) / max(1e-9, 1 - corr * corr))
    top, bottom = rows[4]['netR'] or 0, rows[0]['netR'] or 0
    up = sum(1 for a, b in zip(rows, rows[1:]) if (b['netR'] or 0) > (a['netR'] or 0))
    knows = t >= 2 and top > bottom
    msg = (f'A higher score {"does mean" if knows else "does not reliably mean"} a better trade on months the model never saw: the top fifth made {top:+.2f}R a trade '
           f'({(rows[4]["win"] or 0):.0%} won), the bottom fifth {bottom:+.2f}R ({(rows[0]["win"] or 0):.0%} won), {up} of 4 steps up, t {t:.1f}.')
    return {'rows': rows, 'corr': round(corr, 3), 't': round(float(t), 2), 'knows': bool(knows), 'message': msg}


# ---- the rule ---------------------------------------------------------------------------------------------------------------

def merge(d):
    got = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i31-(main|seed\d+)\.json$', f)
        if m:
            got[m.group(1)] = json.load(open(os.path.join(d, f)))
    if 'main' not in got:
        raise SystemExit('the main draw is missing')
    frames = {sh: i26.frame(g['strategies'][0]) for sh, g in got.items()}
    months = {sh: g['strategies'][0]['months'] for sh, g in got.items()}
    u = next((x for x in got['main'].get('untouched') or [] if x['id'] == BASE), None)
    udf = i26.frame(u, u.get('thr')) if u else None
    base = frames['main']
    ref = base[base['month'] < ml.EXAM_FROM]

    def dev(df, sh):
        return i22.part(df, months[sh], 'dev')[0]

    rows, by = [], {}
    for vid, name in [(BASE, 'Full size every trade (control)'), *VERSIONS.items()]:
        df = sized(base, vid)
        us = sized(udf, vid, ref) if udf is not None else None
        draws = {sh: round(per_risked(dev(sized(f, vid), sh)), 4) for sh, f in frames.items()}
        row = i26.row_of(vid, name, None, df, months['main'], us, u['months'] if u else [], draws)
        parts = {k: i22.part(df, months['main'], k)[0] for k in ('dev', 'exam', 'all')}
        row['perRisked'] = {**{k: round(per_risked(p), 4) for k, p in parts.items()}, 'untouched': round(per_risked(us), 4) if us is not None and len(us) else None}
        row['twins'] = round(twins_beaten(parts['dev']), 3) if vid != BASE else None
        rows.append(row)
        by[vid] = row
    c = by[BASE]
    for r in rows:
        # what it would make a month if the max risk were raised until its deepest drop is the control's
        r['atSameDrop'] = round(r['all']['rMonth'] * c['all']['maxDD'] / r['all']['maxDD'], 2) if r['all']['maxDD'] > 0 else r['all']['rMonth']
    versions = []
    for vid, name in VERSIONS.items():
        r = by[vid]
        beat = sum(1 for k, v in r['draws'].items() if v > c['draws'].get(k, np.inf))
        checks = [
            {'label': f'decide months: more R per R risked than full size, above {RULE["twins"]:.0%} of its random twins', 'ok': r['perRisked']['dev'] > c['perRisked']['dev'] and r['twins'] >= RULE['twins']},
            {'label': f'decide months: at least {RULE["pain"]}× full size\'s R per R of deepest drop', 'ok': r['dev']['sumR'] > 0 and r['dev']['pain'] >= RULE['pain'] * c['dev']['pain']},
            {'label': f'more R per R risked in {RULE["draws"]} of {len(r["draws"])} training draws', 'ok': beat >= RULE['draws']},
            {'label': 'exam months: at least full size\'s R per R risked', 'ok': r['exam']['n'] > 0 and r['perRisked']['exam'] >= c['perRisked']['exam']},
            {'label': f'untouched months ({RULE["minUntouched"]}+ trades): profitable, at least full size\'s R per R risked',
             'ok': r['untouched']['n'] >= RULE['minUntouched'] and r['untouched']['sumR'] > 0 and (r['perRisked']['untouched'] or 0) >= (c['perRisked']['untouched'] or 0)},
        ]
        versions.append({'id': vid, 'name': name, 'checks': [{'label': x['label'], 'ok': bool(x['ok'])} for x in checks], 'pass': all(x['ok'] for x in checks), 'drawsBeating': beat})
    check = score_check(base)
    ok = [v for v in versions if v['pass']]
    best = max(ok, key=lambda v: by[v['id']]['atSameDrop'])['id'] if ok else None
    if best:
        b = by[best]
        msg = (f'Sizing by confidence works: {b["name"]}. {b["perRisked"]["dev"]:+.3f}R per R risked vs {c["perRisked"]["dev"]:+.3f}R on the decide months; {b["all"]["rMonth"]:+.2f}R a month vs {c["all"]["rMonth"]:+.2f}R with '
               f'a deepest drop of {b["all"]["maxDD"]:.1f}R vs {c["all"]["maxDD"]:.1f}R ({b["atSameDrop"]:+.2f}R a month at the same drop).')
    else:
        near = max(versions, key=lambda v: (sum(x['ok'] for x in v['checks']), by[v['id']]['atSameDrop']))
        msg = f'Full size stays: no sizing puts more on the better trades reliably. Closest: {near["name"]} (failed: ' + '; '.join(x['label'] for x in near['checks'] if not x['ok']) + ').'
    out = {'iteration': ITERATION, 'changes': CHANGES, 'table': rows, 'versions': versions, 'control': BASE, 'draws': sorted(got), 'rule': RULE, 'score': check,
           'verdict': {'pick': best, 'outcome': 'better' if best else 'not-better', 'message': f'{msg} {check["message"]}'},
           'period': got['main'].get('period'), 'stocks': got['main'].get('stocks')}
    json.dump(out, open(os.path.join(d, 'i31.json'), 'w'))
    ml.log('verdict', out['verdict']['message'])


if __name__ == '__main__':
    if sys.argv[2] == 'merge':
        merge(sys.argv[1])
    else:
        run(sys.argv[1], sys.argv[2])
