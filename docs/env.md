# Environment variables and secrets: where every value lives

**Rule (for people and AI agents):** any change that adds, removes, renames, moves or rotates an environment variable
or secret must update this file in the same change, and its plan must list every place the value has to be set.
A value that lives in two places (see "Shared values") must be changed in both, or something breaks silently.

Vercel hides sensitive values once saved (they cannot be read back). Keep a copy of every secret in a password manager;
if a value is lost, make a new one and set it in every place listed here.

## Where values are set
Since Dec 2026 tradereye runs on its own EC2 machine (docs/hosting.md), not Vercel. The app's variables below are the same;
where this file says "Vercel", the values now live in `~/tradereye/.env.local` on that machine.

| Place | How to change it |
|---|---|
| **tradereye machine** (EC2, `~/tradereye/.env.local`) | SSH in, edit the file, then `pm2 restart tradereye` (`NEXT_PUBLIC_*` need a deploy: `~/deploy.sh`) |
| **Vercel** (tradereye app) | Project → Settings → Environment Variables, then **Redeploy** (values only apply to new deployments) |
| **GitHub Actions secrets** (repo Niskarsh/tradereye) | Settings → Secrets and variables → Actions |
| **Terraform** (`infra/terraform/terraform.tfvars`, local, not committed) | edit, then `terraform apply` (puts it into AWS, e.g. a Lambda's environment) |
| **Trade Assistant machine** (EC2, repo Niskarsh/trading-scaler) | that app's own environment on the machine |
| **Outside services** | Google Cloud console, Meta developer app, Dhan web, GitHub tokens page |

## Shared values (set in more than one place: change all of them together)
| Value | Places |
|---|---|
| `CRON_SECRET` | Vercel `CRON_SECRET` · Terraform `cron_secret` (→ Lambda `tradereye-social-timer` env) |
| `TE_SHARED_SECRET` | Vercel `TE_SHARED_SECRET` · Trade Assistant machine (same name there) |
| AWS key of user `trader-eye-journal-uploader` | Vercel `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` · GitHub secrets `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` |
| Bucket name | Vercel `AWS_S3_BUCKET_NAME` · GitHub secret `S3_BUCKET` · Terraform `bucket` |
| Region | Vercel `AWS_REGION` · GitHub secret `AWS_REGION` · Terraform `region` |
| Dhan client id | Vercel `DHAN_CLIENT_ID` (and `ALLOWED_DHAN_CLIENT_ID`) · GitHub secret `DHAN_CLIENT_ID` · Trade Assistant machine `DHAN_CLIENT_ID` (its auto-login) |
| Dhan PIN | Vercel `DHAN_MPIN` (the TOTP login page) · Trade Assistant machine `DHAN_MPIN` (its 08:45 auto-login). Change both when the PIN changes |
| Instagram timer ARNs | Vercel `SOCIAL_TIMER_LAMBDA_ARN` / `SOCIAL_TIMER_ROLE_ARN` · made by Terraform (`terraform output`) |
| Google OAuth client | Vercel `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` · Google Cloud console (sign-in + YouTube) |
| Instagram app | Vercel `IG_APP_ID` / `IG_APP_SECRET` · Meta developer app |
| `POSTBACK_SECRET` | Vercel `POSTBACK_SECRET` · the postback URL saved at Dhan (`...?s=<value>`) |

## Every variable
Secret = must never be committed, logged or shared. "Read by" lists the code that uses it.

### Vercel (tradereye app)
| Variable | Secret | Read by | What it is / how to rotate |
|---|---|---|---|
| `AUTH_SECRET` | yes | `lib/auth/session.ts`, `lib/auth/ownerSync.ts`, `lib/social/store.ts`, `lib/medium/articles.ts`, google login | signs sessions, **encrypts the saved YouTube/Instagram tokens** (S3 `social/*.enc`) **and the Medium articles and settings** (S3 `medium/**/*.enc`): changing it signs you out, means connecting YouTube and Instagram again, and makes saved Medium drafts and secret terms unreadable (publish or copy them out first) |
| `OWNER_EMAIL`, `OWNER_GOOGLE_ID` | no | `lib/auth/session.ts`, google login/callback | the only Google account allowed in |
| `APP_URL` | no | `lib/auth/google.ts`, `lib/social/oauth.ts`, `proxy.ts`, auth + youtube/instagram callback routes | the site's public address (`https://tradereye.candlesbeforecubicles.com`). Optional on Vercel; **required when self-hosted** (EC2 behind the Cloudflare Tunnel): there Next sees every request as `http://localhost:3000`, so sign-in and connect redirects are built from this |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | secret: yes | `lib/auth/google.ts`, `lib/social/youtube.ts`, auth + youtube routes | Google OAuth client (sign-in and YouTube); rotate in Google Cloud console |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEET_ID` | key: yes | `lib/sheetsApi.ts`, sheets + analytics routes | Google Sheets journal access (service account key from Google Cloud) |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | secret: yes | `lib/book/s3.ts`, `lib/shorts/store.ts`, `lib/social/store.ts`, `lib/social/scheduler.ts`, `app/api/upload` | key of IAM user `trader-eye-journal-uploader` (permissions in `infra/terraform/app-user.tf`). **Also in GitHub secrets.** Rotate: new key in IAM, set in both places, then delete the old key |
| `AWS_REGION`, `AWS_S3_BUCKET_NAME` | no | same files | the bucket (`infra/terraform/s3.tf`). Also in GitHub secrets and `terraform.tfvars` |
| `SOCIAL_TIMER_LAMBDA_ARN`, `SOCIAL_TIMER_ROLE_ARN` | no | `lib/social/scheduler.ts` | the Instagram timer Lambda and the role Scheduler uses (`terraform output`) |
| `CRON_SECRET` | yes | `app/api/social/tick` (checks it) | **also in Terraform `cron_secret`** (the Lambda sends it). Rotate: `openssl rand -hex 32` → Vercel + `terraform.tfvars` → redeploy + `terraform apply` |
| `IG_APP_ID`, `IG_APP_SECRET` | secret: yes | `lib/social/instagram.ts`, instagram routes | Meta app "Tradereye Publisher" |
| `YOUTUBE_CHANNEL_HANDLE`, `IG_USERNAME` | no | `lib/social/youtube.ts`, `lib/social/instagram.ts` | optional: the only channel / account posted to |
| `ANTHROPIC_API_KEY` | yes | `lib/copilot/claude.ts`, `lib/shorts/write.ts`, `lib/medium/write.ts`, copilot / book / study / journal / medium routes | Claude API key (platform.claude.com) |
| `COPILOT_MODEL`, `COPILOT_THINKING`, `COPILOT_DAILY_LIMIT`, `COPILOT_CHAT_LIMIT`, `COPILOT_RISK_INR`, `COPILOT_NIFTY_DIR_PCT`, `COPILOT_EMA_REACH_ATR`, `COPILOT_POC_ROWS`, `COPILOT_USD_INR` | no | `lib/copilot/settings.ts` (+ `lib/shorts/write.ts`, `lib/medium/write.ts`) | co-pilot settings, all optional |
| `GEMINI_API_KEY` | yes | `lib/book/ocr.ts` | order-book OCR; `GEMINI_MODEL` optional |
| `ALLOWED_DHAN_CLIENT_ID` | no | `lib/live/guard.ts`, totp + journal review routes | only Dhan tokens of this client id are accepted |
| `DHAN_CLIENT_ID`, `DHAN_MPIN` | MPIN: yes | `app/api/auth/totp` | make a Dhan token from a TOTP. `DHAN_CLIENT_ID` is also a GitHub secret |
| `POSTBACK_SECRET` | yes | `app/api/live/postback` | Dhan's webhook lock; also in the postback URL saved at Dhan |
| `GH_DISPATCH_TOKEN` | yes | `lib/setups/github.ts` | fine-grained GitHub token (tradereye, Actions read/write) to start backtests; `GH_REPO`, `GH_REF` optional |
| `SETUPS_ALERT_MIN_HIT` | no | setups page / scan / runs routes | optional alert threshold |
| `TRADING_SCALER_URL` | no | `lib/algoLive/scaler.ts`, algo-live state route | address of Trade Assistant |
| `TE_SHARED_SECRET` | yes | `lib/algoLive/scaler.ts` | seals calls to Trade Assistant; **must equal the value on the Trade Assistant machine** |

The server job (`scripts/worker.ts`, pm2 process `tradereye-worker`, 23 Dec 2026) reads the same `.env.local` (it needs
`AUTH_SECRET`, `OWNER_EMAIL`, `OWNER_GOOGLE_ID`, `TRADING_SCALER_URL`, `TE_SHARED_SECRET`, nothing new) and these optional ones:

| Variable | Secret | Read by | What it is |
|---|---|---|---|
| `WORKER_MAX_RSS_MB` | no | `scripts/worker.ts` | memory above which the Order Book recording drops its lowest-ranked untraded stock (default 700) |
| `WORKER_APP_URL` | no | `scripts/worker.ts` | the app it talks to (default `http://127.0.0.1:3000`) |
| `WORKER_STATE_DIR` | no | `scripts/worker.ts` | where it keeps the day's notes (default `~/.tradereye-worker`) |

After changing `.env.local`, also `pm2 restart tradereye-worker`. The Dhan TOTP secret is **not** here: it lives only on the
Trade Assistant machine.

### GitHub Actions secrets (repo Niskarsh/tradereye)
| Secret | Used by | Same value as |
|---|---|---|
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | `setups-backtest.yml`, `algo-live-model.yml`, `shorts-render.yml` | Vercel's AWS key |
| `AWS_REGION` | same | Vercel `AWS_REGION` |
| `S3_BUCKET` | same (passed to jobs as `BUCKET` / `AWS_S3_BUCKET_NAME`) | Vercel `AWS_S3_BUCKET_NAME` |
| `DHAN_CLIENT_ID` | `setups-backtest.yml` | Vercel `DHAN_CLIENT_ID` |
| `DEPLOY_AWS_ACCESS_KEY_ID`, `DEPLOY_AWS_SECRET_ACCESS_KEY` | `deploy.yml` | key of IAM user `tradereye-deployer` (`infra/terraform/tradereye-deploy.tf`): may only run the `tradereye-deploy` document on the tradereye machine. Made with `aws iam create-access-key --user-name tradereye-deployer`; lives only here. Rotate: new key, update both secrets, delete the old key |
| `TRADEREYE_INSTANCE_ID` | `deploy.yml` (not secret, kept out of the public log) | `terraform output tradereye_app_instance_id` |
| `AWS_REGION` | also `deploy.yml` | the region of the tradereye machine (the bucket's) |

Set inside the workflows, not secrets: `RUN_ID` (from the Re-run button), `ML_DIR`, `ML_FROM`, `SETUPS_ONLY`, `BUCKET`.

### Terraform (`infra/terraform/terraform.tfvars`, local only)
| Variable | Secret | Goes to |
|---|---|---|
| `region`, `bucket`, `vercel_iam_user` | no | which region / bucket / IAM user Terraform manages |
| `my_ip_cidr` | no | your own IP (`/32`), the only address allowed to SSH into the tradereye machine (`tradereye-app.tf`) |
| `cron_secret` | yes | env `CRON_SECRET` of Lambda `tradereye-social-timer` (must equal Vercel's) |
| `aws_profile`, `ec2_region`, `medium_collector_rate` | no | optional |

`backend.hcl` (local): the private state bucket. Terraform's own AWS key lives only in `~/.aws/credentials`
(profile `tradereye-tf`), never in Vercel, GitHub or the repo.

### Trade Assistant machine (EC2, trading-scaler's own environment)
Only the values tradereye depends on; the rest are in trading-scaler's `BOT.md`. After a change: `pm2 restart` the app
(or `npm run deploy`).

| Variable | Secret | What it is |
|---|---|---|
| `TE_SHARED_SECRET` | yes | must equal Vercel's (see Shared values) |
| `BOT_MAX_PER_DAY` | no | the most bot orders a day (default 2). Iteration 15 (Algo Live's wide model) takes up to 3: set `3` before switching to it. TP2 at 4 a day (iteration 28, the page's "TP2 trades a day" switch) takes up to 4: set `4` before switching it to 4. A higher value is safe on any model (Algo Live itself never sends more than the model's cap; Ping on Algo Live warns when this is lower than it) |
| `BOT_MAX_NOTIONAL` | no | the biggest position the bot may open, in rupees, checked as qty x stop price (default 75000). The wide model is sized by position (Algo Live page, "Position a trade"): set it about 6% above that size (₹1.5 lakh positions → `160000`). Raise it together with the page's position size |
| `BOT_FROM`, `BOT_TO` | no | the bot's hours (default 09:30-11:05 IST); both models trade 09:35-10:55 |
| `STOP_LIMIT_BUFFER_PCT`, `BOT_ORDERS` | no | Stops (Algo Live's and the Charts page's Add stop) are stop-limits at the exchange. Their limit's gap past the trigger (8 Dec 2026): a quarter of the stock's usual daily range for Algo Live's trades (tradereye sends the range), never under `STOP_LIMIT_BUFFER_PCT` % (default **1**, was 0.5; Dhan's API refuses a stop without a limit price). Algo Live places a plain entry (a LIMIT, immediate-or-cancel, when tradereye sends its no-chase price), then the stop and target once it fills; `BOT_ORDERS=super` goes back to super orders. Needs Node 22+ on the machine (Dhan's order stream); without it, super orders |
| `BACKSTOP_MODE` | no | (8 Dec 2026) the stuck-stop backstop: a stop triggered but not filled, or with the price past its limit, for 2 s means the position is closed at once. `watch` (default: alerts only, acts on nothing), `on`, `off`. Switch to `on` after watch mode and the 1-share test (trading-scaler `scripts/stuck-stop-test.mjs`) |
| `DHAN_CLIENT_ID`, `DHAN_MPIN`, `DHAN_TOTP_SECRET` | PIN and TOTP secret: yes, the most sensitive values here (together they make a Dhan login) | (23 Dec 2026) the 08:45 IST auto-login (trading-scaler `src/lib/autoLogin.ts`). Set only on this machine, never in GitHub, Vercel or the tradereye machine. The TOTP secret is the text under the QR code Dhan shows when TOTP is set up (Dhan web → My Profile → Access DhanHQ APIs). Rotating it: set TOTP up again at Dhan, put the new secret here, scan the new QR code into the phone |
| `TA_STATE_DIR` | no | optional: where the day's token is kept, file mode 600 (default `~/.trade-assistant`) |
| `NTFY_TOPIC` | yes (it is the only lock on the topic) | optional: the backstop's phone alerts through ntfy.sh (the ntfy app subscribes to the same topic name). Make it long and random, e.g. `openssl rand -hex 16`. `NTFY_URL` optional (another ntfy server) |

### Lambda environments (set by Terraform, never by hand)
| Lambda | Variables |
|---|---|
| `tradereye-social-timer` | `TICK_URL` (fixed in `social-timer.tf`), `CRON_SECRET` (from `cron_secret`) |
| `tradereye-medium-collector` | `BUCKET` (from `bucket`) |
