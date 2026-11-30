/**
 * Which month a "Make the model" press may train for: this month, or next month once this month's last session is over
 * (after 15:30 IST on the month's last weekday, or a weekend after it). Before that, a model for next month would replace
 * the one trading today. No server imports: the page uses it too.
 */
const IST = 19800_000;

const ym = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, '0')}`;

export function modelMonths(nowMs: number): { current: string; next: string; nextAllowed: boolean } {
  const t = new Date(nowMs + IST);
  const y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate();
  const current = ym(y, m), next = m === 11 ? ym(y + 1, 0) : ym(y, m + 1);
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  let weekdaysLeft = 0; // weekdays after today in this month
  for (let x = d + 1; x <= lastDay; x++) { const w = new Date(Date.UTC(y, m, x)).getUTCDay(); if (w !== 0 && w !== 6) weekdaysLeft++; }
  const w = t.getUTCDay(), weekend = w === 0 || w === 6;
  const afterClose = t.getUTCHours() * 60 + t.getUTCMinutes() >= 15 * 60 + 30;
  return { current, next, nextAllowed: weekdaysLeft === 0 && (weekend || afterClose) };
}
