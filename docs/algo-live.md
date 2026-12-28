# Algo Live

The strategy iteration 10 picked, traded with real money; from Dec 2026 the page can switch it to iteration 15's pick
(see "Iteration 15 (the wide model)" below).

**F:** short only; stop ½ the usual daily range above the 10-minute close; target ½ of it below; out by 15:15. Entries
09:35–10:55, first come first served, at most 2 a day, ₹300 risk.

## Pieces

- **The model** (`scripts/ml_live.py`, GitHub workflow "Algo Live model"):
  - Trains the model that trades this month, exactly as the walk-forward did (30 months to learn from). The bar is set
    on the 3 months before, with the cap of 2 a day; if no bar made money there, it stands aside.
  - Exports the trees to `setups/live/model.json.gz` in S3.
  - Checks that both Python's walk of the exported trees and the live engine (`scripts/ml-live-check.ts`) reproduce
    scikit-learn. The run fails otherwise.
- **The engine** (`lib/algoLive/`):
  - `engine.ts`: the day list (the backtest's screener: previous close ₹250–340, 10-day average volume above 5 lakh)
    and each stock's history, saved once per day under `setups/live/<date>/`.
  - `features.ts`: at each 10-minute close, today's 1-minute candles go through `gridDay`, the same code that built the
    backtest's dataset. The rest of the day is filled flat. `tests/algolive.test.ts` proves the facts equal the
    backtest's.
  - `model.ts`: ranks across the list and the model's prediction.
  - The picks: clear the bar, not vetoed, at most 2 a day, stronger first.
- **The live-feed engine** (`runner.ts`, from 8 Dec 2026; on 8 Dec a close took 68 s from candle to order and SWANCORP
  filled ₹1.78 below the close its stop and target were priced from):
  - The page hands it the Dhan token (on opening, then every 30 s; memory only). From then on it runs the day on the
    server, page open or not.
  - 09:05–11:05: one Dhan market-feed socket for the day list and Nifty (Dhan allows 5 per account: the order-book
    recorder uses 2, Charts 1). Every packet goes into 1-minute candles (`liveBars.ts`).
  - Meanwhile, slowly (a round of the list every ~9 minutes), Dhan's own minute candles. At a close, every minute they
    cover is Dhan's own; the feed fills only the minutes since. A stock whose minutes neither covers (the feed was
    down) is fetched at the close.
  - 0.3 s after each close: facts (gridDay, facts only for that slot; the past-sessions part kept from close to close:
    ~3 s for 200 stocks became ~0.06 s, `tests/factsOnly.test.ts` proves the facts are the same numbers), the model,
    the picks, the orders (`close.ts`, shared with the page's tick; a close is decided once).
  - The entry never chases (`NO_CHASE_ADR`): a LIMIT, immediate-or-cancel, a tenth of the usual daily range below the
    close. A short sells there or higher, or not at all; an unfilled entry frees its place.
  - Prices are on the stock's own tick (`ticks.ts`, from 16 Dec 2026, when KANOHAR's entry at 935.35 was rejected): NSE
    fixes it for a month from the last close of the month before, so a stock now at ₹935 can be on 0.10. The day list keeps
    the coarser of Dhan's instrument list and NSE's rule on the month-end close; 0.05 stocks are untouched. A stop or target
    the exchange still rejects is shown in red on the Orders card (trading-scaler's `BOT.md`, "Rejected stops and targets").
  - The log says how long after the close each order went out. After 11:05, **feed parity**: the feed's minutes against
    Dhan's own candles (`setups/live/<date>/feed-parity.json`, one line in the log). If the feed's minutes drift from
    Dhan's, the model is seeing slightly different data from what it learned on: check this line.
- **The page** (My Analysis → Live Trading → **Algo Live**, `/algo/live`): the arm switch, the vetoes, the orders, a
  square-off button, and the engine's status line. It runs a close itself (the old way, about a minute late) only when
  the engine is not live.
- **trading-scaler** (EC2, fixed IP; its `BOT.md`):
  - Places the orders as Dhan super orders (market entry, stop and target with it) and enforces its own guards: 2 a
    day, never the same order twice, 09:30–11:05 only, at most ₹75,000 a position.
  - Closes every bot position at 15:15.
  - Calls between the two apps are sealed with `TE_SHARED_SECRET` (`lib/algoLive/scaler.ts`), because they carry the
    Dhan token.

## Set up (once)

1. Merge both PRs (tradereye, trading-scaler).
2. Make a secret: `openssl rand -base64 32`.
3. **trading-scaler on EC2** (see its `BOT.md`):
   - set `TE_SHARED_SECRET`, `UI_PASSWORD` and `DHAN_CLIENT_ID`;
   - run `git pull && npm ci && npm run deploy`.
4. **Vercel (tradereye)**: set `TE_SHARED_SECRET` (the same value) and `TRADING_SCALER_URL` (for example
   `http://<EC2 IP>:3000`), then redeploy. The calls are sealed, so plain HTTP is safe.
5. The model for the month: GitHub → Actions → **Algo Live model** → Run workflow. It needs a backtest run from the
   last 7 days. At the start of each month, Re-run the backtest first, then this.

## Each morning

1. **08:45–09:10**:
   - log in on the Dhan login tab;
   - open Algo Live and press **Check trading-scaler** (it must say "up");
   - press **Make the day list** (1–3 minutes);
   - copy the list into Order Book → Start recording.
2. **09:25**: the shortlist appears on its own. Veto anything you don't want shorted (tick its box). A veto holds for
   the day.
3. **Arm** before 09:35 if you want the bot to trade. Not armed, it only shows what it would do.
4. **09:35–10:55**: the engine decides each close about a second after it (the status line under Check
   trading-scaler says "Live-feed engine: live" and how long the last close took).
   - A pick is sent within **30 seconds** of its close or not at all (`MAX_LATE_S`, 28 Dec 2026; 4 minutes before), at the
     no-chase price or better. Later, the log says "4 picks SKIPPED, 114 s late"; skipped picks take no place in the day.
   - At most 2 trades a day; a rejected or unfilled order frees its place.
   - If the engine is not live, an open page runs the closes itself, fetching every stock from Dhan. On TP2's list that
     takes longer than 30 seconds, so it then mostly shows the picks without sending them.
5. **15:15**: trading-scaler closes whatever is still open. The page does it again at 15:16 if it is open. **Square
   off now** closes everything at once.

## Protecting a trade by hand

Algo Live's orders table and the top of the Order Book page show two prices per trade: **90% at** and **Move stop to**,
the stop that still pays charges and usual slippage (`lib/algoLive/levels.ts`). Nothing moves on its own.

## If something goes wrong

- **The page shows an error at a close**: it tries again every 20 seconds until 4 minutes after the close, but sends orders
  only in the first 30 seconds.
- **"No live model" or "model for another month"**: run the Algo Live model workflow.
- **trading-scaler unreachable**: check pm2 on EC2 (`pm2 logs dhan-trading-bot`). Orders already placed keep their
  stop and target at Dhan.
- **To stop trading at once**: disarm the page. To close everything: Square off now, or close the positions in Dhan.
- **To be certain nothing can trade today**: **Disarm + kill switch**, next to the arm button. It disarms first, then turns
  on Dhan's kill switch through trading-scaler, and shows ON only when Dhan itself reports it. It blocks the whole account
  for the day, hand orders too. Dhan refuses it while a position or pending order is open; the page then says it is
  disarmed but the switch is not on, and the button stays so you can try again after closing.

## Iteration 15 (the wide model), switched on from the page

Algo Live can trade either model; the top card of the page ("Which iteration") switches between them. Iteration 10 (narrow)
stays the default and is unchanged.

**Iteration 15** (`w10_f100_c3_g`, scripts/ml_live_wide.py): F as above, on ₹250–1000 stocks without ETFs, only those
trading ₹100 crore+ a day, at most 3 a day, and the **market gate**: no trades on a day the market's 20-day move (the
median 20-day move of every stock on the day list) is in the top third of its last 250 days. The bar was chosen on ₹10
lakh positions; live it trades the page's **Position a trade** (default ₹1.5 lakh). Standing aside when no bar made money
on the 3 months before is kept.

How it differs on the page:
- **Day list**: about twice as long, 5–15 minutes. When it is done the page shows the market gate. All stocks on it are
  scored and ranked (the model learned its ranks across all of them); only those over ₹100 crore a day can be traded.
- **The closes**: same times. A stock too thin to trade says so under its prediction.
- **Orders**: sized as rupees of stock (qty = position ÷ price), not by risk. ~2.3% stop → ₹1.5 lakh ≈ ₹3,500 risk.

### Each month (wide)
1. **Algo Lab → Run** (outside 08:40–11:15 on weekdays). Its dataset job builds the wide dataset (a few hours); the model
   jobs after it also score the new month as a shadow month.
2. Once the dataset job is done (Algo Lab says "Training the models"), press **Make this month's model** on Algo Live
   (switched to iteration 15) or run GitHub → Actions → **Algo Live model (wide)**. It takes the latest Algo Lab dataset
   (kept 7 days), trains this month's model exactly as the walk-forward did (tests/py/test_ml_live_wide.py proves the bar
   is the same), checks the live engine scores it and works out the gate exactly as Python, and saves it to
   `setups/live/model-wide.json.gz` (every month's kept under `setups/live/models-wide/`).
3. Each wide day list saves the day's market move (`setups/live/market-move.json`), so the gate still has its 250 days
   after the model's data ends. Days traded on the narrow model are missing from it: a few weeks change the bar very little.

### Switching (once, before the first wide day)
1. Make the wide model for the month (above).
2. trading-scaler on EC2 (docs/env.md): `BOT_MAX_PER_DAY=3` and `BOT_MAX_NOTIONAL` about 6% above the position size
   (₹1.5 lakh → `160000`), then restart it. Without this it refuses the third order and anything over ₹75,000.
3. Margin: 3 positions at ₹1.5 lakh need about ₹90,000 at Dhan's 5x.
4. On the page, before 08:45: switch to **Iteration 15 · wide** (it disarms), make the day list, check the gate line, arm.

Switching back works the same way. A switch is refused once a trade was sent that day. The rule we set for going live
(11 Nov 2026): switch on 1 Dec only if iteration 15's November was positive after costs, at ₹1–2 lakh positions; raise the
size only after about 100 real trades average +0.05R or better after costs. The pick itself stood aside in October and
November, so "its November" is what its never-stand-aside twin (`w10_f100_c3_g_ns`) traded in the Algo Lab run made after
30 Nov. Even after a switch the December model can stand aside (its bar is set on Sep–Nov): then it trades nothing.

## Iteration 26 (TP2), switched on from the page

**TP2** (scripts/ml_live_w.py): iteration 10's setup on ₹250–1000 stocks without ETFs (the wide day list), but only the
day's **best 50** may trade, with the **target at 2R** (1 usual daily range; the stop stays ½ of it), first 2 a day, sized by
the page's risk. Algo Lab iterations 24 (the list), 26 (the 2R target) and its 15:09 re-check picked it.

- **The day list** is made as the wide one; when it is done, `makeDailyContext` saves what ranking it needs
  (`setups/live/<date>/daily-context.json.gz`): the Nifty 500's daily closes and NSE's results calendar around today (if NSE
  refuses, no stock counts as reacting to results; the log says so).
- **At 09:25** (the first close: today's open is in) every stock on the list is scored from its daily facts by the list model
  (`lib/algoLive/dailyList.ts`, Python's `daily_facts` worked out the same way: tests/algoLiveDailyList.test.ts on a fixture
  with gaps, a split, a late listing and results; the monthly check on the real data). The ranks are kept in the day's
  state (`dayList`); a stock outside the best 50 is scored but never picked ("not in the day's best 50 (rank N)").
- Everything else (closes, orders, protection, 15:08 square-off) is as iteration 10.

### 2 or 4 a day (TP2)
The TP2 model carries a bar for 2 a day (iteration 26) and one for 4 a day (iteration 28), chosen on the same 3 months with
each cap; the trees are the same. The page's **TP2 trades a day** switch (under the model switch) picks one
(`Settings.tp2Cap`, default 2; `applyCap` / `tradedModel` everywhere the model is traded: the live engine, the page's own
closes, the state shown). It cannot be switched once a trade was sent that day. 4 a day needs trading-scaler's
`BOT_MAX_PER_DAY=4` (Ping warns when it is lower) and capital for 4 positions open together. A TP2 model made before this
has no bars per cap: make it again to switch to 4.

### Each month (TP2) — the same routine as iteration 10
1. **My Setups → Re-run** (after 15:30 on the month's last day). Besides the backtest it now builds TP2's dataset
   (`tp2-daily` and `tp2-dataset` jobs in `setups-backtest.yml`: the daily candles through the S3 copy and the ₹250–1000
   dataset with the 2R column, as Algo Lab iteration 26 built them; about an hour more, alongside the backtest's models).
   They share the backtest's Dhan token through their own copy (`lib/setups/tp2Data.ts`); the run finishes after them.
2. **Make the model** on Algo Live (switched to TP2) or GitHub → Actions → **Algo Live model (TP2)**: it takes the newest
   backtest run's `grid-tp2` + `daily-tp2` (kept 7 days; before the first such run, Algo Lab iteration 26's own files), trains
   both models (the trades and the list), checks the live engine scores both trees and works out the daily facts exactly as
   Python did (scripts/ml-live-check.ts: it fails the run otherwise) and saves `setups/live/model-w.json.gz` (every month's
   kept under `setups/live/models-w/`).

### Switching (once, before the first TP2 day)
1. Make the TP2 model for the month (above).
2. On the page, before 08:45: switch to **Iteration 26 · TP2** (it disarms), make the day list (5–15 minutes), arm.
3. At 09:25 check the "Ranked at …" line under the day list: the best 50 are listed. Nothing trades before it.

## Me vs Algo

The **Me vs Algo** card on My Setups (under Backtest vs live) lists every filled order: what the algo proposed, what you did (journal),
how far it got toward the target while you were in, and what the untouched stop and target would have done. It is read
only and uses data already kept (`lib/algoLive/meVsAlgo.ts`). Vetoed picks are not in it yet.

## Fills and misses (28 Dec 2026)

The entry is immediate-or-cancel at the no-chase price, so it can fill in part or not at all, and Dhan then shows the rest
as cancelled. `lib/algoLive/outcome.ts` says which it was in plain words, on the Orders card, in the day's log (once) and
in Charts' algo panel.
- `OrderRec.filledQty` is what Dhan filled, counted from its **trade list** (its order list had a 2-of-8 fill as filled in
  full on 28 Dec); `qty` stays what was asked for. Use `filledOf(order)` for anything in rupees.
  The journal's `PeakQty` wins when it is smaller.
- It is read back 30 s after each close's orders (again at 90 s if one had no answer), page open or not. **Refresh** on
  the Orders card reads it again the same day.
- Me vs Algo counts a part fill at the shares that filled. **Fills missed**, under it, lists the shares the rule did not
  get and what they would have made (an estimate): whether no-chase saves money or costs it.
- The rule itself, the orders and trading-scaler are unchanged.

## Reviewing an Algo Live trade

"Review this trade" in the journal knows when Algo Live placed the trade (same stock, a short, sent within 10 minutes of
the first fill). It does not grade the entry, stop or target. It explains why the model took the stock and judges only
what you changed, by Me vs Algo's comparison.

The reasons are measured (`lib/algoLive/why.ts`): the engine's own `scoreAt` works out the whole list's facts at that
close again, each fact is swapped for other stocks' values, and the stock is re-scored. That is one Dhan request per
stock, so it is skipped until 11:05 on the trade's own day and saved under `setups/live/<date>/why/` afterwards. It reads
Algo Live's data and writes only that file; it places, changes and cancels nothing.

## No stop: the red screen (21 Dec 2026)

`components/algo/DangerOverlay.tsx` asks trading-scaler every 2 s (action `danger`, from its memory: no Dhan call) for what only he can fix: an open position with no stop, a target that never went in, an order left live on a closed position. A missing stop covers the whole page (beep, tab title) with Add stop / Close at market / Fixed in Dhan: check; it folds for 15 s at most and goes once fixed. Needs trading-scaler with `src/lib/danger.ts` (deploy it first).


## Automation (23 Dec 2026)

The morning steps, arming, Order Book and Live recording and the 16:00 posts run on the server by themselves, each with a switch on this page: see docs/automation.md. The NO STOP warning now has "I added it myself" (dismissed for the day, here and on trading-scaler).
