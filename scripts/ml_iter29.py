"""
Algo Lab iteration 29: which stock gets a slot. TP2 (W on the day's best 50, 2R target) takes, at each close, the stocks
above the bar in order of their prediction, as many as the day's free slots. When more clear the bar than there are slots,
does the morning list's rank order them better? This keeps everything else (list, models, bars chosen per version on the
months before) and changes only that order, at 2 and at 4 a day:

  P  by prediction, highest first (the control: Algo Live today);
  L  by the morning list's rank, best first (ties by prediction);
  B  a blend: each candidate's place by prediction plus its place by list rank, among that close's candidates (ties by
     prediction).

    python scripts/ml_iter29.py <dir> <main|seed2..5>   writes <dir>/i29-<shard>.json   (one walk-forward draw)
    python scripts/ml_iter29.py <dir> merge             writes <dir>/i29.json           (the rule)

The data is iteration 26's own or the backtest's TP2 dataset (no Dhan). Results in R of the trade's risk.

Rule fixed before the run, L and B each against P at the same cap:
  1. decide months: more R a month, at least +0.05R a trade, t 2.0+;
  2. more R a month in 4 of 5 training draws;
  3. exam months: at least P's R a month;
  4. untouched months (15+ trades): profitable;
  5. deepest drop no more than 1.25x P's.
At each cap, of those that pass, the most R a month wins; if none, P stays.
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

ITERATION = 29
SHARDS = ['main', 'seed2', 'seed3', 'seed4', 'seed5']
CAPS = [2, 4]
ORDERS = {'P': 'prediction', 'L': 'list rank', 'B': 'prediction and list rank'}
RULE = {'minRTrade': 0.05, 't': 2.0, 'draws': 4, 'minUntouched': 15, 'ddX': 1.25}
CHANGES = [
    'Built on TP2 (iteration 26\'s pick, W on the day\'s best 50, 2R target) at 2 and at 4 a day (iteration 28): when more stocks clear the bar at a close than there are free slots, which get them?',
    'P by prediction (the control: Algo Live today), L by the morning list\'s rank, B by a blend of the two places among that close\'s candidates; ties by prediction. Same list, models and data as iteration 28 (no Dhan); each version chooses its own bar on the months before.',
    'Rule fixed before the run, L and B each against P at the same cap: decide months more R a month, +0.05R a trade or more, t 2+; more R a month in 4 of 5 training draws; exam months at least P\'s R a month; untouched months (15+ trades) profitable; deepest drop no more than 1.25× P\'s.',
]


def vid(order, cap):
    return f'{order}{cap}'


def strategies():
    base = {**ml._REAL, 'listTop': i26.LIST_SIZE, 'listCol': 'listRank', 'S': 'nbSx2'}
    return [{**base, 'id': vid(o, c), 'cap': c, 'order': o, 'name': f'{c} a day, by {ORDERS[o]}' + (' (control)' if o == 'P' else ''),
             'desc': f'TP2, first {c} a day; at a close the candidates above the bar are taken in order of {ORDERS[o]}.'} for c in CAPS for o in ORDERS]


_PICK = ml.pick_dir


def pick_dir(part, pl, ps, thr, st):
    """as ml_walkforward.pick_dir (the first close a stock clears the bar, at most `cap` a day, first come first served by
    close), with the order inside a close set by st['order']"""
    if st.get('order', 'P') == 'P':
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
    lr = c[col].fillna(1e9)
    if st['order'] == 'L':
        c['_k'] = lr
    else:  # B: place by prediction + place by list rank among the close's candidates
        g = c.groupby(['day', 'slot'], sort=False)
        c['_k'] = g['pred'].rank(ascending=False, method='first') + lr.groupby([c['day'], c['slot']]).rank(method='first')
    c = c.sort_values(['day', 'slot', '_k', 'pred'], ascending=[True, True, True, False])
    cap = min(st.get('cap') or ml.MAX_PER_DAY, ml.MAX_PER_DAY, ml.MAX_PER_SIDE)
    c = c[c.groupby('day', sort=False).cumcount() < cap]
    c['net'] = np.where(c['side'] == 1, c[st['L']], c[st['S']])
    c['gross'] = np.where(c['side'] == 1, c[st['Lg']], c[st['Sg']])
    c['p1'] = np.where(c['side'] == 1, c[st['L1']], c[st['S1']])
    c['p3'] = np.where(c['side'] == 1, c[st['L3']], c[st['S3']])
    return c[ml.EMPTY]


def configure(shard):
    i26.configure(shard)
    ml.pick_dir = pick_dir
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.MAX_PER_DAY = max(CAPS)
    ml.MAX_PER_SIDE = max(CAPS)
    ml.STRATEGIES = strategies()
    ml.LOCKED = vid('P', CAPS[0])
    ml.UNTOUCHED = [s['id'] for s in ml.STRATEGIES]


def run(d, shard):
    if shard not in SHARDS:
        raise SystemExit(f'unknown shard {shard}')
    configure(shard)
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))
    keep = {'shard': shard, 'runId': res.get('runId'), 'period': res.get('period'), 'stocks': res.get('stocks'),
            'strategies': [{'id': s['id'], 'name': s['name'], 'desc': s.get('desc'), 'trades': s['trades'],
                            'months': [m['month'] for m in s['months']], 'thr': {m['month']: m.get('thr') for m in s['months']}} for s in res['strategies']],
            'untouched': [{'id': u['id'], 'trades': u.get('trades') or [], 'thr': u.get('thr'),
                           'months': [m['month'] if isinstance(m, dict) else m for m in u.get('months') or []]} for u in res.get('untouched') or []]}
    json.dump(keep, open(os.path.join(d, f'i29-{shard}.json'), 'w'))
    os.remove(made)


def merge(d):
    got = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i29-(main|seed\d+)\.json$', f)
        if m:
            got[m.group(1)] = json.load(open(os.path.join(d, f)))
    if 'main' not in got:
        raise SystemExit('the main draw is missing')
    main = got['main']

    def strat(sh, sid):
        return next((y for y in got[sh]['strategies'] if y['id'] == sid), None)

    def unt(sid):
        return next((x for x in main.get('untouched') or [] if x['id'] == sid), None)

    def dev_rm(s):
        return i22.summary(*i22.part(i26.frame(s), s['months'], 'dev'))['rMonth']

    def keys(s):
        return {(t[0], t[1]) for t in s['trades']}

    rows, by = [], {}
    for c in CAPS:
        ctrl_keys = keys(strat('main', vid('P', c)))
        for o in ORDERS:
            sid = vid(o, c)
            s = strat('main', sid)
            u = unt(sid)
            draws = {sh: dev_rm(x) for sh in got if (x := strat(sh, sid)) is not None}
            row = i26.row_of(sid, s['name'], s.get('desc'), i26.frame(s), s['months'], i26.frame(u, u.get('thr')) if u else None, u['months'] if u else [], draws)
            k = keys(s)
            row.update({'cap': c, 'order': o, 'differs': round(len(k - ctrl_keys) / max(1, len(k)), 4)})
            rows.append(row)
            by[sid] = row
    versions, picks = [], {}
    for c in CAPS:
        ctrl = by[vid('P', c)]
        for o in [x for x in ORDERS if x != 'P']:
            r = by[vid(o, c)]
            beat = sum(1 for k, v in r['draws'].items() if k in ctrl['draws'] and v > ctrl['draws'][k])
            checks = [
                {'label': f'decide months: more R a month than by prediction, +{RULE["minRTrade"]}R a trade or more, t {RULE["t"]}+',
                 'ok': r['dev']['rMonth'] > ctrl['dev']['rMonth'] and r['dev']['netR'] >= RULE['minRTrade'] and r['dev']['t'] >= RULE['t']},
                {'label': f'more R a month than by prediction in {RULE["draws"]} of {len(r["draws"])} training draws', 'ok': beat >= RULE['draws']},
                {'label': 'exam months: at least by prediction\'s R a month', 'ok': r['exam']['n'] > 0 and r['exam']['rMonth'] >= ctrl['exam']['rMonth']},
                {'label': f'untouched months ({RULE["minUntouched"]}+ trades): profitable', 'ok': r['untouched']['n'] >= RULE['minUntouched'] and r['untouched']['sumR'] > 0},
                {'label': f'deepest drop no more than {RULE["ddX"]}× by prediction\'s', 'ok': r['all']['maxDD'] <= RULE['ddX'] * ctrl['all']['maxDD']},
            ]
            versions.append({'id': r['id'], 'name': r['name'], 'checks': checks, 'pass': all(x['ok'] for x in checks), 'drawsBeating': beat})
        ok = [v for v in versions if v['pass'] and by[v['id']]['cap'] == c]
        picks[str(c)] = max(ok, key=lambda v: by[v['id']]['all']['rMonth'])['id'] if ok else None
    parts = []
    for c in CAPS:
        p, ctrl = picks[str(c)], by[vid('P', c)]
        if p:
            b = by[p]
            parts.append(f'{c} a day: by {ORDERS[b["order"]]} beats by prediction, {b["dev"]["rMonth"]:+.2f}R a month vs {ctrl["dev"]["rMonth"]:+.2f}R on the decide months ({b["all"]["rMonth"]:+.2f}R vs {ctrl["all"]["rMonth"]:+.2f}R overall); {b["differs"]:.0%} of its trades differ.')
        else:
            near = max([v for v in versions if by[v['id']]['cap'] == c], key=lambda v: (sum(x['ok'] for x in v['checks']), by[v['id']]['dev']['rMonth']))
            parts.append(f'{c} a day: by prediction stays (closest: {near["name"]}, failed: ' + ', '.join(x['label'] for x in near['checks'] if not x['ok']) + ').')
    best = [p for p in picks.values() if p]
    out = {'iteration': ITERATION, 'changes': CHANGES, 'table': rows, 'versions': versions, 'control': vid('P', CAPS[0]), 'controls': [vid('P', c) for c in CAPS],
           'draws': sorted(got), 'rule': RULE, 'picks': picks,
           'verdict': {'pick': best[-1] if best else None, 'outcome': 'better' if best else 'not-better', 'message': ' '.join(parts)},
           'period': main.get('period'), 'stocks': main.get('stocks')}
    json.dump(out, open(os.path.join(d, 'i29.json'), 'w'))
    ml.log('verdict', out['verdict']['message'])


if __name__ == '__main__':
    if sys.argv[2] == 'merge':
        merge(sys.argv[1])
    else:
        run(sys.argv[1], sys.argv[2])
