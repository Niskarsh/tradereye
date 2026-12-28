/**
 * Dhan's binary feeds, cut into one packet per stock without decoding them (lib/feed/hub.ts passes the raw bytes on; the
 * pages parse them exactly as they did when they came straight from Dhan). Formats: lib/book/feed.ts, lib/chart/feed.ts.
 */
export type FeedKind = 'depth' | 'feed' | 'chart';
export const KINDS: FeedKind[] = ['depth', 'feed', 'chart'];
/** what a page asks for: '<segment code>:<security id>' (index 0, NSE stock 1) */
export const SEG: Record<string, number> = { IDX_I: 0, NSE_EQ: 1 };
export const SEG_NAME: Record<string, string> = { 0: 'IDX_I', 1: 'NSE_EQ' };
export const itemKey = (segment: string, securityId: string) => `${SEG[segment] ?? 1}:${securityId}`;
export const validItem = (s: string) => /^[01]:\d{1,10}$/.test(s);

export interface Packet { item: string; /** a newer one with the same slot replaces it: same stock, same side / type */ slot: string; bytes: Uint8Array }

export function split(kind: FeedKind, buf: ArrayBuffer): Packet[] {
  const dv = new DataView(buf), out: Packet[] = [];
  let off = 0;
  if (kind === 'depth') {
    while (off + 12 <= buf.byteLength) {
      const len = dv.getInt16(off, true), code = dv.getUint8(off + 2);
      const size = Math.min(len >= 12 && off + len <= buf.byteLength ? len : 332, buf.byteLength - off);
      if (code === 41 || code === 51) { const item = `1:${dv.getInt32(off + 4, true)}`; out.push({ item, slot: `${item}:${code}`, bytes: new Uint8Array(buf, off, size) }); }
      off += size;
    }
    return out;
  }
  while (off + 8 <= buf.byteLength) {
    const code = dv.getUint8(off), len = dv.getInt16(off + 1, true);
    const fallback = code === 4 ? 50 : code === 8 ? 162 : code === 2 ? 16 : code === 6 ? 16 : code === 5 ? 12 : 8;
    const size = Math.min(len >= 8 ? len : fallback, buf.byteLength - off);
    if (code === 2 || code === 4 || code === 8) { const item = `${dv.getUint8(off + 3)}:${dv.getInt32(off + 4, true)}`; out.push({ item, slot: `${item}:${code}`, bytes: new Uint8Array(buf, off, size) }); }
    off += size;
  }
  return out;
}
