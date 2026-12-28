/**
 * (28 Dec 2026) Which Dhan token Algo Live's engine uses, when more than one is offered.
 *
 * The server job and every open Algo Live page each hand the engine their token every 30 s. It used to take whichever
 * came last: on 28 Dec two different ones took turns, each change dropped the live feed and its minutes (the 09:35 orders
 * went out 114 s late, every stock fetched from Dhan at the close), and once one of them was dead every later close
 * failed with "Invalid Token" although a good one was offered every 30 s.
 *
 * Now: the token that works stays. Another one is only kept as a spare. The one in use is checked with Dhan (once a
 * minute, and at once when a call says it is refused); refused twice, the spare takes over. A refused token is not taken
 * again for a minute. Nothing here is logged or saved.
 */
export type Verdict = 'ok' | 'bad' | 'unknown';
export const CHECK_EVERY_MS = 60_000;

export class TokenKeeper {
  current: string | null = null;
  private spare: string | null = null;
  private refused = new Map<string, number>();
  private busy: Promise<void> | null = null;
  private checkedAt = 0;
  constructor(private ask: (token: string) => Promise<Verdict>, private onChange: (token: string | null) => void,
    private now: () => number = Date.now, private wait: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms))) {}

  /** a page or the server job offers its token; false: Dhan refused this one, the caller needs a new one */
  offer(token: string): boolean {
    if (!token || token === this.current) return true;
    const at = this.refused.get(token);
    if (at !== undefined && this.now() - at < CHECK_EVERY_MS) return false;
    this.refused.delete(token);
    // nothing to use: taken at once (the check follows), so a start never waits on it
    if (!this.current) { this.use(token); void this.check(true); } else this.spare = token;
    return true;
  }

  /** checks the token in use: at most once a minute, or at once (`force`: a call was refused). Never throws. */
  check(force = false): Promise<void> {
    if (this.busy) return this.busy;
    if (!this.current || (!force && this.now() - this.checkedAt < CHECK_EVERY_MS)) return Promise.resolve();
    this.checkedAt = this.now();
    this.busy = this.run().finally(() => { this.busy = null; });
    return this.busy;
  }

  private async run(): Promise<void> {
    // twice, a second apart: one odd answer must not throw a good token away. No answer at all proves nothing.
    while (this.current) {
      const t = this.current;
      if ((await this.verdict(t)) !== 'bad') return;
      await this.wait(1000);
      if ((await this.verdict(t)) !== 'bad') return;
      this.refused.set(t, this.now());
      const next = this.spare;
      this.spare = null;
      this.use(next); // the spare is checked by the next turn of the loop
    }
  }
  private verdict(t: string): Promise<Verdict> { return this.ask(t).catch(() => 'unknown' as const); }
  private use(t: string | null) { this.current = t; this.onChange(t); }
}
