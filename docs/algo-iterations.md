# Algo Lab iterations

How each iteration is kept so we can always go back:

- **Code:** each run is tagged `algo-iter-<n>-<run id>` on GitHub by the workflow. Iteration 5, which ran before the
  tags existed, is the branch `algo-iter-5` (commit 1ae5f27). Each result also records its commit (`code` in ml.json).
- **Results:** `setups/ml/iterations.json` in S3 is the ledger (iteration, run, code, headline per strategy, R at each
  position size). `setups/ml/iterations/<n>/<run id>.json.gz` is the full result, including every out-of-sample trade.
  Neither is ever pruned. The Algo Lab page's "Iterations so far" reads the ledger.
- **To go back to iteration n:** branch from its tag or branch, merge that code to main, and Re-run.

From iteration 8 the data is split: **decide** Oct 2022 – Apr 2026 (models, ideas, diagnostics), **exam** May–Oct 2026
(Pass / Fail only; seen in iterations 2–7, so a secondary check), **untouched** Jan–Sep 2022 (never loaded before
iteration 8; looked at only for a locked strategy), **shadow** Nov 2026 on (to come). The COVID years are out of reach and
out of scope.

All numbers below are out of sample, after Dhan's charges, at ₹300 risk (wide bracket: stop ½ the usual daily range,
target ¾, out by 15:15). "Earlier" is the months before May 2026; "exam" is May–Oct 2026.

| # | Best strategy | R / trade | t | Months green | Earlier | Exam | Signal | What we learned |
|---|---|---|---|---|---|---|---|---|
| 1 | Tight bracket (1 ATR) | −0.20 | −4.7 | 1/9 | – | – | – | Costs (~0.13% a round trip) kill tight stops |
| 2 | Wide bracket | −0.01 | −0.7 | 13/31 | −0.02 | +0.05 | 0.040 | Costs fixed; real but small signal; leans on Nifty |
| 3 | Wide, no Nifty facts | −0.00 | −0.1 | 15/31 | +0.01 | −0.12 | 0.079 | Nifty facts were noise; memory facts lead |
| 4 | Wide, stock facts only | +0.02 | 1.0 | 19/35 | +0.02 | −0.05 | 0.077 | First green; shorts carry it; limit orders lose |
| 5 | **Shorts only** | **+0.03** | **1.9** | **25/40** | **+0.03** | **+0.05** | 0.085 | ₹1 lakh positions: +0.04R (t 2.5); ₹3 lakh: +0.06R (t 3.4) |
| 6 | **Shorts only** (B, unchanged) | **+0.05** | **2.6** | **24/39** | **+0.04** | **+0.06** | 0.085 | Repeats; ₹1 lakh +0.06R (t 3.3), ₹3 lakh +0.07R (t 4.1); 09:25 entries no better (+0.04R) |
| 7 | **F: shorts, target ½ range** | **+0.05** | **3.4** | **27/36** | **+0.05** | **+0.05** | 0.087 | Nearer target best on the decide months (B +0.03, G +0.04 there); locked for iteration 8 |
| 7 (again) | F (same code, same data) | +0.06 | 3.7 | 26/37 | +0.06 | +0.07 | 0.087 | Run-to-run noise: B +0.03 → +0.06, F +0.05 → +0.06, G +0.04 → +0.05. B/F/G are within noise of each other; F had the best t both times |
| 8 | **F locked** | — | 3.4 | 19/30 | **+0.06** | Pass | 0.088 | **Untouched Jan–Sep 2022: +0.15R, t 3.0, 9/9 months green.** Noise (5 draws): +0.06 to +0.08R. Break-even never helps; adding (pullback after 40%, same size, 1R budget, target 1.5×) held only for B: +0.12R vs +0.06R on the second half (t 2.9) |
| 9 | **F locked** | — | 3.4 | 19/31 | **+0.06** | Pass | 0.088 | Untouched again +0.17R (t 3.4, 9/9). Draws +0.05 to +0.07R. B +0.04R (untouched +0.20R). The add rule did **not** confirm on the untouched months (+0.04R, t 0.8): dropped. Worst day −4.25R, worst week −7.6R, deepest run −18.1R |
| 10 | F to 10:55, first 2 a day (picked for Algo Live) | | | | | | | Tag algo-iter-10-2026-10-23-00-11-fdns |
| 11 | (F as live, real fills by liquidity, floors 5 lakh / 3M / 5M / 7M / 10M; placebo) | | | | | | | running |
| 12 | F as live on ₹250–1000 against ₹250–340 (control −0.01R, t −0.4); best: ₹250–1000 all +0.12R, t 4.7, 24/29 green, exam Pass, draws +0.05 to +0.12R; every liquidity floor halves it (+0.03 to +0.06R, exam Fail) | | | | | | | done 10 Nov |
| 13 | ₹250–1000 at size (ETFs out): ₹300 risk +0.07R (t 2.7, exam Pass); ₹10 lakh +0.04R (t 1.5, exam Fail), ₹15 lakh +0.03R, ₹20 lakh 0; ₹250–340 control −0.03R / −0.06R. Before costs +0.17R: impact of ₹10 lakh orders in thin picks eats it | | | | | | | done 10 Nov |
| 14 | ₹10 lakh positions, ₹100 cr+ a day, 4 a day passed (+0.08R, t 4.2, 3.9R a month ≈ ₹90,000; draws +0.04 to +0.08R; untouched +0.13R); sweet spot ₹100–340 cr; size-aware +0.04R (dropped). But only 4 of 27 cells profitable on the exam, two of the pick's neighbours lost there, Jul–Sep 2026 lost almost everywhere, pick stood aside Oct–Nov: Algo Live not changed | | | | | | | done 10 Nov |
| 15 | The ₹10 lakh block with the market gate held (5/6 good on decide, 4/6 exam profitable); pick ₹100 cr+, 3 a day, gated: +0.09R, t 3.5, ≈ ₹55,000 a month, draws +0.04 to +0.09R. ₹100 cr+ best at every size, 3 a day beat 4, ₹50 cr failed the exam everywhere; ungated blocks held at ₹5 and ₹8 lakh only. Costs ~half the edge at ₹10 lakh; 2026 ~flat after costs; same version moved ±0.03R between runs; stood aside Oct–Nov | | | | | | | done 11 Nov |
| 16 | Not better; every version failed the exam. Iteration 15's pick re-run: +0.06R (t 2.2), exam lost every month after costs (−11.9R, iteration 15's run had +3.6R: training luck around zero). 2026 after costs negative at every size; before costs ~+0.03R. Liquidity sizing made positions bigger (₹12–25 lakh), not better. Never standing aside: +7.6R on the decide months stood aside, −5.9R in Oct 2026. Placebo clean | | | | | | | done 11 Nov |
| 17 | Back to iteration 10 (F as live, real fills) as the control A, against B learning from losses (veto + early exit after candle 1-3, lessons gated by four checks), C chart structures (sweep, FVG, BOS/CHoCH, flip, supply; plus a random-lines twin), D results days + sector, in every combination (B, C, D, B+C, B+D, C+D, B+C+D), each with break-even after costs at 80% / 90%. Own workflow (algo-lab-17.yml), Run button on Algo Lab | | | | | | | to run |
| 18 | F's entries (iteration 10's recipe) on ₹250–340 (iteration 10 itself) and ₹250–1000 (iteration 12's universe), each on every stock (A), its wider-range half (T) and narrower-range half (N), with dynamic exits: every 10 min in a trade (1-minute data) an exit model may exit, move to break-even after costs or trail the stop, from the trade's state and volume-price facts (effort vs result, climax, volume with vs against, dry-up, pressure, VWAP, heaviest-volume price); X vs X0 (no volume-price) vs random exits; a learning curve by half-year. Own workflow (algo-lab-18.yml), Run button on Algo Lab | | | | | | | to run |
| 19 | Two parts. Intraday: Algo Live's strategy with entries only until 09:55, on ₹250–1000, and both, judged only on the exam + untouched months and the draws (the ideas came from the decide months of iterations 12 and 18). Swing: a second engine, swing longs in cash delivery on daily candles of every liquid NSE stock since 2015 (turnover ₹5 crore+, price ₹100+). Setups: pullback in an uptrend, 20/55-day breakout on 1.5× volume, relative strength (weekly), results-day gap on 2× volume, an ML pick among them; exits: stop 2× daily range with a 2R target / a 10-day-low trail / out after 5 or 10 days; with / without a Nifty 500 > 50-day filter (48 versions). Judged at ₹20,000 cash, 3 positions; also MTF 4× and ₹25 lakh. Controls: random entries, holding the Nifty 500, correlation with Algo Live. Own workflow (algo-lab-19.yml), Run button on Algo Lab | | | | | | | to run |
| 20 | Back to iteration 10, is selectivity the answer? Algo Live as now (N1055) against stricter bars set on the 3 months before (S5 ≈ 5 a week, S3 ≈ 3 a week; at most 2 a day; never first-come), each also with a month stop at −4R (+M4) and sitting out the week after a −3R week (+W3); a score check (N1055's trades in fifths by score ÷ bar, judged on unseen months); judged by R per R of deepest drawdown, exam, untouched and 5 draws. Swing: iteration 19 re-run on corrected data (iteration 19's 2015–2018 daily candles had come back dated 2025–2028: every swing number there is void). Own workflow (algo-lab-20.yml), Run button on Algo Lab | | | | | | | done 7 Dec: not better; the score check found that a higher score does **not** reliably mean a better trade on unseen months (top fifth +0.00R, bottom fifth +0.17R, 1 of 4 steps up) |
| 21 | Back to iteration 10, Nik's idea: same signals, stop, target and quantity, but the short is a limit order placed higher so iteration 10's entry becomes the true break-even after costs: by this trade's charges in ticks (C), half of that (H), 2 ticks (T2), 4 ticks (T4); each waiting 10, 20 or 30 min, cancelled if price reaches the target first. An unfilled order = 0R. Judged on R a month over all signals and on iteration 10's result on the missed vs filled signals (iteration 4 found limit orders at the close lost because the unfilled ones were the winners). Own workflow (algo-lab-21.yml), Run button on Algo Lab | | | | | | | to run |
| 22 | What held up across 1–21, combined (from the review of every iteration). Intraday: F exactly as Algo Live trades it on ₹250–1000 (every stock, and ₹100 crore+ a day) at ₹300 risk and at ₹1 / ₹3 lakh positions, each with and without sitting out the week after a −3R week, against Algo Live as now; placebo; 5 draws per universe. Swing: the results-day gap on 2× volume and the ML pick, each trade risking 1% of ₹20,000 (the drawdown fix). Rules fixed before the run. Own workflow (algo-lab-22.yml), Run button on Algo Lab | | | | | | | to run |
| 23 | The move-first search from zero at Nik's ₹20,000, no setup named. A move = 2+ units before a 1-unit give-back, no cap (unit = ¼ usual daily range intraday, the usual daily range on daily candles); traded with a first piece, at most 2 adds (+1 / +2 units), stops to break-even before the first add, then a 1-unit trail to the end; A first stop 1 unit, B 2 units. Intraday: ₹1 lakh at 5×, both sides, ₹250–1000, entries 09:25–10:55. Multi-day: delivery longs on every liquid NSE stock since 2015, ₹20,000 cash (MTF beside it). Start: weights (lift) + walk-forward model ranked by ₹; end: candle trail (intraday), learned peak model (multi-day). Against random moments, one piece, and full size at once. Own workflow (algo-lab-23.yml); may start while another run only trains | | | | | | | to run |
| 24 | The daily list on W (iteration 22's pick: iteration 10's setup on every ₹250–1000 stock, ₹300 risk, 2 a day): widen the pool, then shrink it to where the edge lives. Before each day every stock is scored on facts known before the open (daily candles to yesterday, today's gap, results day) by a walk-forward model of how good W's short was on it that morning; W trades only the day's best 30 / 50 / 100, its models, bars and cap unchanged. Against W on the full list and a random list of 50; weights table of daily facts. Own workflow (algo-lab-24.yml); may start while another run only trains | | | | | | | to run |
| 25 | Refines 23 with Trader Tom's adding style (small, decreasing adds on confirmation; his adds are near-free on index spread bets, ours are not). Multi-day: one start model picks B's entries (2-unit first stop) and seven ways to manage them are compared on the same entries (as 23, one piece, full size, 1.5-unit trail, 3-unit stop, adds of ½ and ¼, sell a piece on a climax day), each at ₹20,000 held four ways (cash 1 or 2 at a time, MTF 4× 2 or 3 at a time). Intraday last try: unit ½ the daily range, equal (H) or decreasing (HD) adds, busy stocks only (HG). Own workflow (algo-lab-25.yml); may start while another run only trains | | | | | | | to run |
| 26 | Refining W on the daily list (iteration 24's L50 is the control C: W on the day's best 50, flat ₹300, 2 a day). R50: the list's label clip widened from ±1.5R to ±3R. SC / SR: the second trade of the day only a top-20 stock. TP2 / TP3: C's same model with the target at 2R / 3R (1 / 1.5 usual daily ranges; stop still 1R), from two extra dataset columns (`nbSx2` / `nbSx3`, `lib/ml/grid.ts` `extraTargets`). Sizing on the best of those: A never above ₹300 (rank 1–30 1×, 31–50 0.75×), B up to ₹450 (1–10 1.5×, 11–30 1×, 31–50 0.75×), by morning rank, signal strength (thirds of pred / bar, cut on earlier months) or both. Streaks on the best sizing: half size while the last 20 / 10 / 5 trades (earlier days) are net negative. Each against C, 4 of 5 draws; sizing and streaks also no deeper drop. Own workflow (algo-lab-26.yml); may start while another run only trains. (Iteration 25 is a separate run.) | | | | | | | done 11 Dec: TP2 passes, +2.66R a month vs +1.60R (decide), +2.31R vs +1.18R overall, deepest drop 11.4R vs 10.8R; no sizing version was picked over it (they were judged on total R a month) |
| 27 | How far TP2 (iteration 26's pick) scales: iteration 26's very C and TP2 trades ridden again from S3 out by 15:09 at ₹300, ₹1k, ₹3k, ₹10k, ₹30k and ₹50k risk, each with its own charges (`gridDay` `extraShorts` with `risk`), the square-root market impact of its order (1.25 × √(position ÷ turnover)) and the capital the day's positions need (5× margin). Rule: at a size, decide R a month ≥ 75% of ₹300's, above C at the same size in 4 of 5 draws, exam and untouched profitable; the largest passing size is the verdict. S3 only (no Dhan, no models); iteration 26's trades are kept in S3 (`setups/ml/iter26-trades.json.gz`) on its first run. | | | | | | | to run |
| 28 | TP2 (iteration 26's pick) at 2 (control), 3 and 4 trades a day, first come first served: iteration 27 showed size stops helping past ₹10,000 risk. Same list, models and data as iteration 26 (its `grid-i26` / `daily-i26`, else the backtest's `grid-tp2` / `daily-tp2`): no Dhan, no dataset build. Rule: decide more R a month, +0.05R a trade, t 2+; more R a month in 4 of 5 draws; exam ≥ the control's; untouched profitable; deepest drop ≤ 1.5× the control's. | | | | | | | done 11 Dec: 4 a day passes, +5.11R a month vs +2.66R (decide), +5.05R vs +2.31R overall, +0.09R a trade, deepest drop 16.2R vs 11.4R |
| 29 | TP2 at 2 and at 4 a day, the order inside a close when more stocks clear the bar than there are free slots: by prediction (control, Algo Live today), by the morning list's rank, or a blend of both places. Only that order changes. Same data as iteration 28 (no Dhan). Rule per cap against by prediction at that cap: decide more R a month, +0.05R a trade, t 2+; more R a month in 4 of 5 draws; exam ≥ the control's; untouched profitable; deepest drop ≤ 1.25× the control's. | | | | | | | done 11 and 14 Dec: by prediction stays at both caps |
| 31 | Position size by confidence (Nik, 28 Dec): max risk fixed, a less sure trade gets only part of it. TP2 at 4 a day, the same trades, never above 1×: PR by the odds so far (expected result at that score from earlier trades, pulled towards nothing where the evidence is thin; 0.3–1×), T3 score thirds 1 / 0.75 / 0.5×, SK bottom third skipped, RK by morning rank, BO T3 and RK averaged. First the score check: does a higher score win more on unseen months. Rule, against full size: decide months more R per R risked and above 95% of 1000 random deals of the same sizes; 1.1× the R per R of deepest drop; 4 of 5 draws; exam ≥ full size's; untouched profitable and ≥ full size's. Data: iteration 26's or the backtest's TP2 dataset (no Dhan). (30 is the multi-day run without a loan, on its own branch, not merged.) | | | | | | | to run |

Iterations 5–6 shorts (reversal: fading a failed morning pop): mostly at 09:35, in volatile stocks that ran up over 5 and 20 days, made the day's high in
the first 20 minutes and are already 1.6 ATR below it.

Iteration 17 (research only; `.github/workflows/algo-lab-17.yml`, started by the Run button on Algo Lab): the dataset is the
normal backtest's Algo Lab rows unchanged (`lib/ml/grid.ts`, so A is iteration 10) with the new facts appended
(`lib/ml/iter17.ts`) and F's 1-minute trade paths in `paths.bin`; the entry arms (A, C, D, C+D, C-placebo) run
`scripts/ml_iter17.py` on top of `ml_walkforward.py` (not changed: the Re-run and the Algo Live model workflows are
untouched); `scripts/ml_iter17_layers.py` adds B, the break-even versions and the rule fixed before the run. Sector and
results data are best effort (`lib/ml/iter17Data.ts`): the result says whether each came through.

Iteration 18 (research only; `.github/workflows/algo-lab-18.yml`, started by the Run button on Algo Lab): two datasets built
side by side (one job per band; a handoff job splits the Dhan token, each band keeps to 2 Dhan requests a second): ₹250–340 is
the normal backtest's Algo Lab rows unchanged (`lib/ml/grid.ts`, so its entries are iteration 10's), ₹250–1000 is iteration
12's wide rows (`gridDay(..., wide)`). Each comes with `steps.bin`: for every moment F can trade, one record per 10-min look while its trade is open (`lib/ml/iter18.ts`: the facts at that look and the
result of exiting, break-even or trailing from it, on Algo Live's fills). `scripts/ml_iter18.py` runs the entries per band (A, T and N
share one set of models; 5 training draws); `scripts/ml_iter18_exits.py <band>` trains that band's exit models month by month
on the looks of all of F's possible trades before that month and sets the bar to act on each version's own earlier trades;
`scripts/ml_iter18_exits.py merge` puts both bands together and applies the rule fixed before the run. A band that fails
does not stop the other from being filed. `ml_walkforward.py` is not changed.

Iteration 19 (research only; `.github/workflows/algo-lab-19.yml`, Run button on Algo Lab), intraday part: after the swing
data job, iteration 18's two dataset jobs run again (`scripts/ml-iter18-grid.ts` with STATUS=iter19; the swing data job hands
each band its own copy of the Dhan token), `scripts/ml_iter19_intraday.py` runs the walk-forward per band and draw (entries to
10:55 and to 09:55 share the models) and `... merge` applies the rule against Algo Live as now (N1055).
Swing part: `lib/ml/swingJob.ts` fetches daily
candles of every NSE equity (ETFs left out) and the Nifty 500 from 2015 in 4-year pieces, NSE's results calendar when NSE
answers, and Algo Live's month-by-month result (iteration 18's A340_S) for the correlation check; `scripts/ml_swing.py` runs
every setup, exit and filter through a portfolio of at most 3 positions at ₹20,000 (and MTF / ₹25 lakh), against random entries
and the Nifty 500, and applies the rule fixed before the run. Periods: untouched to 2017, decide 2018 to Apr 2026, exam May-Oct
2026, shadow from Nov 2026. Survivorship (only stocks listed today) flatters longs: the bar is higher for it.

Iteration 19's swing numbers are void. `epochOffset` (lib/dhan.ts) guessed the timestamp epoch from "the last ~6 years", so
daily candles from 2015–2018 (Unix stamps older than that) were read as 1980-based and moved exactly 10 years forward, on top
of the real 2025–2028 calendar; the run's data said "2019-01-01 to 2028-12-30". Dhan calls now pass the window they asked for
and the offset must land the first candle inside it; the swing data job also drops any candle outside the piece it asked for,
skips a refused 4-year piece instead of the whole stock (iteration 19 lost 1,064 stocks), stops if the Nifty 500 has dates after
today, and `scripts/ml_swing.py` evens out splits / bonuses (an overnight jump beyond −40% / +60%: Dhan's daily candles are not
adjusted).

Iteration 20 (research only; `.github/workflows/algo-lab-20.yml`, Run button on Algo Lab): the swing data job
(`scripts/ml-swing-data.ts` with STATUS=iter20, HANDOFF_BANDS=narrow) hands the ₹250–340 dataset job its token copy, then
`scripts/ml_iter20.py <dir> swing` runs iteration 19's swing test unchanged on the corrected data. Intraday: iteration 18's
narrow dataset (`scripts/ml-iter18-grid.ts`, BAND=narrow, STATUS=iter20; its rows are the normal backtest's, so iteration 10's),
`scripts/ml_iter20.py <dir> <main|seed2..5>` runs N1055, S5 and S3 on one shared set of models per draw (only the bar differs;
`choose_bar` is replaced in that script so a strict bar needs 20 / 15 trades on its bar months rather than 30), and
`... merge` applies the vetoes to each draw's trade list, the score check and the rule. `ml_walkforward.py` is not changed.
`scripts/ml-iter20-upload.ts` files both parts as one iteration (`lib/ml/iter20.ts`); either part may be missing.

Iteration 21 (research only; `.github/workflows/algo-lab-21.yml`, Run button on Algo Lab): one dataset job builds the normal
backtest's ₹250–340 rows (`scripts/ml-iter18-grid.ts` with BAND=narrow, STATUS=iter21, which takes the Run button's token itself)
and, for every moment F can trade, `entry.bin` (`lib/ml/iter21Sim.ts`: iteration 10's own result and each moved-entry version,
R of iteration 10's risk, NaN = never filled). `scripts/ml_iter21.py <dir> <main|seed2..5>` runs the walk-forward with Algo
Live's strategy only (which signals are taken is iteration 10's); `... merge` looks each signal up in `entry.bin` and applies
the rule fixed before the run. `ml_walkforward.py` and `lib/ml/grid.ts` are not changed.

Iteration 22 (research only; `.github/workflows/algo-lab-22.yml`, Run button on Algo Lab): the swing data job
(`scripts/ml-swing-data.ts`, STATUS=iter22) hands the token to the intraday dataset job (`scripts/ml-iter18-grid.ts` BAND=wide,
STATUS=iter22: the dataset only, ₹250–340 rows marked `inNarrow`). `scripts/ml_iter22.py <dir> <narrow|wide> <shard>` runs one
walk-forward draw per universe (narrow = Algo Live as now, trained on its own rows; wide = the ₹250–1000 versions, sized with
`ml_wide.impact_r`), `... merge` adds the week pause and applies the rule, `... swing` runs `ml_swing.py` with the RES and ML
setups and a risk-sized mode (`riskPct`). `ml_walkforward.py` and `lib/ml/grid.ts` are not changed.

Iteration 23 (research only; `.github/workflows/algo-lab-23.yml`): the daily data job (`scripts/ml-swing-data.ts`,
STATUS=iter23) reads every stock's daily candles through the S3 copy (`lib/candles/dailyCache.ts`, also used by
`lib/ml/iter18Job.ts`), so only the days since the last run are asked of Dhan, then hands the token to the intraday dataset job
(`scripts/ml-iter18-grid.ts` BAND=wide, STATUS=iter23: `lib/ml/iter23.ts` appends the move-first columns, money in hundreds of
rupees). `scripts/ml_iter23.py <dir> intra <shard>` runs the walk-forward on them, `... merge` the weights, adds, ends and rule;
`... daily` the whole multi-day engine (numba for the trade simulator). Its Run button may start while another Algo Lab run is
only training (its status says "dataset done"): they share Dhan's request limit only while downloading.

Iteration 24 (research only; `.github/workflows/algo-lab-24.yml`): the daily data job (`scripts/ml-swing-data.ts`,
STATUS=iter24, through the S3 daily copy) hands the token to the ₹250–1000 dataset job (`scripts/ml-iter18-grid.ts` BAND=wide,
STATUS=iter24: the dataset only). `scripts/ml_iter24.py <dir> <shard>` builds the daily list (daily facts from `daily.bin`,
`ml_iter23.daily_features` at yesterday's close plus today's gap; a walk-forward regressor of the stock-day's mean `nbSx` over
09:35–10:55) and runs W's walk-forward with picks limited to the list (`listRank` / `randRank`); `... merge` applies the rule.


Iteration 25 (research only; `.github/workflows/algo-lab-25.yml`): same data jobs as 23 (STATUS=iter25; the dataset job labels
`I25_COLS` from `lib/ml/iter25.ts`, unit ½ ADR, decreasing adds via `simMove` `addSizes`). `scripts/ml_iter25.py <dir> daily`
runs the multi-day versions × ways to hold (`MODES`, `RECIPES`, numba `_sim`), `... intra <shard>` the H/HD/HG walk-forward, and
`... merge` applies the rule fixed before the run. Upload: `scripts/ml-iter25-upload.ts`.
Iteration 26 (research only; `.github/workflows/algo-lab-26.yml`): the same data jobs as 24 (STATUS=iter26; the dataset job runs
`targets26`: iteration 24's plain rows plus `nbSx2` / `nbSx3`, F's realistic short with a 1 / 1.5 usual-range target). `scripts/ml_iter26.py
<dir> <shard>` builds both lists (iteration 24's `listRank`, same seed, and `listRankR` with the ±3R label clip) and runs C, R50,
SC, SR, TP2 and TP3 (W on the full list as a reference): SC / SR patch `pick_dir` so a day's second trade must be top-20 on its list.
Each trade is saved with its ranks and its month's bar. `... merge` sizes the base's trades in every draw (rank / signal / both,
sets A and B; signal thirds cut on earlier months, the untouched months on the decide months), then the streak cuts on the best
sizing, and applies the rule against C.

Iteration 26's 15:09 re-check (`.github/workflows/algo-lab-26-exit.yml`, the small button under iteration 26's Run card):
the backtest's last exit is the 15:14 candle's close, but Dhan squares off at 15:10. It takes the trades C and TP2 took in
iteration 26's last finished run (its `i26-<draw>.json` files, kept 2 days), rides each again from S3 with `gridDay`
`extraShorts` (1R / 2R target, last exit 15:15 and 15:09; `lib/ml/iter26Exit.ts`), checks that the 15:15 redo matches the
run, and applies iteration 26's rule to TP2-1509 vs C-1509 (`scripts/ml_iter26_exit.py`). No Dhan token, no models; filed as
an iteration 26 result.
