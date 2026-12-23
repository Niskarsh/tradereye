/**
 * (23 Dec 2026) The server job's clock and list rules (scripts/worker.ts), kept pure so they can be tested.
 *
 * Every time here is IST, worked out from UTC + 5:30: the tradereye machine's clock is UTC and nothing here depends on
 * the machine's time zone.
 */
export const IST_MS = 19_800_000;
const at = (h: number, m: number) => h * 60 + m;

/** IST minutes of the day for each step */
export const T = {
  tokenFrom: at(8, 46),   // Trade Assistant logs in at 08:45
  forceLogin: at(8, 52),  // no token yet: ask Trade Assistant to log in now
  tokenAlarm: at(9, 2),   // still none: phone alert
  listFrom: at(8, 50), listTo: at(9, 10),
  armFrom: at(9, 12), armTo: at(10, 55),
  liveFrom: at(9, 13), liveTo: at(15, 30),
  bookFrom: at(9, 15), bookTo: at(15, 30),
  bestFifty: at(9, 25),
  engineTo: at(15, 30),
  /** the job's own hours: started at 08:40 by cron, exits at 15:30 */
  jobFrom: at(8, 30), jobTo: at(15, 30),
} as const;

export interface Ist { date: string; min: number; weekday: number; hhmm: string }
export function ist(now = Date.now()): Ist {
  const d = new Date(now + IST_MS);
  const min = d.getUTCHours() * 60 + d.getUTCMinutes();
  return { date: d.toISOString().slice(0, 10), min, weekday: d.getUTCDay(), hhmm: d.toISOString().slice(11, 16) };
}
/** Monday to Friday (NSE holidays are not known here: on one, the steps run and find nothing) */
export const isWeekday = (t: Ist) => t.weekday >= 1 && t.weekday <= 5;
export const within = (t: Ist, from: number, to: number) => isWeekday(t) && t.min >= from && t.min < to;
/** the server job runs only now (else it saves, stops and exits) */
export const jobShouldRun = (t: Ist) => within(t, T.jobFrom, T.jobTo);

/** The Order Book list: stocks traded today first (always kept), then the ranked list, no repeats, at most cap */
export function mergeList(traded: string[], ranked: string[], cap = 50): string[] {
  return [...new Set([...traded, ...ranked].map((s) => s.trim().toUpperCase()).filter(Boolean))].slice(0, cap);
}

/** Memory too high: the next stock to stop recording, the lowest-ranked one that was not traded (null: nothing to drop) */
export function nextToShed(list: string[], traded: Set<string>): string | null {
  for (let i = list.length - 1; i >= 0; i--) if (!traded.has(list[i])) return list[i];
  return null;
}

/** What the recorder must add and remove to match the saved list (by security id) */
export function diffList<T extends { securityId: string }>(recording: T[], saved: T[], skip: Set<string> = new Set()): { add: T[]; remove: T[] } {
  const want = saved.filter((w) => !skip.has(w.securityId));
  const have = new Set(recording.map((w) => w.securityId)), keep = new Set(want.map((w) => w.securityId));
  return { add: want.filter((w) => !have.has(w.securityId)), remove: recording.filter((w) => !keep.has(w.securityId)) };
}

/** The job's own memory of the day: survives a restart, so nothing is done twice (logs are never cleared twice) */
export interface DayMemo {
  date: string;
  listMade?: boolean; armed?: boolean; logsCleared?: boolean; bestFifty?: string; tokenAlarm?: boolean;
}
export const freshMemo = (date: string): DayMemo => ({ date });
export const memoFor = (m: DayMemo | null | undefined, date: string): DayMemo => (m?.date === date ? m : freshMemo(date));
