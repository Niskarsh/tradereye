"""
Algo Lab iteration 19, intraday part: two entry fixes for Algo Live's strategy, suggested by iterations 12 and 18.

    python scripts/ml_iter19_intraday.py <dir> <narrow | wide> <main | seed2 | ...>   writes <dir>/i19i-<band>-<shard>.json
    python scripts/ml_iter19_intraday.py <dir> merge                                  writes <dir>/i19i.json (the rule)

Versions (F as Algo Live trades it, iteration 10's models, facts and bar recipe, realistic fills, ₹300 risk; nothing else):
  N1055  ₹250-340, entries 09:35-10:55          iteration 10 as it is: the control
  N955   ₹250-340, entries 09:35-09:55          iteration 18: entries from 10:00 lost -0.12R a trade
  W1055  ₹250-1000, entries 09:35-10:55         iteration 12: +0.12R a trade on ₹250-1000
  W955   ₹250-1000, entries 09:35-09:55         both
Both ideas came from looking at the decide months, so the decide months cannot judge them: the rule uses only months these
ideas were not found on (the exam months May-Oct 2026 and the untouched Jan-Sep 2022), plus the 5 training draws.
ml_walkforward.py is not changed.
"""
import json
import os
import re
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import ml_walkforward as ml  # noqa: E402

ITERATION = 19
BANDS = {'narrow': '₹250–340', 'wide': '₹250–1000'}
CODE = {'narrow': 'N', 'wide': 'W'}
LAST_955 = 40  # minutes since 09:15 at the 09:55 close
RULE = {'minExam': 20, 'minUntouched': 20, 'draws': 4}
CHANGES = [
    'Intraday part: Algo Live\'s strategy (iteration 10: F as live, short only, first 2 a day, stop and target ½ the usual daily range, out by 15:15, realistic fills, ₹300 risk) with two entry fixes, each alone and together: entries only until 09:55 (iteration 18: entries from 10:00 lost −0.12R a trade), and the ₹250–1000 band (iteration 12: +0.12R a trade there).',
    'Both ideas were found on the decide months, so those months only show them; the rule judges them on months they were not found on: the exam months (May–Oct 2026), the untouched months (Jan–Sep 2022) and the 5 training draws.',
]


def strategies(band):
    b = BANDS[band]
    c = CODE[band]
    return [
        {**ml._REAL, 'id': f'{c}1055', 'name': f'{b} · entries to 10:55' + (' (Algo Live as now)' if band == 'narrow' else ''),
         'desc': f'F as Algo Live trades it on {b}, entries 09:35-10:55.'},
        {**ml._REAL, 'id': f'{c}955', 'name': f'{b} · entries to 09:55', 'desc': f'F as Algo Live trades it on {b}, entries only 09:35-09:55.', 'lastSlot': LAST_955},
    ]


def configure(band, shard):
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.SHARD = shard
    ml.SEED_OFF = 0 if shard == 'main' else int(shard.replace('seed', '') or 0)
    ml.STRATEGIES = strategies(band)
    ml.LOCKED = ml.STRATEGIES[0]['id']
    ml.VOL_ORDER = []
    ml.UNTOUCHED = [s['id'] for s in ml.STRATEGIES]
    ml._UNTOUCHED_MODELS.clear()
    ml._LOOKUP.clear()


def run(d, band, shard):
    if band not in BANDS:
        raise SystemExit(f'unknown band {band}')
    configure(band, shard)
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))
    res['band'] = band
    json.dump(res, open(os.path.join(d, f'i19i-{band}-{shard}.json'), 'w'))
    os.remove(made)


def pick(s, part):
    x = (s or {}).get(part) or {}
    return {'n': int(x.get('n', 0)), 'netR': float(x.get('netR', 0)), 't': float(x.get('t', 0)), 'sumR': float(x.get('sumR', 0)),
            'monthsGreen': x.get('monthsGreen'), 'monthsTraded': x.get('monthsTraded')}


def merge(d):
    shards = {}
    for f in sorted(os.listdir(d)):
        m = re.match(r'^i19i-(narrow|wide)-(main|seed\d+)\.json$', f)
        if m:
            shards.setdefault(m.group(1), {})[m.group(2)] = json.load(open(os.path.join(d, f)))
    if 'main' not in shards.get('narrow', {}):
        raise SystemExit('the ₹250–340 main draw is missing: no control')
    rows = []
    for band in BANDS:
        if 'main' not in shards.get(band, {}):
            continue
        main = shards[band]['main']
        un = {u['id']: u for u in main.get('untouched') or []}
        for s in main['strategies']:
            draws = {}
            for sh, r in shards[band].items():
                x = next((y for y in r['strategies'] if y['id'] == s['id']), None)
                if x:
                    draws[sh] = {'dev': pick(x, 'dev')['netR'], 'exam': pick(x, 'exam')['netR'], 'examSumR': pick(x, 'exam')['sumR']}
            u = un.get(s['id'])
            rows.append({'id': s['id'], 'band': band, 'bandName': BANDS[band], 'name': s['name'], 'dev': pick(s, 'dev'), 'exam': pick(s, 'exam'),
                         'shadow': pick(s, 'shadow'), 'untouched': pick(u, 'overall') if u else pick(None, 'overall'), 'draws': draws,
                         'months': [{'month': m['month'], 'n': m['n'], 'sumR': m['sumR'], 'exam': m.get('exam'), 'shadow': m.get('shadow')} for m in s.get('months') or []]})
    by = {r['id']: r for r in rows}
    ctrl = by['N1055']
    versions = []
    for r in rows:
        if r['id'] == 'N1055':
            continue
        beats = [sh for sh, v in r['draws'].items() if sh in ctrl['draws'] and v['exam'] > ctrl['draws'][sh]['exam']]
        checks = [
            {'label': f'profitable on the exam months ({RULE["minExam"]}+ trades)', 'ok': r['exam']['n'] >= RULE['minExam'] and r['exam']['sumR'] > 0},
            {'label': 'more R on the exam months than Algo Live as now', 'ok': r['exam']['sumR'] > ctrl['exam']['sumR']},
            {'label': f'profitable on the untouched months ({RULE["minUntouched"]}+ trades)', 'ok': r['untouched']['n'] >= RULE['minUntouched'] and r['untouched']['netR'] > 0},
            {'label': 'R a trade on the untouched months at least Algo Live\'s as now', 'ok': r['untouched']['netR'] >= ctrl['untouched']['netR']},
            {'label': f'beats Algo Live as now on the exam months in {RULE["draws"]} of {len(r["draws"])} training draws', 'ok': len(beats) >= RULE['draws']},
        ]
        versions.append({'id': r['id'], 'name': r['name'], 'checks': checks, 'pass': all(c['ok'] for c in checks), 'drawsBeating': len(beats)})
    passed = [v for v in versions if v['pass']]
    best = max(passed, key=lambda v: by[v['id']]['exam']['sumR']) if passed else None
    if best:
        msg = f'{best["name"]} beats Algo Live as now on months the idea was not found on: exam {by[best["id"]]["exam"]["sumR"]:+.1f}R vs {ctrl["exam"]["sumR"]:+.1f}R, untouched {by[best["id"]]["untouched"]["netR"]:+.2f}R vs {ctrl["untouched"]["netR"]:+.2f}R a trade.'
    else:
        near = max(versions, key=lambda v: sum(c['ok'] for c in v['checks'])) if versions else None
        msg = 'Neither entry fix beats Algo Live as now on the months it was not found on: keep iteration 10.'
        if near:
            msg += f' Closest: {near["name"]} (failed: {", ".join(c["label"] for c in near["checks"] if not c["ok"])}).'
    out = {'table': rows, 'versions': versions, 'rule': RULE, 'control': 'N1055', 'changes': CHANGES,
           'verdict': {'pick': best['id'] if best else None, 'outcome': 'better' if best else 'not-better', 'message': msg},
           'missingBands': [BANDS[b] for b in BANDS if 'main' not in shards.get(b, {})]}
    json.dump(out, open(os.path.join(d, 'i19i.json'), 'w'))
    ml.log('intraday verdict', msg)


if __name__ == '__main__':
    if sys.argv[2] == 'merge':
        merge(sys.argv[1])
    else:
        run(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else 'main')
