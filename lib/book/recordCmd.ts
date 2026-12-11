/**
 * "Record in Order Book" (the Algo Live page → the Order Book page), safe to import in the browser.
 *
 * An open Order Book tab says it is there every 2 s on this channel; Algo Live then sends it the list to record (it replaces
 * the whole list, yesterday's included, and starts recording if it was not) and gets an answer. With no Order Book tab open,
 * Algo Live opens one at `/order-book?record=SYM1,SYM2,...`, which does the same once it has loaded.
 */
export const RECORD_CHANNEL = 'tradereye-orderbook-cmd';
export const RECORD_PARAM = 'record';
export type RecordMsg =
  | { type: 'here'; tab: string; at: number; recording: boolean; stocks?: number }
  /** to one tab only (the recording one if any): two open Order Book tabs must not both act */
  | { type: 'record'; id: string; to: string; symbols: string[] }
  | { type: 'ack'; id: string; ok: boolean; message: string };

/** a symbol list from a comma / space separated string (upper case, no blanks or repeats) */
export const parseSymbols = (s: string): string[] => [...new Set(s.split(/[\s,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))];
export const recordUrl = (symbols: string[]) => `/order-book?${RECORD_PARAM}=${encodeURIComponent(symbols.join(','))}`;

/** the tab to send to: the one recording, else the one heard from last (tabs heard within the last 5 s) */
export function pickTab(heard: Map<string, { at: number; recording: boolean }>, now: number): string | null {
  const live = [...heard].filter(([, h]) => now - h.at < 5000);
  if (!live.length) return null;
  const rec = live.filter(([, h]) => h.recording);
  return (rec.length ? rec : live).sort((a, b) => b[1].at - a[1].at)[0][0];
}

/**
 * "Start live recording" (the Algo Live page → the Live page, which captures your trades into the sheet): the same idea on
 * its own channel. A Live tab that is already running is never touched (Algo Live just says so); one that is not empties
 * yesterday's logs (order-state, order-events, live-trades) and starts the session. With no Live tab open, Algo Live opens
 * `/live?start=1`, which does the same once it has loaded.
 */
export const LIVE_CHANNEL = 'tradereye-live-cmd';
export const LIVE_PARAM = 'start';
export const LIVE_URL = `/live?${LIVE_PARAM}=1`;
export type LiveMsg =
  | { type: 'here'; tab: string; at: number; running: boolean }
  | { type: 'start'; id: string; to: string }
  | { type: 'ack'; id: string; ok: boolean; message: string };
