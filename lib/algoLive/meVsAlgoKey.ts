/** Me vs Algo's key for one trade ("date|symbol|time"): shared by the server and the page (no server imports here) */
export const rowKey = (r: { date: string; symbol: string; time: string }) => `${r.date}|${r.symbol}|${r.time}`;
