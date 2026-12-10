/** Today, and any date, as YYYY-MM-DD in the browser's own time zone. (toISOString gives the UTC day, which is yesterday before 5:30 am in India.) */
export const isoLocal = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayIso = (): string => isoLocal(new Date());

export const PERIODS = [["month", "This month"], ["today", "Today"], ["week", "Last 7 days"], ["last", "Last month"], ["fy", "This financial year"]] as const;
/** [from, to] for a period id, as YYYY-MM-DD in the browser's own time zone. */
export function periodRange(id: string): [string, string] {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), D = (yy: number, mm: number, dd: number) => isoLocal(new Date(yy, mm, dd));
  if (id === "today") return [isoLocal(n), isoLocal(n)];
  if (id === "week") return [D(y, m, n.getDate() - 6), isoLocal(n)];
  if (id === "last") return [D(y, m - 1, 1), D(y, m, 0)];
  if (id === "fy") return [D(m >= 3 ? y : y - 1, 3, 1), isoLocal(n)];
  return [D(y, m, 1), isoLocal(n)];
}
