"""
Iteration 26's 15:09 re-check (.github/workflows/algo-lab-26-exit.yml). The backtest's last exit is the 15:14 candle's close;
Dhan squares off at 15:10, so live trades are out by 15:09. This takes the very trades C and TP2 (the 2R target) took in
iteration 26's run, in every draw and in the untouched months, has them ridden again from S3 with both exits
(scripts/ml-iter26-exit.ts) and asks the same question with the 15:09 exit: does TP2 still beat C?

    python scripts/ml_iter26_exit.py <dir> trades   reads <dir>/i26-<draw>.json, writes <dir>/exit-trades.json
    python scripts/ml_iter26_exit.py <dir> merge    reads those and <dir>/exit-nets.json, writes <dir>/i26.json

The same trades are kept (the bar each month is not chosen again): this measures only what the earlier exit costs. The 15:15
ride is redone too and must match what the run traded; the share that matches is reported.
"""
import json
import os
import re
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import ml_iter26 as i26  # noqa: E402
import ml_iter22 as i22  # noqa: E402

IDS = {'C': 'r1', 'TP2': 'r2'}  # version -> its target's columns in exit-nets.json
MATCH = 0.002  # R: the 15:15 ride redone must equal the run's within this


def shards(d):
    got = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i26-(main|seed\d+)\.json$', f)
        if m:
            got[m.group(1)] = json.load(open(os.path.join(d, f)))
    if 'main' not in got:
        raise SystemExit('iteration 26\'s main draw is missing (its run\'s files are kept for 3 days)')
    return got


def trades(d):
    keep = set()
    for sh in shards(d).values():
        for s in sh['strategies'] + (sh.get('untouched') or []):
            if s['id'] in IDS:
                keep.update((t[1], t[0], t[2]) for t in s['trades'])
    out = [{'sym': a, 'day': b, 'time': c} for a, b, c in sorted(keep)]
    json.dump(out, open(os.path.join(d, 'exit-trades.json'), 'w'))
    print(f'{len(out)} trades to ride again')


def merge(d):
    got = shards(d)
    nets = json.load(open(os.path.join(d, 'exit-nets.json')))['nets']
    seen, matched = 0, 0

    def redo(s, col, count=False):
        """the strategy with each trade's result replaced by col (a trade not found is left out)"""
        nonlocal seen, matched
        tr, rk = [], []
        for t, r in zip(s['trades'], s.get('ranks') or [[None, None]] * len(s['trades'])):
            x = nets.get(f'{t[1]}|{t[0]}|{t[2]}')
            v = None if x is None else x.get(col)
            if v is None:
                continue
            if count and col.endswith('1515'):
                seen += 1
                matched += abs(v - float(t[5])) <= MATCH
            tr.append(list(t[:5]) + [v] + list(t[6:]))
            rk.append(r)
        return {**s, 'trades': tr, 'ranks': rk}

    def strat(sh, sid):
        return next((y for y in got[sh]['strategies'] if y['id'] == sid), None)

    def unt(sid):
        return next((x for x in got['main'].get('untouched') or [] if x['id'] == sid), None)

    def dev_rm(s):
        df = i26.frame(s)
        return i22.summary(*i22.part(df, s['months'], 'dev'))['rMonth']

    rows = []
    for exit_ in ('1515', '1509'):
        for sid, pre in IDS.items():
            col = f'{pre}_{exit_}'
            s = redo(strat('main', sid), col, count=True)
            u = unt(sid)
            uu = redo(u, col) if u else None
            draws = {sh: dev_rm(redo(x, col)) for sh in got if (x := strat(sh, sid)) is not None}
            for sh in got:
                if sh != 'main' and (x := strat(sh, sid)) is not None:
                    redo(x, col, count=True)
            rid = sid if exit_ == '1515' else f'{sid}-1509'
            name = f'{sid} ({"1R" if sid == "C" else "2R"} target), last exit {"15:15 (as the run)" if exit_ == "1515" else "15:09"}'
            rows.append(i26.row_of(rid, name, f'iteration 26\'s {sid} trades ridden again from S3, out by {exit_[:2]}:{exit_[2:]}.', i26.frame(s), s['months'],
                                   i26.frame(uu, uu.get('thr')) if uu else None, uu['months'] if uu else [], draws))
    by = {r['id']: r for r in rows}
    ch, beat = i26.checks_of(by['TP2-1509'], by['C-1509'])
    ch = [{**c, 'label': c['label'].replace('C\'s', 'C-1509\'s').replace('than C', 'than C-1509')} for c in ch]
    ok = all(c['ok'] for c in ch)
    share = matched / seen if seen else 0.0
    t, c = by['TP2-1509'], by['C-1509']
    cost = by['TP2']['all']['rMonth'] - t['all']['rMonth']
    if share < 0.95:
        msg = f'Not trusted: the 15:15 ride redone matched the run on only {share:.0%} of trades, so the 15:09 numbers are not comparable.'
        outcome = 'check-failed'
    elif ok:
        msg = (f'TP2 still beats C with the 15:09 exit: {t["dev"]["rMonth"]:+.2f}R a month vs {c["dev"]["rMonth"]:+.2f}R on the decide months, '
               f'{t["all"]["rMonth"]:+.2f}R vs {c["all"]["rMonth"]:+.2f}R overall (about ₹{t["money"]["perMonth"]:,} a month); the earlier exit costs TP2 {cost:.2f}R a month. '
               f'(15:15 ride redone matched the run on {share:.0%} of trades.)')
        outcome = 'better'
    else:
        msg = ('With the 15:09 exit TP2 no longer beats C (failed: ' + ', '.join(x['label'] for x in ch if not x['ok']) +
               f'). (15:15 ride redone matched the run on {share:.0%} of trades.)')
        outcome = 'not-better'
    out = {'table': rows, 'versions': [{'id': 'TP2-1509', 'name': by['TP2-1509']['name'], 'checks': ch, 'pass': ok and share >= 0.95, 'drawsBeating': beat}],
           'verdict': {'pick': 'TP2-1509' if outcome == 'better' else None, 'outcome': outcome, 'message': msg},
           'stages': {'base': 'TP2', 'sizing': 'TP2', 'streak': None}, 'control': 'C-1509', 'draws': sorted(got), 'rule': i26.RULE,
           'check': {'matched': round(share, 4), 'trades': seen},
           'changes': ['15:09 re-check of iteration 26: the very trades C (1R target) and TP2 (2R target) took, in every draw and the untouched months, ridden again from S3 with the last exit at 15:09 (Dhan squares off at 15:10) instead of 15:15.',
                       'Same trades, same bars: only the exit moves. The rule is iteration 26\'s, TP2-1509 against C-1509. The 15:15 rows are the same trades ridden again as the run did (a check that the rebuild matches).'],
           'period': got['main'].get('period'), 'stocks': got['main'].get('stocks'), 'stocksPerDay': got['main'].get('stocksPerDay')}
    json.dump(out, open(os.path.join(d, 'i26.json'), 'w'))
    print(msg)


if __name__ == '__main__':
    {'trades': trades, 'merge': merge}[sys.argv[2]](sys.argv[1])
