"""
Algo Lab iteration 18, step 2: the entries, one training draw (the walk-forward of scripts/ml_walkforward.py, unchanged).

    python scripts/ml_iter18.py <dir> <narrow | wide> <main | seed2 | ...>     writes <dir>/i18-<band>-<shard>.json

Every entry version is iteration 10's strategy F as Algo Live trades it (short, 09:35-10:55, first 2 a day, stop and target
1/2 the usual daily range, out by 15:15) on Algo Live's realistic fills, with iteration 10's facts and bar recipe, on one price
band's dataset: narrow = ₹250-340 (iteration 10 itself), wide = ₹250-1000 (iteration 12's universe: liquidity and slippage
scaled to the price, morning rows only). In a band the versions share the same models (one process) and differ only in which
moments may be traded:
  A   every stock
  T   the wider-range half: the stock's usual daily range (% of price) at or above the median of every stock at that minute
  N   the narrower-range half: below that median
(the halves are fixed before the run, not tuned)
The dynamic exits are layered on these trades afterwards (scripts/ml_iter18_exits.py). ml_walkforward.py itself is not
changed: the normal Re-run and the monthly Algo Live model run exactly as before.
"""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import ml_walkforward as ml  # noqa: E402

ITERATION = 18
WIDE_RANK = 0.5  # T / N: the stock's usual daily range at or above / below the median of every stock at that minute
BANDS = {'narrow': '₹250–340', 'wide': '₹250–1000'}

DESC = {
    'A': 'F as Algo Live trades it: short only, 09:35-10:55, first 2 a day, stop and target ½ the usual daily range, out by 15:15, on Algo Live\'s realistic fills. Every exit version is judged against these exact trades held to their stop, target or 15:15.',
    'T': 'The same models and bar, trading only stocks whose usual daily range (% of price) is at or above the median of all stocks at that minute.',
    'N': 'The same models and bar, trading only stocks whose usual daily range (% of price) is below the median of all stocks at that minute.',
}

CHANGES = [
    'Built on iteration 10 (not on 17): the entries are F as Algo Live trades it, with its models, facts and bar recipe unchanged, on Algo Live\'s realistic fills. Only the exits change.',
    'Dynamic exits: at the close of every 10-min candle of a trade (counted from its entry, on 1-minute data), a model looks at the trade and may act once: exit at market, move the stop to break-even after costs, or trail the stop above each new 10-min candle\'s high. After acting, the trade runs on its new rules to its stop, target or 15:15.',
    'Volume and price, measured: effort vs result (range vs relative volume), climax bars (a 1-minute volume spike), volume on down vs up minutes since entry, volume drying up, buying vs selling pressure (where each minute closes in its range, by volume), price vs VWAP and its slope, price vs today\'s heaviest-volume price; next to the trade\'s state (how far for / against, time, day\'s high, the Nifty).',
    'Learning from what happened after each exit: every action at every look is scored against holding (R after charges, Algo Live\'s fills), and the exit models are retrained every month on all of F\'s possible trades in the months before (walk-forward), never on the month they act in. The bar for acting is set on the 2 months before, as the entries\' bar is.',
    'Two exit versions, to answer "does volume-price help?": X uses every fact, X0 the same model without the volume-price facts. A random-exit twin acts as often as X, at random looks, and must not do as well.',
    'Two price bands, each with three entry versions: ₹250-340 (iteration 10 itself) and ₹250-1000 (iteration 12\'s universe, F as live, liquidity and slippage scaled to the price); in each, every stock (A), the wider-range half (T) and the narrower-range half (N). Every exit version runs on all six.',
    'Rule fixed before this run: an exit version passes only if, against its own entries held as now, it adds +0.03R a trade or more on the decide months with t 2+ (paired), is profitable on the exam and not worse than holding there, is not worse on the untouched months, beats holding in 4 of the 5 training draws, and beats its random-exit twin by +0.03R. Volume-price earns credit only if X passes and beats X0 by +0.02R a trade.',
]


def strategies(band):
    b = BANDS[band]
    return [
        {**ml._REAL, 'id': 'A', 'name': f'{b} · every stock', 'desc': DESC['A']},
        {**ml._REAL, 'id': 'T', 'name': f'{b} · wider-range half', 'desc': DESC['T'], 'rangeHalf': 1},
        {**ml._REAL, 'id': 'N', 'name': f'{b} · narrower-range half', 'desc': DESC['N'], 'rangeHalf': -1},
    ]


_allowed = ml.allowed


def allowed(part, pl, ps, st):
    """iteration 10's limits, plus (T / N) only stocks whose usual daily range is in the upper / lower half at that minute"""
    pl, ps = _allowed(part, pl, ps, st)
    if st.get('rangeHalf') and len(part):
        rk = part.groupby(['date', 'slot'], sort=False)['adrPct'].rank(pct=True).values
        upper = rk >= WIDE_RANK
        narrow = ~upper if st['rangeHalf'] == 1 else upper | np.isnan(rk)
        pl, ps = pl.copy(), ps.copy()
        pl[narrow] = -np.inf
        ps[narrow] = -np.inf
    return pl, ps


def configure(band, shard):
    if band not in BANDS:
        raise SystemExit(f'unknown band {band}')
    ml.ITERATION = ITERATION
    ml.CHANGES = CHANGES
    ml.SHARD = shard
    ml.SEED_OFF = 0 if shard == 'main' else int(shard.replace('seed', '') or 0)
    ml.STRATEGIES = strategies(band)
    ml.LOCKED = 'A'
    ml.VOL_ORDER = []
    ml.UNTOUCHED = ['A', 'T', 'N']
    ml.allowed = allowed
    ml._UNTOUCHED_MODELS.clear()
    ml._LOOKUP.clear()


def main(d, band, shard):
    configure(band, shard)
    ml.main(d)
    made = os.path.join(d, 'ml.json' if shard == 'main' else f'ml-{shard}.json')
    res = json.load(open(made))
    res['band'] = band
    json.dump(res, open(os.path.join(d, f'i18-{band}-{shard}.json'), 'w'))
    os.remove(made)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else 'main')
