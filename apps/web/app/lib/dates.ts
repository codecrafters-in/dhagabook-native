/** Today, and any date, as YYYY-MM-DD in the browser's own time zone. (toISOString gives the UTC day, which is yesterday before 5:30 am in India.) */
export const isoLocal = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayIso = (): string => isoLocal(new Date());

export const PERIODS = [["month", "This month"], ["today", "Today"], ["week", "Last 7 days"], ["last", "Last month"], ["quarter", "This quarter"], ["fy", "This financial year"], ["lastfy", "Last financial year"], ["custom", "Pick dates"]] as const;
/**
 * [from, to] for a period id, as YYYY-MM-DD in the browser's own time zone.
 * `fyStart` is the month the company's financial year begins (1 to 12, from Settings; April by default); quarters follow it.
 */
export function periodRange(id: string, fyStart = 4, custom?: { from: string; to: string }): [string, string] {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), D = (yy: number, mm: number, dd: number) => isoLocal(new Date(yy, mm, dd));
  const fm = Math.min(12, Math.max(1, fyStart)) - 1; // 0-based month
  const fyYear = m >= fm ? y : y - 1; // the calendar year the current financial year started in
  if (id === "custom") return [custom?.from || D(y, m, 1), custom?.to || isoLocal(n)];
  if (id === "today") return [isoLocal(n), isoLocal(n)];
  if (id === "week") return [D(y, m, n.getDate() - 6), isoLocal(n)];
  if (id === "last") return [D(y, m - 1, 1), D(y, m, 0)];
  if (id === "quarter") { const since = (m - fm + 12) % 12; const qs = m - (since % 3); return [D(y, qs, 1), D(y, qs + 3, 0)]; }
  if (id === "fy") return [D(fyYear, fm, 1), isoLocal(n)];
  if (id === "lastfy") return [D(fyYear - 1, fm, 1), D(fyYear, fm, 0)];
  return [D(y, m, 1), isoLocal(n)];
}
