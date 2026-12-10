"""
Algo Lab iteration 19: a second engine, multi-day swing longs (cash delivery), on daily candles.

    python scripts/ml_swing.py <dir>      reads <dir>/daily.bin + daily.json (scripts/ml-swing-data.ts), writes <dir>/i19.json

Why: iteration 10's intraday shorts make about +0.09R a trade before costs and nothing after, because a ~2.4% stop makes a
fixed round trip a big share of 1R. A swing stop is ~3x wider, so the same charges are a much smaller share of R, the trades
can absorb far more money, and longs held overnight should not move with intraday reversal shorts.

The experiment (fixed before the run, see CHANGES):
  setups   PB pullback in an uptrend · B20 / B55 breakout on volume · RS relative strength (weekly) · RES results-day gap
           on volume · ML a walk-forward model choosing among all of them
  exits    fixed (stop 2x usual daily range below entry, target 2R, out after 20 days) · trail (same stop, trailing under
           the 10-day low, out after 40 days) · time5 / time10 (same stop, out at the close of day 5 / 10)
  filter   always on, or only when the Nifty 500 closes above its 50-day average
Every trade: signal at a day's close, bought at the next open (+0.1% slippage), stops fill at the stop (at the open when
price gaps through it), Dhan's delivery charges (STT both sides, stamp, DP per sell). Judged at Nik's real size: ₹20,000
cash, at most 3 positions; also shown with MTF (4x, Dhan's daily interest) and at ₹25 lakh (liquidity check).
"""
import json
import os
import sys
import time

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

ITERATION = 19
UNTOUCHED_TO = '2017-12'   # signals up to here: never used for any choice, shown last
DECIDE_FROM = '2018-01'
EXAM_FROM = '2026-05'
SHADOW_FROM = '2026-11'

SLIP = 0.001               # 0.1% worse than the open / the stop / the close, each side
STOP_ADR = 2.0             # stop: 2x the usual daily range (20-day average high-low) below the entry: ~6-8% on a typical stock,
                           # wide enough that delivery costs stay a small share of 1R
LIQ_TURNOVER = 5e7         # universe: 20-day average turnover ₹5 crore+
MIN_PRICE = 100
LIQ_SHARE = 0.01           # a position is at most 1% of the stock's 20-day average daily turnover
EXITS = ['fixed', 'trail', 'time5', 'time10']
EXIT_NAMES = {'fixed': 'stop 2× daily range, target 2R, max 20 days', 'trail': 'stop 2× daily range, trailing under the 10-day low, max 40 days',
              'time5': 'stop 2× daily range, out after 5 days', 'time10': 'stop 2× daily range, out after 10 days'}
MAX_HOLD = {'fixed': 20, 'trail': 40, 'time5': 5, 'time10': 10}
SETUPS = ['PB', 'B20', 'B55', 'RS', 'RES', 'ML']
SETUP_NAMES = {'PB': 'Pullback in an uptrend', 'B20': 'Breakout: 20-day high on 1.5× volume', 'B55': 'Breakout: 55-day high on 1.5× volume',
               'RS': 'Relative strength: top 10% over 6 months (weekly)', 'RES': 'Results day: gap up on 2× volume', 'ML': 'ML: walk-forward pick among all setups'}
MODES = {
    'cash': {'name': '₹20,000 cash, 3 positions', 'capital': 20_000, 'lev': 1, 'maxPos': 3},
    'mtf': {'name': '₹20,000 with MTF (4×), 4 positions', 'capital': 20_000, 'lev': 4, 'maxPos': 4},
    'scale': {'name': '₹25 lakh cash, 10 positions (liquidity check)', 'capital': 2_500_000, 'lev': 1, 'maxPos': 10},
}
MTF_DAY = 0.000342         # Dhan MTF interest a calendar day on the funded part (12.49% a year, up to ₹5 lakh funded)
MTF_ORDER = 20.0           # assumed per-order cost of an MTF trade (brokerage / pledge), both orders: a cautious guess
RULE = {'netR': 0.10, 't': 2.5, 'random': 0.10, 'dd': 0.15, 'corr': 0.30, 'blocks': 4, 'draws': 4}
ML_TRAIN_MONTHS = 36
ML_MIN_MONTHS = 12
ML_BAR_MONTHS = 6
ML_REFIT_MONTHS = 3
ML_BARS = [0.0, 0.05, 0.1, 0.2, 0.3]
ML_DRAWS = 5
SEED = 1900

CHANGES = [
    'A new engine next to Algo Live: swing longs held for days in cash delivery, on daily candles of every liquid NSE stock (20-day average turnover ₹5 crore+, price ₹100+). Algo Live is not touched.',
    'Setups: pullback in an uptrend (above the 50- and 200-day averages, 5 days down, touching the 20-day average) · breakout to a 20- or 55-day high on 1.5× volume · relative strength (top 10% vs the Nifty 500 over 6 months, re-checked weekly) · results day gap up on 2× volume · an ML model, trained month by month on the past only, choosing among all of them.',
    'Exits: stop 2× the usual daily range below the entry (about 6-8% on a typical stock), and either a 2R target (out after 20 days), a stop trailing under the 10-day low (out after 40 days), or out after 5 / 10 days. Gaps through the stop fill at the open.',
    'Each with and without a market filter (Nifty 500 above its 50-day average). 48 versions.',
    'Real costs: bought at the next open +0.1%, Dhan delivery charges (STT 0.1% both sides, stamp 0.015%, ₹12.50 + GST DP charge per sell). Judged at ₹20,000 cash with at most 3 positions; shown with MTF (4×, 0.0342% a day interest, ₹20 per order assumed) and at ₹25 lakh (positions capped at 1% of daily turnover).',
    'Controls: each version against random entries in the same stocks on the same days with the same exits and sizing, and against just holding the Nifty 500. Survivorship: Dhan lists only stocks alive today, which flatters longs, so the bar is higher.',
    'Rule fixed before the run: +0.10R a trade after costs with t 2.5+ on the decide months (2018 to Apr 2026), beats random entries by +0.10R, profitable on the exam months (May-Oct 2026) and the untouched years (before 2018), 4 of 5 time blocks (ML: 4 of 5 training draws) positive, realised drawdown under 15% of the capital, a better Sharpe than holding the Nifty 500, and monthly results correlated under 0.3 with Algo Live\'s.',
]


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def delivery_charges(qty, buy_px, sell_px):
    """lib/setups/costs.ts deliveryCharges (Dhan, NSE delivery round trip, ₹)"""
    buy, sell = qty * buy_px, qty * sell_px
    stt = (buy + sell) * 0.001
    txn = (buy + sell) * 0.0000297
    sebi = (buy + sell) * 0.000001
    stamp = buy * 0.00015
    dp = 12.5
    return stt + txn + sebi + stamp + dp + 0.18 * (txn + sebi + dp)


# ---- data ---------------------------------------------------------------------------------------------------------------

class Data:
    def __init__(self, d):
        head = json.load(open(os.path.join(d, 'daily.json')))
        a = np.fromfile(os.path.join(d, 'daily.bin'), dtype=np.float32).reshape(-1, len(head['cols']))
        self.symbols = head['symbols']
        self.dates = np.array(head['dates'])
        self.months = np.array([x[:7] for x in self.dates])
        D, S = len(self.dates), len(self.symbols)
        ci = {c: i for i, c in enumerate(head['cols'])}
        si, di = a[:, ci['sym']].astype(int), a[:, ci['day']].astype(int)
        self.f = {}
        for k in ('o', 'h', 'l', 'c', 'v'):
            x = np.full((D, S), np.nan, dtype=np.float64)
            x[di, si] = a[:, ci[k]]
            self.f[k] = x
        self.adjusted = adjust_actions(self.f)
        nc = np.array([np.nan if v is None else v for v in head['nifty']], dtype=float)
        self.nifty = pd.Series(nc).ffill().values
        self.results = head.get('results') or {}
        self.live_months = {m['month']: m['sumR'] for m in head.get('liveMonths') or []}
        self.notes = head.get('notes') or {}
        self.D, self.S = D, S
        log('days', D, 'stocks', S, 'from', self.dates[0], 'to', self.dates[-1], 'splits / bonuses evened out', self.adjusted)


ACTION_GAP = (0.6, 1.6)  # an overnight jump beyond this (open vs the last close) is a split / bonus / data break, not trading


def adjust_actions(f):
    """Dhan's daily candles are not adjusted for splits and bonuses: a 1:2 split looks like a 50% overnight crash and puts
    a swing long far through its stop. NSE's price bands never allow a real 40% / 60% overnight move, so every jump beyond
    ACTION_GAP is treated as a corporate action: all earlier prices are scaled by it (volumes the other way), as an adjusted
    chart would show them. Returns how many were evened out."""
    o, h, l, c, v = f['o'], f['h'], f['l'], f['c'], f['v']
    n = 0
    for s in range(c.shape[1]):
        idx = np.flatnonzero(np.isfinite(c[:, s]) & np.isfinite(o[:, s]))
        if len(idx) < 2:
            continue
        r = o[idx[1:], s] / c[idx[:-1], s]
        for k in np.flatnonzero((r < ACTION_GAP[0]) | (r > ACTION_GAP[1])):
            t, ratio = idx[k + 1], float(r[k])
            if not np.isfinite(ratio) or ratio <= 0:
                continue
            for x in (o, h, l, c):
                x[:t, s] *= ratio
            v[:t, s] /= ratio
            n += 1
    return n


def indicators(dt):
    o, h, l, c, v = (pd.DataFrame(dt.f[k]) for k in ('o', 'h', 'l', 'c', 'v'))
    ind = {}
    ind['sma20'] = c.rolling(20, min_periods=20).mean()
    ind['sma50'] = c.rolling(50, min_periods=50).mean()
    ind['sma200'] = c.rolling(200, min_periods=200).mean()
    ind['adr'] = (h - l).rolling(20, min_periods=20).mean()
    ind['vol50'] = v.rolling(50, min_periods=50).mean().shift(1)      # the 50 days before today
    ind['turn20'] = (c * v).rolling(20, min_periods=20).mean()
    ind['hh20'] = h.rolling(20, min_periods=20).max().shift(1)       # the high of the 20 days before today
    ind['hh55'] = h.rolling(55, min_periods=55).max().shift(1)
    ind['hh250'] = h.rolling(250, min_periods=120).max()
    ind['ll10'] = l.rolling(10, min_periods=1).min()                 # the trailing stop's level, including today
    for n in (5, 20, 60, 126):
        ind[f'ret{n}'] = c / c.shift(n) - 1
    nif = pd.Series(dt.nifty)
    ind['nifAbove50'] = (nif > nif.rolling(50, min_periods=50).mean()).values
    ind['nifRet20'] = (nif / nif.shift(20) - 1).values
    ind['nifRet126'] = (nif / nif.shift(126) - 1).values
    ind['liquid'] = (ind['turn20'] >= LIQ_TURNOVER) & (c >= MIN_PRICE) & ind['sma200'].notna() & c.notna()
    return {k: (x.values if isinstance(x, pd.DataFrame) else x) for k, x in ind.items()}


def results_flags(dt):
    """1 on the session a results meeting was reacted to: a meeting from the previous session up to this one"""
    out = np.zeros((dt.D, dt.S), dtype=bool)
    sym_ix = {s: i for i, s in enumerate(dt.symbols)}
    for sym, days in dt.results.items():
        s = sym_ix.get(sym)
        if s is None:
            continue
        for d in days:
            t = int(np.searchsorted(dt.dates, d))  # first session on / after the meeting
            for tt in (t, t + 1):  # a meeting on a session day also counts for the next (results after the close)
                if 0 < tt < dt.D and dt.dates[tt - 1] <= d <= dt.dates[tt]:
                    out[tt, s] = True
    return out


def signals(dt, ind, res):
    """every setup's signals: (t, s, score) at a day's close; bought at the next open"""
    c, h, l, o, v = dt.f['c'], dt.f['h'], dt.f['l'], dt.f['o'], dt.f['v']
    liq = ind['liquid']
    adrp = ind['adr'] / c
    with np.errstate(invalid='ignore', divide='ignore'):
        sig = {}
        up = (c > ind['sma200']) & (ind['sma50'] > ind['sma200']) & (c > ind['sma50'])
        pb = liq & up & (ind['ret5'] < 0) & (l <= ind['sma20'] + 0.25 * ind['adr'])
        sig['PB'] = (pb, -ind['ret5'] / adrp)
        vr = v / ind['vol50']
        sig['B20'] = (liq & (c >= ind['hh20']) & (vr >= 1.5), vr)
        sig['B55'] = (liq & (c >= ind['hh55']) & (vr >= 1.5), vr)
        week = pd.to_datetime(pd.Series(dt.dates)).dt.isocalendar()
        wk = (week['year'] * 100 + week['week']).values
        first = np.r_[True, wk[1:] != wk[:-1]]
        rel = ind['ret126'] - ind['nifRet126'][:, None]
        rel = np.where(liq, rel, np.nan)
        rk = pd.DataFrame(rel).rank(axis=1, pct=True).values
        sig['RS'] = (liq & first[:, None] & (rk >= 0.9) & (c > ind['sma50']), rk)
        prevc = np.vstack([np.full((1, dt.S), np.nan), c[:-1]])
        gap = o / prevc - 1
        rs_ok = liq & res & (gap >= np.maximum(0.02, 0.5 * adrp)) & (vr >= 2) & (c > prevc)
        sig['RES'] = (rs_ok, vr)
    out = {}
    for k, (m, score) in sig.items():
        m = np.asarray(m, dtype=bool)
        m[-1, :] = False  # no next open to buy at
        t, s = np.nonzero(m)
        out[k] = pd.DataFrame({'t': t, 's': s, 'score': np.nan_to_num(np.asarray(score)[t, s], nan=0.0)})
        log('signals', k, len(t))
    return out


# ---- one trade, many at once --------------------------------------------------------------------------------------------

def simulate(dt, ind, t, s, recipe):
    """bought at the open after signal day t; returns entry, stop0, exit price, exit day, kind (-1 stop, 1 target, 0 time /
    end, 2 still open at the data's end) for every signal (vectorised)"""
    t, s = np.asarray(t, int), np.asarray(s, int)
    n = len(t)
    D = dt.D
    o, h, l, c = dt.f['o'], dt.f['h'], dt.f['l'], dt.f['c']
    e = t + 1
    ok = e < D
    e = np.minimum(e, D - 1)
    entry = o[e, s] * (1 + SLIP)
    adr = ind['adr'][t, s]
    stop = entry - STOP_ADR * adr
    ok &= np.isfinite(entry) & np.isfinite(adr) & (stop > 0) & (adr > 0)
    dist = entry - stop
    tgt = entry + 2 * dist if recipe == 'fixed' else np.full(n, np.inf)
    exit_px = np.full(n, np.nan)
    exit_t = np.full(n, -1)
    kind = np.zeros(n, int)
    alive = ok.copy()
    last_c = np.where(ok, entry, np.nan)
    last_t = e.copy()
    hold = MAX_HOLD[recipe]
    for k in range(hold):
        d = e + k
        inside = alive & (d < D)
        ended = alive & (d >= D)  # the data ends with the trade open
        if ended.any():
            exit_px[ended], exit_t[ended], kind[ended] = last_c[ended], last_t[ended], 2
            alive &= ~ended
        if not inside.any():
            break
        dd = np.minimum(d, D - 1)
        O, H, L, C = o[dd, s], h[dd, s], l[dd, s], c[dd, s]
        trade = inside & np.isfinite(C)  # a day the stock did not trade: nothing happens
        gap_stop = trade & (k > 0) & (O <= stop)
        hit_stop = trade & ~gap_stop & (L <= stop)
        for m_, px in ((gap_stop, O * (1 - SLIP)), (hit_stop, stop * (1 - SLIP))):
            exit_px[m_], exit_t[m_], kind[m_] = px[m_], dd[m_], -1
        alive &= ~(gap_stop | hit_stop)
        live = trade & alive
        gap_tgt = live & (k > 0) & (O >= tgt)
        hit_tgt = live & ~gap_tgt & (H >= tgt)
        exit_px[gap_tgt], exit_t[gap_tgt], kind[gap_tgt] = O[gap_tgt], dd[gap_tgt], 1
        exit_px[hit_tgt], exit_t[hit_tgt], kind[hit_tgt] = tgt[hit_tgt], dd[hit_tgt], 1
        alive &= ~(gap_tgt | hit_tgt)
        live = trade & alive
        last_c[live], last_t[live] = C[live], dd[live]
        if k == hold - 1:
            exit_px[live], exit_t[live], kind[live] = C[live] * (1 - SLIP), dd[live], 0
            alive &= ~live
        elif recipe == 'trail':
            stop = np.where(live, np.maximum(stop, ind['ll10'][dd, s]), stop)
    left = alive  # held the whole time without a trading day at the end
    exit_px[left], exit_t[left], kind[left] = last_c[left], last_t[left], 2
    return pd.DataFrame({'t': t, 's': s, 'ok': ok, 'e': e, 'entry': entry, 'dist': dist, 'exit': exit_px, 'x': exit_t, 'kind': kind})


def nominal_r(sim, mode='cash'):
    """R after costs at the mode's position size (for the ML labels)"""
    m = MODES[mode]
    slot = m['capital'] * m['lev'] / m['maxPos']
    qty = np.floor(slot / sim['entry'].values)
    qty = np.maximum(qty, 1)
    cost = delivery_charges(qty, sim['entry'].values, sim['exit'].values)
    pnl = qty * (sim['exit'].values - sim['entry'].values) - cost
    return pnl / (qty * sim['dist'].values)


# ---- a portfolio of positions -------------------------------------------------------------------------------------------

def portfolio(dt, ind, cand, sim, mode, rng):
    """takes candidates day by day (best score first) while there is a free slot; one position per stock; returns the taken
    trades with quantity, ₹ result and R"""
    m = MODES[mode]
    slot = m['capital'] * m['lev'] / m['maxPos']
    df = cand.reset_index(drop=True).copy()
    df = df.join(sim[['ok', 'e', 'entry', 'dist', 'exit', 'x', 'kind']].reset_index(drop=True))
    df = df[df['ok'] & (df['kind'] != 2)]
    if not len(df):
        return df.assign(qty=np.zeros(0), pnl=np.zeros(0), R=np.zeros(0), month=np.zeros(0, dtype=object), xmonth=np.zeros(0, dtype=object))
    df['tie'] = rng.random(len(df))
    df = df.sort_values(['t', 'score', 'tie'], ascending=[True, False, True])
    open_pos = []  # (exit day, symbol)
    keep, qtys = [], []
    turn = ind['turn20']
    for t, grp in df.groupby('t', sort=True):
        open_pos = [p for p in open_pos if p[0] > t]  # a position that left on day x frees its slot for signals on day x
        held = {p[1] for p in open_pos}
        for i, r in zip(grp.index, grp.itertuples(index=False)):
            if len(open_pos) >= m['maxPos']:
                break
            if r.s in held:
                continue
            cap = min(slot, LIQ_SHARE * turn[r.t, r.s])
            q = np.floor(cap / r.entry)
            if m.get('riskPct'):  # risk-sized (iteration 22): the stop loses at most this share of the capital, within the slot
                q = min(q, np.floor(m['riskPct'] * m['capital'] / r.dist))
            if q < 1:
                continue
            keep.append(i)
            qtys.append(q)
            open_pos.append((r.x, r.s))
            held.add(r.s)
    out = df.loc[keep].copy()
    if not len(out):
        return df.iloc[:0].assign(qty=np.zeros(0), pnl=np.zeros(0), R=np.zeros(0), month=np.zeros(0, dtype=object), xmonth=np.zeros(0, dtype=object))
    out['qty'] = qtys
    cost = delivery_charges(out['qty'].values, out['entry'].values, out['exit'].values)
    if m['lev'] > 1:
        days = (pd.to_datetime(dt.dates[out['x'].values]) - pd.to_datetime(dt.dates[out['e'].values])).days.values + 1
        funded = out['qty'].values * out['entry'].values * (1 - 1 / m['lev'])
        cost = cost + funded * MTF_DAY * days + 2 * MTF_ORDER
    out['pnl'] = out['qty'] * (out['exit'] - out['entry']) - cost
    out['R'] = out['pnl'] / (out['qty'] * out['dist'])
    out['month'] = dt.months[out['t'].values]
    out['xmonth'] = dt.months[out['x'].values]
    return out


# ---- statistics ---------------------------------------------------------------------------------------------------------

def stats(r):
    r = np.asarray(r, float)
    n = len(r)
    if n == 0:
        return {'n': 0, 'netR': 0.0, 't': 0.0, 'hit': 0.0, 'sumR': 0.0}
    sd = r.std(ddof=1) if n > 1 else 0
    return {'n': n, 'netR': round(float(r.mean()), 3), 't': round(float(r.mean() / (sd / np.sqrt(n))), 2) if sd > 0 else 0.0,
            'hit': round(float((r > 0).mean()), 3), 'sumR': round(float(r.sum()), 2)}


def period_mask(months, part):
    if part == 'untouched':
        return months <= UNTOUCHED_TO
    if part == 'dev':
        return (months >= DECIDE_FROM) & (months < EXAM_FROM)
    if part == 'exam':
        return (months >= EXAM_FROM) & (months < SHADOW_FROM)
    return months >= SHADOW_FROM


def money(dt, tr, mode, part):
    """₹ by month (realised, by exit month), Sharpe, worst realised drawdown, ₹ a month"""
    m = MODES[mode]
    pm = period_mask(tr['month'].values, part) if len(tr) else np.zeros(0, bool)
    t = tr[pm]
    all_months = [x for x in sorted(set(dt.months)) if period_mask(np.array([x]), part)[0]]
    by = t.groupby('xmonth')['pnl'].sum().reindex(all_months, fill_value=0.0) if len(all_months) else pd.Series(dtype=float)
    ret = by / m['capital']
    sharpe = float(ret.mean() / ret.std() * np.sqrt(12)) if len(ret) > 2 and ret.std() > 0 else 0.0
    eq = t.sort_values('x')['pnl'].cumsum().values
    dd = float(np.max(np.maximum.accumulate(np.r_[0, eq]) - np.r_[0, eq])) if len(eq) else 0.0
    months_n = max(1, len(all_months))
    per_month = float(t['pnl'].sum()) / months_n
    return {'inrMonth': round(per_month), 'retMonth': round(per_month / m['capital'], 4), 'sharpe': round(sharpe, 2),
            'maxDD': round(dd), 'maxDDPct': round(dd / m['capital'], 3), 'monthsGreen': int((by > 0).sum()), 'months': int(len(by)),
            'capitalFor1L': round(100000 / (per_month / m['capital'])) if per_month > 0 else None,
            'byMonth': {k: round(float(x)) for k, x in by.items()}}


def index_sharpe(dt, part):
    s = pd.Series(dt.nifty, index=dt.months).groupby(level=0).last()
    r = s.pct_change()
    keep = [m for m in r.index if period_mask(np.array([m]), part)[0]]
    r = r.loc[keep].dropna()
    return round(float(r.mean() / r.std() * np.sqrt(12)), 2) if len(r) > 2 and r.std() > 0 else 0.0


def correlation(by_month, live):
    common = [m for m in by_month if m in live]
    if len(common) < 12:
        return None, len(common)
    a = np.array([by_month[m] for m in common], float)
    b = np.array([live[m] for m in common], float)
    if a.std() == 0 or b.std() == 0:
        return 0.0, len(common)
    return round(float(np.corrcoef(a, b)[0, 1]), 2), len(common)


def blocks_positive(tr):
    d = tr[period_mask(tr['month'].values, 'dev')].sort_values('t')
    if len(d) < 10:
        return 0
    return int(sum(1 for b in np.array_split(d['R'].values, 5) if b.sum() > 0))


# ---- ML: a walk-forward choice among the setups ------------------------------------------------------------------------

def features(dt, ind, t, s):
    c = dt.f['c']
    with np.errstate(invalid='ignore', divide='ignore'):
        adr = ind['adr'][t, s]
        px = c[t, s]
        f = {
            'adrPct': adr / px,
            'ret5': ind['ret5'][t, s], 'ret20': ind['ret20'][t, s], 'ret60': ind['ret60'][t, s], 'ret126': ind['ret126'][t, s],
            'relNifty126': ind['ret126'][t, s] - ind['nifRet126'][t],
            'vsSma20': (px - ind['sma20'][t, s]) / adr, 'vsSma50': (px - ind['sma50'][t, s]) / adr, 'vsSma200': (px - ind['sma200'][t, s]) / adr,
            'volRatio': dt.f['v'][t, s] / ind['vol50'][t, s], 'off52wHigh': (ind['hh250'][t, s] - px) / adr,
            'nifAbove50': ind['nifAbove50'][t].astype(float), 'nifRet20': ind['nifRet20'][t],
            'logTurnover': np.log10(ind['turn20'][t, s]), 'logPrice': np.log10(px),
            'dayRange': (dt.f['h'][t, s] - dt.f['l'][t, s]) / adr, 'closeInRange': (px - dt.f['l'][t, s]) / np.maximum(dt.f['h'][t, s] - dt.f['l'][t, s], 1e-9),
        }
    return pd.DataFrame(f)


def ml_candidates(sigs, dt, ind):
    """every rule setup's signal, once per stock-day, with which setups fired"""
    parts = [g.assign(setup=k) for k, g in sigs.items() if k != 'ML']
    allc = pd.concat(parts, ignore_index=True)
    flags = pd.crosstab([allc['t'], allc['s']], allc['setup']).reindex(columns=[k for k in SETUPS if k != 'ML'], fill_value=0).clip(0, 1)
    base = flags.reset_index()
    X = features(dt, ind, base['t'].values, base['s'].values)
    for k in flags.columns:
        X['is' + k] = base[k].values.astype(float)
    return base[['t', 's']].copy(), X


def ml_walk(dt, base, X, y, exit_t, seed):
    """out-of-sample predictions for every candidate: month m's from a model trained on candidates whose trade had ended
    before m (up to 36 months, never the untouched years); the untouched years from the model frozen before the exam"""
    months = dt.months[base['t'].values]
    start_of = {m: int(np.argmax(dt.months == m)) for m in sorted(set(dt.months))}
    pred = np.full(len(base), np.nan)
    rng = np.random.default_rng(seed)
    um = sorted(set(months))
    ok_y = np.isfinite(y)

    def fit(train):
        idx = np.flatnonzero(train)
        if seed % 1000:  # the other training draws: a bootstrap of the same rows
            idx = rng.choice(idx, len(idx), replace=True)
        mdl = HistGradientBoostingRegressor(max_iter=150, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=100, l2_regularization=1.0, random_state=seed)
        return mdl.fit(X.values[idx], np.clip(y[idx], -3, 5))

    mdl, fitted_at = None, None
    for m in um:
        if m < DECIDE_FROM:
            continue
        # retrained every 3 months (on what had ended before that month); in between the last model carries on
        if mdl is None or (int(m[:4]) * 12 + int(m[5:7])) - fitted_at >= ML_REFIT_MONTHS:
            lo_month = sorted(x for x in um if x < m and x >= DECIDE_FROM)[-ML_TRAIN_MONTHS:]
            if len(lo_month) < ML_MIN_MONTHS:
                continue
            train = np.isin(months, lo_month) & ok_y & (exit_t < start_of[m])
            if train.sum() < 300:
                continue
            mdl, fitted_at = fit(train), int(m[:4]) * 12 + int(m[5:7])
        test = months == m
        pred[test] = mdl.predict(X.values[test])
    held = months <= UNTOUCHED_TO
    if held.any():
        lo_month = sorted(x for x in um if DECIDE_FROM <= x < EXAM_FROM)[-ML_TRAIN_MONTHS:]
        train = np.isin(months, lo_month) & ok_y & (exit_t < start_of.get(EXAM_FROM, dt.D))
        if train.sum() >= 300:
            pred[held] = fit(train).predict(X.values[held])
    return pred


def ml_pick(dt, base, pred, y, exit_t):
    """each month's bar from the 6 months before (their predictions were out of sample, their trades ended before the
    month); 'stand aside' when no bar made money there. Returns the chosen candidates with their prediction as the score"""
    months = dt.months[base['t'].values]
    start_of = {m: int(np.argmax(dt.months == m)) for m in sorted(set(dt.months))}
    um = sorted(set(months))
    take = np.zeros(len(base), bool)
    bars = {}

    def choose(mask):
        best, best_v = None, 0.0
        for b in ML_BARS:
            sel = mask & (pred > b)
            if sel.sum() >= 30 and y[sel].sum() > best_v:
                best, best_v = b, float(y[sel].sum())
        return best

    for m in um:
        test = (months == m) & np.isfinite(pred)
        if not test.any():
            continue
        if m <= UNTOUCHED_TO:
            ref = EXAM_FROM
        else:
            ref = m
        past = sorted(x for x in um if x < ref and x >= DECIDE_FROM)[-ML_BAR_MONTHS:]
        mask = np.isin(months, past) & np.isfinite(pred) & np.isfinite(y) & (exit_t < start_of.get(ref, dt.D))
        b = choose(mask)
        bars[m] = b
        if b is not None:
            take |= test & (pred > b)
    return take, bars


# ---- the run ------------------------------------------------------------------------------------------------------------

def main(d, out='i19.json'):
    dt = Data(d)
    ind = indicators(dt)
    res = results_flags(dt)
    sigs = signals(dt, ind, res)
    have_results = int(res.sum()) > 100
    if not have_results:
        log('results days missing or too few: the RES setup is left out')
    # the ML pool: every rule signal; labels per exit recipe at ₹20,000 cash
    base, X = ml_candidates(sigs, dt, ind)
    log('ML candidates', len(base))
    sims_ml = {e: simulate(dt, ind, base['t'].values, base['s'].values, e) for e in EXITS}
    ml_take, ml_bars, ml_draw_take = {}, {}, {}
    for e in EXITS:
        sim = sims_ml[e]
        y = np.where(sim['ok'] & (sim['kind'] != 2), nominal_r(sim), np.nan)
        xt = sim['x'].values
        for k in range(ML_DRAWS):
            p = ml_walk(dt, base, X, y, xt, SEED + 1000 * k + EXITS.index(e))
            take, bars = ml_pick(dt, base, p, y, xt)
            ml_draw_take[(e, k)] = (take, p)
            if k == 0:
                ml_take[e], ml_bars[e] = take, bars
        log('ML done', e)
    live = dt.live_months
    idx_sh = {p: index_sharpe(dt, p) for p in ('dev', 'exam', 'untouched')}
    rows, strategies, details = [], [], {}
    rng0 = np.random.default_rng(SEED)
    liquid_by_day = [np.flatnonzero(ind['liquid'][t]) for t in range(dt.D)]
    for setup in SETUPS:
        if setup == 'RES' and not have_results:
            continue
        for e in EXITS:
            for filt in (0, 1):
                vid = f'{setup}-{e}{"-f" if filt else ""}'
                if setup == 'ML':
                    cand_all = base.assign(score=0.0)
                    sim_all = sims_ml[e]
                    pick = ml_take[e]
                    cand = cand_all[pick].copy()
                    cand['score'] = ml_draw_take[(e, 0)][1][pick]
                    sim = sim_all[pick]
                else:
                    cand = sigs[setup]
                    sim = simulate(dt, ind, cand['t'].values, cand['s'].values, e)
                if filt:
                    keep = ind['nifAbove50'][cand['t'].values]
                    cand, sim = cand[keep], sim[keep]
                rng = np.random.default_rng(SEED + len(rows))
                trades = {mode: portfolio(dt, ind, cand, sim, mode, rng) for mode in MODES}
                tr = trades['cash']
                # random entries: as many candidates as this version had each day, random liquid stocks
                per_day = cand.groupby('t').size()
                rt, rs = [], []
                for t, k in per_day.items():
                    pool = liquid_by_day[t]
                    if len(pool) and t + 1 < dt.D:
                        pick_s = rng0.choice(pool, min(k, len(pool)), replace=False)
                        rt += [t] * len(pick_s)
                        rs += list(pick_s)
                rc = pd.DataFrame({'t': rt, 's': rs, 'score': rng0.random(len(rt))})
                rtr = portfolio(dt, ind, rc, simulate(dt, ind, rc['t'].values, rc['s'].values, e), 'cash', rng)
                per = {p: stats(tr['R'].values[period_mask(tr['month'].values, p)]) if len(tr) else stats([]) for p in ('dev', 'exam', 'untouched', 'shadow')}
                rdev = stats(rtr['R'].values[period_mask(rtr['month'].values, 'dev')]) if len(rtr) else stats([])
                mon = {mode: money(dt, trades[mode], mode, 'dev') for mode in MODES}
                exam_m = money(dt, tr, 'cash', 'exam')
                corr, overlap = correlation(mon['cash']['byMonth'], live)
                if setup == 'ML':
                    stab, stab_of = 0, ML_DRAWS
                    for k in range(ML_DRAWS):
                        tk, p = ml_draw_take[(e, k)]
                        c2 = base[tk].assign(score=p[tk])
                        s2 = sims_ml[e][tk]
                        if filt:
                            kp = ind['nifAbove50'][c2['t'].values]
                            c2, s2 = c2[kp], s2[kp]
                        t2 = portfolio(dt, ind, c2, s2, 'cash', np.random.default_rng(SEED + k))
                        r2 = t2['R'].values[period_mask(t2['month'].values, 'dev')] if len(t2) else np.zeros(0)
                        stab += int(len(r2) > 0 and r2.mean() > 0)
                else:
                    stab, stab_of = blocks_positive(tr) if len(tr) else 0, 5
                checks = [
                    {'label': f'+{RULE["netR"]}R a trade after costs on the decide months', 'ok': per['dev']['n'] >= 30 and per['dev']['netR'] >= RULE['netR']},
                    {'label': f't {RULE["t"]}+', 'ok': per['dev']['t'] >= RULE['t']},
                    {'label': f'beats random entries by +{RULE["random"]}R', 'ok': per['dev']['n'] >= 30 and per['dev']['netR'] - rdev['netR'] >= RULE['random']},
                    {'label': 'profitable on the exam months', 'ok': per['exam']['n'] >= 5 and per['exam']['sumR'] > 0},
                    {'label': 'profitable on the untouched years (before 2018)', 'ok': None if per['untouched']['n'] < 10 else per['untouched']['sumR'] > 0},
                    {'label': f'{RULE["blocks"]} of 5 {"training draws" if setup == "ML" else "time blocks"} positive', 'ok': stab >= RULE['blocks']},
                    {'label': f'worst realised drawdown under {int(RULE["dd"] * 100)}% of ₹20,000', 'ok': mon['cash']['maxDDPct'] < RULE['dd']},
                    {'label': 'better Sharpe than holding the Nifty 500', 'ok': mon['cash']['sharpe'] > idx_sh['dev']},
                    {'label': f'monthly results correlated under {RULE["corr"]} with Algo Live', 'ok': None if corr is None else corr < RULE['corr']},
                ]
                passed = all(c['ok'] is not False for c in checks)
                name = f'{SETUP_NAMES[setup]} · {e}{" · market filter" if filt else ""}'
                row = {'id': vid, 'setup': setup, 'exit': e, 'filter': filt, 'name': name, 'dev': per['dev'], 'exam': per['exam'], 'untouched': per['untouched'],
                       'shadow': per['shadow'], 'random': rdev, 'vsRandom': round(per['dev']['netR'] - rdev['netR'], 3),
                       'money': {k: {kk: vv for kk, vv in v.items() if kk != 'byMonth'} for k, v in mon.items()}, 'examMoney': {k: v for k, v in exam_m.items() if k != 'byMonth'},
                       'indexSharpe': idx_sh['dev'], 'corr': corr, 'corrMonths': overlap, 'stable': [stab, stab_of], 'checks': checks, 'pass': passed,
                       'tradesPerMonth': round(per['dev']['n'] / max(1, mon['cash']['months']), 1),
                       'holdDays': round(float((tr['x'] - tr['e']).mean() + 1), 1) if len(tr) else 0,
                       'exitMix': {str(k): int(v) for k, v in tr['kind'].value_counts().items()} if len(tr) else {}}
                rows.append(row)
                details[vid] = {'byMonth': mon['cash']['byMonth'], 'byMonthMtf': mon['mtf']['byMonth'],
                                'latest': [[dt.dates[int(r.t)], dt.symbols[int(r.s)], round(float(r.entry), 2), round(float(r.exit), 2), int(r.x - r.e + 1), int(r.kind), round(float(r.R), 2), round(float(r.pnl))]
                                           for r in tr.sort_values('t').tail(30).itertuples()]}
                allr = tr['R'].values if len(tr) else np.zeros(0)
                strategies.append({'id': vid, 'name': name, 'overall': {**stats(allr), 'monthsGreen': mon['cash']['monthsGreen'], 'monthsTraded': mon['cash']['months']},
                                   'dev': per['dev'], 'exam': per['exam']})
                log(vid, 'dev', per['dev']['n'], per['dev']['netR'], 't', per['dev']['t'], 'vs random', row['vsRandom'], '₹/mo', mon['cash']['inrMonth'],
                    'sharpe', mon['cash']['sharpe'], 'dd', mon['cash']['maxDDPct'], 'corr', corr, 'pass' if passed else '')
    passed = [r for r in rows if r['pass']]
    pick = max(passed, key=lambda r: r['money']['cash']['inrMonth']) if passed else None
    if pick:
        msg = f'{pick["name"]} passes: {pick["dev"]["netR"]:+.2f}R a trade (t {pick["dev"]["t"]}), about ₹{pick["money"]["cash"]["inrMonth"]:,} a month on ₹20,000 cash.'
    else:
        near = max(rows, key=lambda r: (sum(1 for c in r['checks'] if c['ok'] is not False), r['dev']['netR']))
        msg = (f'No swing version passes the rule. Closest: {near["name"]} ({near["dev"]["netR"]:+.2f}R a trade, t {near["dev"]["t"]}; failed: '
               f'{", ".join(c["label"] for c in near["checks"] if c["ok"] is False)}).')
    log('verdict', msg)
    best = pick['id'] if pick else max(rows, key=lambda r: r['dev']['netR'])['id']
    result = {
        'v': 3, 'iteration': ITERATION, 'changes': CHANGES, 'best': best, 'strategies': strategies,
        'period': {'from': str(dt.dates[0]), 'to': str(dt.dates[-1])}, 'stocks': dt.S, 'examFrom': EXAM_FROM, 'shadowFrom': SHADOW_FROM,
        'iter19': {'table': rows, 'verdict': {'pick': pick['id'] if pick else None, 'outcome': 'better' if pick else 'not-better', 'message': msg},
                   'rule': RULE, 'modes': {k: v['name'] for k, v in MODES.items()}, 'exits': EXIT_NAMES, 'setups': SETUP_NAMES,
                   'indexSharpe': idx_sh, 'details': details, 'mlBars': {e: {k: v for k, v in b.items()} for e, b in ml_bars.items()},
                   'data': {**dt.notes, 'splitsEvenedOut': dt.adjusted, 'from': str(dt.dates[0]), 'to': str(dt.dates[-1]), 'stocks': dt.S, 'liquidStockDays': int(ind['liquid'].sum()),
                            'resultsDays': int(res.sum()), 'liveMonths': len(live), 'mlCandidates': int(len(base))},
                   'periods': {'untouched': f'to {UNTOUCHED_TO}', 'decide': f'{DECIDE_FROM} to {EXAM_FROM} (not incl.)', 'exam': f'{EXAM_FROM} to {SHADOW_FROM} (not incl.)', 'shadow': f'from {SHADOW_FROM}'},
                   'assumptions': ['Survivorship: only stocks listed today are in the data; delisted stocks are missing, which flatters longs.',
                                   'MTF: every liquid stock assumed MTF-eligible at 4×; ₹20 per order assumed for MTF brokerage / pledge; interest 0.0342% a calendar day on the funded 75%.',
                                   'Fixed capital: ₹20,000 (and ₹25 lakh) is not compounded; ₹ a month is on that capital.',
                                   'A stock that does not trade on a day: nothing happens that day. A trade still open when the data ends is left out.',
                                   'Splits and bonuses: Dhan\'s daily candles are not adjusted, so an overnight jump beyond 40% down / 60% up is treated as one and earlier prices are scaled to match.']},
    }
    json.dump(result, open(os.path.join(d, out), 'w'))


if __name__ == '__main__':
    main(sys.argv[1])
