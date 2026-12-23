import { spawn } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { STATE_DIR } from './app';

/**
 * (23 Dec 2026) Starts the 16:00 Instagram run (scripts/posts.ts) as its own process, so this server's request answers at
 * once (the Lambda waits 2 minutes at most; the run can take 10) and Chromium never shares the app's memory. Its output
 * goes to ~/.tradereye-worker/posts.log. Two at once cannot happen: the script takes a lock.
 */
export function startDailyPosts(): { started: true } {
  mkdirSync(STATE_DIR, { recursive: true });
  const out = openSync(join(STATE_DIR, 'posts.log'), 'a');
  const child = spawn(join(process.cwd(), 'node_modules/.bin/tsx'), ['--env-file=.env.local', 'scripts/posts.ts'], { cwd: process.cwd(), detached: true, stdio: ['ignore', out, out], env: process.env });
  child.unref();
  return { started: true };
}
