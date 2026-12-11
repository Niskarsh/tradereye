"""
Algo Live's TP2 model (scripts/ml_live_w.py) on a made-up iteration 26 dataset: the intraday trees and the day list's trees
are exported with their parity rows and the rules (2 a day, target 1 usual daily range = 2R, the best 50), and the live
engine's own check (scripts/ml-live-check.ts) agrees with Python on the trees and on every daily fact.
Run: python3 tests/py/test_ml_live_w.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.join(here, '..', '..')
sys.path.insert(0, os.path.join(root, 'scripts'))
sys.path.insert(0, here)
argv, sys.argv = sys.argv, ['x', 'none']
import test_ml_walkforward as base  # noqa: E402,F401
sys.argv = argv
import ml_walkforward as ml  # noqa: E402
import ml_live_w as lw  # noqa: E402
import test_ml_iter24 as t24  # noqa: E402
import test_ml_iter26 as t26  # noqa: E402

if __name__ == '__main__':
    ml.ENSEMBLE = 1
    lw.LIST_TOP = 10  # 30 made-up stocks a day
    lw.STRAT['listTop'] = 10
    with tempfile.TemporaryDirectory() as d:
        t24.world(d, True)
        t26.add_targets(d)
        head = json.load(open(os.path.join(d, 'grid.json')))
        month = head['dates'][-1][:7]
        lw.main(d, month)
        m = json.load(open(os.path.join(d, 'live-model.json')))
        assert m['universe'] == 'w' and m['iteration'] == 26 and m['month'] == month
        assert m['rules']['cap'] == 2 and m['rules']['targetAdr'] == 1.0 and m['rules']['stopAdr'] == 0.5
        assert set(m['caps']) == {'2', '4'} and m['caps']['2']['threshold'] == m['threshold'] and m['caps']['2']['valTrades'] == m['valTrades']
        L = m['list']
        assert L['top'] == 10 and L['features'][0] == 'adrPct' and L['features'][-1] == 'resultsToday' and 'gapU' in L['features']
        assert L['parity']['worst'] < 1e-6 and len(L['parity']['rows']) > 50
        print('bar', m['threshold'], 'stand aside' if m['standAside'] else 'trade', 'val trades', m['valTrades'], 'list trained', L['train'])
        if shutil.which('npx'):
            r = subprocess.run(['npx', '--yes', 'tsx@4', 'scripts/ml-live-check.ts', os.path.join(d, 'live-model.json')], cwd=root, capture_output=True, text=True)
            print(r.stdout[-900:])
            assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-800:]
            assert 'day list facts:' in r.stdout
    print('ok')
