/**
 * (28 Dec 2026) First of all, whatever the Instagram switches say: the day's trades are tagged momentum / reversal in the
 * journal (/api/journal/tag-setups), with its own switch and its own memo. 16:30 tries again only what failed.
 *
 * (23 Dec 2026) The 16:00 Instagram run, on the tradereye machine. EventBridge Scheduler (infra/terraform/social-timer.tf,
 * "tradereye-daily-posts": 16:00 and 16:30 IST, Monday to Friday) runs the Lambda tradereye-social-timer, which calls
 * /api/social/tick with { job: "posts" }; that route starts this script and answers at once:
 *   node_modules/.bin/tsx --env-file=.env.local scripts/posts.ts
 *
 * Only on a day with trades: the Posts page in headless Chromium with ?auto=1 (components/posts/PostsTab.tsx): caption by
 * Claude, the post, then every slide as its own story, one by one. What is already up today is never posted again, so the
 * 16:30 run only sends what 16:00 missed (and does nothing when 16:00 worked). Switches: Instagram post / stories on Algo Live.
 */
import { closeSync, openSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { scaler } from '../lib/algoLive/scaler';
import { loadSwitches } from '../lib/automation/switches';
import { AppClient, BASE, POSTS_FILE, readState, STATE_DIR, TAGS_FILE, writeState, type PostsMemo } from '../lib/worker/app';
import { ist, isWeekday } from '../lib/worker/plan';
import { SESSION_COOKIE } from '../lib/auth/session';

const app = new AppClient();
const t = ist();
const say = (m: string) => console.log(`${t.date} ${ist().hhmm} IST  ${m}`);
const LOCK = join(STATE_DIR, 'posts.lock');

function lock(): boolean {
  writeState('.touch', 0);
  try { closeSync(openSync(LOCK, 'wx')); return true; }
  catch {
    try { if (Date.now() - statSync(LOCK).mtimeMs > 30 * 60_000) { unlinkSync(LOCK); closeSync(openSync(LOCK, 'wx')); return true; } } catch { /* another run took it */ }
    return false;
  }
}

/** momentum / reversal in the journal; a failure here never stops the posting */
async function tagSetups(): Promise<void> {
  const prev = readState<PostsMemo>(TAGS_FILE);
  const memo: PostsMemo = prev?.date === t.date ? prev : { date: t.date, done: false, tries: 0, note: '', at: Date.now() };
  if (memo.done || !isWeekday(t)) return;
  const save = (note: string, done: boolean) => { writeState(TAGS_FILE, { ...memo, note, done, at: Date.now() } satisfies PostsMemo); say(`Setup tags: ${note}`); };
  try {
    if (!(await loadSwitches(true)).setupTags) return save('switched off', true);
    memo.tries += 1;
    await app.signIn();
    app.token = (await scaler.token(false).catch(() => ({ token: null }))).token ?? '';
    // the last fills into the sheet first (the Live recording stops at 15:30); a failed read leaves what is there
    await app.json('/api/live/sync', { includeRecent: false }).catch((e) => say(`Setup tags: could not read the last fills (${(e as Error).message})`));
    const r = await app.json<{ summary: string; left: unknown[] }>('/api/journal/tag-setups', { date: t.date });
    save(r.summary, !r.left.length || memo.tries >= 2);
  } catch (e) { save(`failed: ${(e as Error).message}${memo.tries < 2 ? ' (tried again at 16:30)' : ': use the button on that day in My Journal'}`, memo.tries >= 2); }
}

async function run(): Promise<PostsMemo> {
  const prev = readState<PostsMemo>(POSTS_FILE);
  const memo: PostsMemo = prev?.date === t.date ? prev : { date: t.date, done: false, tries: 0, note: '', at: Date.now() };
  const save = (note: string, done: boolean) => { memo.note = note; memo.done = done; memo.at = Date.now(); writeState(POSTS_FILE, memo); say(`Instagram: ${note}`); return memo; };
  if (!isWeekday(t)) return save('not a weekday: nothing', true);
  if (memo.done) { say(`already settled today: ${memo.note}`); return memo; }
  const sw = await loadSwitches(true);
  if (!sw.instaPost && !sw.instaStories) return save('post and stories are switched off', true);

  await app.signIn();
  const tok = await scaler.token(false).catch(() => ({ token: null }));
  app.token = tok.token ?? '';
  // traded today? (Dhan's own orders, through the Live capture's sync)
  let traded: boolean;
  try { traded = (await app.json<{ groups: unknown[] }>('/api/live/sync', { includeRecent: false })).groups.length > 0; }
  catch (e) { if (!app.token) { memo.tries += 1; return save('no Dhan token, so it cannot tell if you traded: nothing posted (post from Socials → Posts)', memo.tries >= 2); } throw e; }
  if (!traded) return save('no trades today: nothing posted', true);

  memo.tries += 1; save(`posting (try ${memo.tries})…`, false);
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  let r: { skipped?: string; posted?: boolean; stories?: string[]; errors: string[] };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
    await ctx.addCookies([{ name: SESSION_COOKIE, value: app.cookie, url: BASE }]);
    await ctx.addInitScript((tk: string) => { try { if (tk) localStorage.setItem('dhanToken', tk); } catch { /* none */ } }, app.token);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/socials/posts?auto=1&post=${sw.instaPost ? 1 : 0}&stories=${sw.instaStories ? 1 : 0}`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForFunction(() => (window as unknown as { __autoPosts?: { done: boolean } }).__autoPosts?.done, null, { timeout: 20 * 60_000, polling: 2000 });
    r = await page.evaluate(() => (window as unknown as { __autoPosts: { skipped?: string; posted?: boolean; stories?: string[]; errors: string[] } }).__autoPosts);
  } finally { await browser.close().catch(() => undefined); }
  const note = r.skipped ?? `${r.posted ? 'posted' : 'post not sent (already up or switched off)'}; stories: ${r.stories?.length ? r.stories.join(', ') : 'none sent'}${r.errors.length ? ` · ${r.errors.join(' · ')}` : ''}`;
  const hard = r.errors.some((e) => !e.startsWith('Claude did not write'));
  save(note, !hard || memo.tries >= 2);
  if (hard && memo.done) await scaler.notify('Instagram not fully posted', `${note}. Open Socials → Posts: it sends only what is missing.`).catch(() => undefined);
  return memo;
}

async function main() {
  if (!lock()) { say('another posting run is going: left to it'); return; }
  try { await tagSetups(); await run(); }
  catch (e) {
    const prev = readState<PostsMemo>(POSTS_FILE);
    const tries = prev?.date === t.date ? prev.tries : 1;
    const done = tries >= 2;
    writeState(POSTS_FILE, { date: t.date, done, tries, note: `failed: ${(e as Error).message}`, at: Date.now() } satisfies PostsMemo);
    say(`Instagram failed: ${(e as Error).message}`);
    if (done) await scaler.notify('Instagram not posted', `${(e as Error).message}. Post from Socials → Posts.`).catch(() => undefined);
  } finally { try { unlinkSync(LOCK); } catch { /* gone */ } }
}
main().then(() => process.exit(0), () => process.exit(1));
