# Automation: the market day without a browser (23 Dec 2026)

Everything that needed Algo Live, Order Book, Live and Posts open in Chrome now runs on the tradereye machine by itself:
`scripts/worker.ts`, pm2 process `tradereye-worker`, **08:40–15:30 IST on weekdays only**: a cron line starts it at 08:40
(written as 03:10 UTC, the machine's clock), it saves everything and exits at 15:30 (pm2 does not restart a clean exit;
a crash is restarted), and if a deploy or reboot starts it at any other time it exits at once. The 16:00 Instagram run is
separate: EventBridge (`tradereye-daily-posts`, 16:00 and 16:30 IST Mon–Fri) → Lambda `tradereye-social-timer` →
`/api/social/tick` `{job:"posts"}` → `scripts/posts.ts` on the machine (log: `~/.tradereye-worker/posts.log`). Times are IST, worked out from
UTC + 5:30 (the machine's clock stays UTC). Monday to Friday; NSE holidays are not known, so on one the steps run and find
nothing (no trades, so no posts).

| IST | Step | Switch (Algo Live → Automation switches) |
|---|---|---|
| 08:45 | Trade Assistant logs in to Dhan with the TOTP secret and keeps the day's token (trading-scaler `src/lib/autoLogin.ts`). 3 failed tries: phone alert | Dhan auto-login |
| 08:46 | the job asks Trade Assistant for that token (sealed both ways: the link is plain HTTP). None by 08:52: asks it to log in now. None by 09:02: phone alert | |
| 08:46-15:30 | hands the token to Algo Live's engine every 30 s | |
| 08:50-09:10 | makes Algo Live's day list | |
| 09:12 | arms Algo Live once a day, if trading is on. Disarmed by hand, it stays disarmed | Algo Live trading: off for today only / off until turned on. Every close checks it too (`lib/algoLive/close.ts`): off means nothing is sent, however armed |
| 09:13-15:30 | Live recording: yesterday's logs cleared once a day (never again after a restart), trades into the sheet | Live recording |
| 09:15-15:30 | records the Order Book's saved list | Order Book recording |
| 09:25 | the list becomes TP2's best 50, plus any stock traded today (always kept). Memory above `WORKER_MAX_RSS_MB`: the lowest-ranked untraded stock stops being recorded | Order Book: TP2's best 50 |
| 15:30 | everything saved, the job exits | |
| 16:00 (EventBridge) | the day's trades are tagged momentum / reversal in the journal (`lib/live/setupTag.ts`: today's move from the open to the entry, 10%+ of the usual daily range; with it = momentum, against it = reversal; flat: the bigger swing so far decides, else left blank). Tags already there are never changed. 16:30 tries again what failed. Past days: the button on that day in My Journal | Momentum / reversal tags |
| 16:00 (EventBridge) | a day with trades: headless Chromium opens Socials → Posts with `?auto=1`: caption by Claude (the plain one if Claude fails), the post, then every slide as its own story, one by one. What is already up today is never posted again. No trades: nothing. 16:30: a second run, which only sends what 16:00 missed | | Instagram post · Instagram stories |

The switches live in S3 (`setups/live/automation.json`, `lib/automation/switches.ts`), all on by default; `/api/automation`
reads and changes them and takes the job's status every 15 s. Failures reach the phone through Trade Assistant's ntfy
(`NTFY_TOPIC` there).

**The open pages while the job runs:** Order Book shows the live book (the server's feed) but saves nothing (the job saves);
if the job stops, a red bar offers "Record from this tab". The Live page only shows (it never clears the logs while the job
records). Algo Live's 09:25 send to an Order Book tab is skipped. Opening the pages is optional; they are the backup.

**The NO STOP warning** has "I added it myself": that warning is gone for the rest of the day (here and on Trade Assistant,
so no more phone alerts for it).

**One Dhan login (28 Dec 2026):** signed in with Google, every page uses the server's own Dhan token
(`/api/auth/dhan-token`, `lib/auth/dayToken.ts`, `context/AuthContext.tsx`), asked for again every minute and never handed to a page. If Trade Assistant has none (a weekend, say) a signed-in page makes it log in, at most once in 5
minutes and only with Dhan auto-login on. The Dhan login page is only the backup for when the server has no token. The
server's token cannot be renewed from a page: that would kill the one Algo Live trades with. No page has the token: it sends the word `server` in
its place (`lib/auth/serverToken.ts`) and the server swaps in its own (`lib/live/guard.ts`).

**Live prices come from the server (28 Dec 2026):** no page connects to Dhan. The server job passes on what it receives
(`lib/feed/hub.ts`, on 127.0.0.1:3011) through `/api/feed/stream`; pages read it as if it were Dhan's own socket
(`lib/feed/relaySocket.ts`). The Order Book gets the recorder's packets (no extra connection); Charts on all devices share
one connection, open only while one is used. Trading first: nothing runs when no page is open, packets go out in batches
of 50 ms, and they wait from 1 s before to 3 s after each 09:25-10:55 close. So live prices need the server job: outside
08:40-15:30 IST pages show saved data. With the job down, "Record from this tab" has no feed either.

Dhan sockets, however many devices are open: the job's recorder 1 market feed + 1 depth-20, the engine 1 market feed (until
11:05), Charts 1 shared, and 1 + 1 only for Order Book stocks the recorder does not have. Dhan allows 5 per kind.
Until 28 Dec 2026 the recorder left 2 more connections open for every stock taken off its list (the 09:25 change to the
best 50: dozens), and Dhan drops the oldest above 5: Algo Live's feed (tests/recorderSockets.test.ts).

## Two Dhan tokens at once (28 Dec 2026)

The server job and every open Algo Live page each hand the engine their token every 30 s. When they differ, the one that
works stays (`lib/algoLive/tokenKeeper.ts`): it is checked with Dhan once a minute and at once when a call is refused, and
only then does another take over. Before this they took turns: every change threw the live feed away (28 Dec: the 09:35
orders went out 114 s late) and a dead one stopped every later close ("Invalid Token"). A job whose token is refused tells
Trade Assistant, which checks it and logs in again (trading-scaler `src/lib/tokens.ts`; an older trading-scaler just gives
the same token back). After a feed drop the missing minutes are fetched first, so the next close is not slowed by them;
a close that still had to fetch stocks says how many in the day's log.

## One-time setup
1. Dhan web → My Profile → Access DhanHQ APIs → TOTP: copy the secret (the text under the QR code). Not saved earlier:
   turn TOTP off, set it up again, save the text, scan the new QR code into the phone.
2. Trade Assistant machine: add `DHAN_CLIENT_ID`, `DHAN_MPIN`, `DHAN_TOTP_SECRET` (docs/env.md) and `NTFY_TOPIC` if not
   there; deploy trading-scaler (`git pull && npm ci && npm run deploy`). Outside 09:00-15:30.
3. Then deploy tradereye (merge to main, or `~/deploy.sh`): it installs Chromium, registers `tradereye-worker` and its
   08:40 cron line.
3b. `terraform apply` in infra/terraform (adds the `tradereye-daily-posts` schedule).
   If the deploy prints the Chromium-libraries warning: `sudo npx playwright-core install-deps chromium` once, in ~/tradereye.
4. Check: `crontab -l` shows the `pm2 start tradereye-worker` line; on the next weekday after 08:40, Algo Live → Automation
   switches says "Server job running" (`pm2 logs tradereye-worker --lines 30`).
5. The first market day, keep Algo Live and Order Book open too, as the backup, and watch the job's log on Algo Live.
