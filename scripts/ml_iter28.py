"""
Algo Lab iteration 28: TP2 with more trades a day. Iteration 26 picked TP2 (W on the day's best 50, 2R target) at 2 a day;
iteration 27 showed it keeps its edge up to ₹10,000 risk and breaks past that, so size alone cannot reach the monthly goal.
More trades a day can: this runs TP2 at 2 (the control), 3 and 4 a day (4 is the most Nik will take), first come first
served, everything else as iteration 26 (the same list, models, bars chosen with each cap).

    python scripts/ml_iter28.py <dir> <main|seed2..5>   writes <dir>/i28-<shard>.json   (one walk-forward draw)
    python scripts/ml_iter28.py <dir> merge             writes <dir>/i28.json           (the rule)

The data is iteration 26's own (its "grid-i26" / "daily-i26" files) or the backtest's TP2 dataset ("grid-tp2" /
"daily-tp2"): nothing is downloaded from Dhan. Results in R of the trade's risk; capital is estimated from iteration 27
(the worst day's position at ₹300 risk was about ₹4,900 a trade).

Rule fixed before the run, each against TP2 at 2 a day on the decide months unless said:
  1. more R a month, at least +0.05R a trade, t 2.0+;
  2. more R a month in 4 of 5 training draws;
  3. exam months: at least the control's R a month;
  4. untouched months (15+ trades): profitable;
  5. deepest drop no more than 1.5x the control's (more trades a day, deeper drops in R).
Of those that pass, the most R a month wins; if none, 2 a day stays.
"""
import json
import os
import re
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import ml_walkforward as ml  # noqa: E402
import ml_iter22 as i22  # noqa: E402
import ml_iter26 as i26  # noqa: E402

ITERATION = 28
SHARDS = ['main', 'seed2', 'seed3', 'seed4', 'seed5']
CAPS = [2, 3, 4]
RULE = {'minRTrade': 0.05, 't': 2.0, 'draws': 4, 'minUntouched': 15, 'ddX': 1.5}
CAP_PER_TRADE_300 = 4_900  # iteration 27: the worst day's capital at ₹300 risk was ₹9,798 for 2 trades
CHANGES = [
    'Built on iteration 26\'s pick TP2 (W on the day\'s best 50, 2R target): iteration 27 showed it keeps its edge up to ₹10,000 risk and breaks past it, so more trades a day, not more size, is the way to more rupees.',
    'TP2 at 2 (control), 3 and 4 trades a day, first come first served; the same list, models and data as iteration 26 (its files or the backtest\'s TP2 dataset: no Dhan); each cap chooses its own bar on the months before.',
    'Rule fixed before the run, each against 2 a day: decide months more R a month with +0.05R a trade or more and t 2+; more R a month in 4 of 5 training draws; exam months at least the control\'s R a month; untouched months (15+ trades) profitable; deepest drop no more than 1.5× the control\'s. Of those, the most R a month wins.',
]


def strategies():
    base = {**ml._REAL, 'listTop': i26.LIST_SIZE, 'listCol': 'listRank', 'S': 'nbSx2'}
    return [{**base, 'id': f'TP2-{c}', 'cap': c, 'name': f'TP2, {c} a day' + (' (control)' if c == 2 else ''),
             'desc': f'TP2 (the day\'s best 50, 2R target), first {c} a day.'} for c in CAPS]


def configure(shard):
    i26.configure(shard)
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.MAX_PER_DAY = max(CAPS)
    ml.MAX_PER_SIDE = max(CAPS)
    ml.STRATEGIES = strategies()
    ml.LOCKED = 'TP2-2'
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
    json.dump(keep, open(os.path.join(d, f'i28-{shard}.json'), 'w'))
    os.remove(made)


def merge(d):
    got = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i28-(main|seed\d+)\.json$', f)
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
        df = i26.frame(s)
        return i22.summary(*i22.part(df, s['months'], 'dev'))['rMonth']

    rows, by = [], {}
    for c in CAPS:
        sid = f'TP2-{c}'
        s = strat('main', sid)
        df = i26.frame(s)
        u = unt(sid)
        draws = {sh: dev_rm(x) for sh in got if (x := strat(sh, sid)) is not None}
        row = i26.row_of(sid, s['name'], s.get('desc'), df, s['months'], i26.frame(u, u.get('thr')) if u else None, u['months'] if u else [], draws)
        per_day = df.groupby('day').size() if len(df) else None
        row.update({'cap': c, 'perDay': {'mean': round(float(per_day.mean()), 2) if per_day is not None else 0, 'max': int(per_day.max()) if per_day is not None else 0},
                    'capitalPer300': CAP_PER_TRADE_300 * c})
        rows.append(row)
        by[sid] = row
    ctrl = by['TP2-2']
    versions = []
    for c in CAPS[1:]:
        r = by[f'TP2-{c}']
        beat = sum(1 for k, v in r['draws'].items() if k in ctrl['draws'] and v > ctrl['draws'][k])
        checks = [
            {'label': f'decide months: more R a month than 2 a day, +{RULE["minRTrade"]}R a trade or more, t {RULE["t"]}+',
             'ok': r['dev']['rMonth'] > ctrl['dev']['rMonth'] and r['dev']['netR'] >= RULE['minRTrade'] and r['dev']['t'] >= RULE['t']},
            {'label': f'more R a month than 2 a day in {RULE["draws"]} of {len(r["draws"])} training draws', 'ok': beat >= RULE['draws']},
            {'label': 'exam months: at least 2 a day\'s R a month', 'ok': r['exam']['n'] > 0 and r['exam']['rMonth'] >= ctrl['exam']['rMonth']},
            {'label': f'untouched months ({RULE["minUntouched"]}+ trades): profitable', 'ok': r['untouched']['n'] >= RULE['minUntouched'] and r['untouched']['sumR'] > 0},
            {'label': f'deepest drop no more than {RULE["ddX"]}× 2 a day\'s', 'ok': r['all']['maxDD'] <= RULE['ddX'] * ctrl['all']['maxDD']},
        ]
        versions.append({'id': r['id'], 'name': r['name'], 'checks': checks, 'pass': all(x['ok'] for x in checks), 'drawsBeating': beat})
    ok = [v for v in versions if v['pass']]
    best = max(ok, key=lambda v: by[v['id']]['all']['rMonth']) if ok else None
    if best:
        b = by[best['id']]
        msg = (f'{b["cap"]} a day beats 2 a day: {b["dev"]["rMonth"]:+.2f}R a month vs {ctrl["dev"]["rMonth"]:+.2f}R on the decide months, {b["all"]["rMonth"]:+.2f}R vs {ctrl["all"]["rMonth"]:+.2f}R overall '
               f'({b["dev"]["netR"]:+.2f}R a trade), deepest drop {b["all"]["maxDD"]:.1f}R vs {ctrl["all"]["maxDD"]:.1f}R. At ₹10,000 risk about ₹{round(b["all"]["rMonth"] * 10_000):,} a month '
               f'(capital about ₹{round(b["capitalPer300"] * 10_000 / 300):,} on the worst day).')
    else:
        near = max(versions, key=lambda v: (sum(x['ok'] for x in v['checks']), by[v['id']]['dev']['rMonth']))
        msg = '2 a day stays: no higher cap passes. Closest: ' + near['name'] + ' (failed: ' + ', '.join(x['label'] for x in near['checks'] if not x['ok']) + ').'
    out = {'iteration': ITERATION, 'changes': CHANGES, 'table': rows, 'versions': versions, 'control': 'TP2-2', 'draws': sorted(got), 'rule': RULE,
           'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
           'period': main.get('period'), 'stocks': main.get('stocks')}
    json.dump(out, open(os.path.join(d, 'i28.json'), 'w'))
    ml.log('verdict', msg)


if __name__ == '__main__':
    if sys.argv[2] == 'merge':
        merge(sys.argv[1])
    else:
        run(sys.argv[1], sys.argv[2])
