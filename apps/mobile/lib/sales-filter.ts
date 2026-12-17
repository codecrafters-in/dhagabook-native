import type { SalesDocItem } from "@dhagabook/shared";

export const PERIODS = [["all", "All time"], ["month", "This month"], ["today", "Today"], ["week", "Last 7 days"], ["last", "Last month"], ["quarter", "This quarter"], ["fy", "This financial year"], ["lastfy", "Last financial year"], ["custom", "Pick dates"]] as const;
export type Period = (typeof PERIODS)[number][0];

const iso = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** [from, to] for a period, as yyyy-mm-dd (same rules as the web: `fyStart` is the month the financial year begins, April by default). "all" has no range. */
export function periodRange(id: Period, now = new Date(), fyStart = 4, custom?: { from: string; to: string }): { from?: string; to?: string } {
  const y = now.getFullYear(), m = now.getMonth(), D = (yy: number, mm: number, dd: number) => iso(new Date(yy, mm, dd));
  const fm = Math.min(12, Math.max(1, fyStart)) - 1;
  const fyYear = m >= fm ? y : y - 1;
  switch (id) {
    case "all": return {};
    case "custom": return { from: custom?.from || undefined, to: custom?.to || undefined };
    case "today": return { from: iso(now), to: iso(now) };
    case "week": return { from: D(y, m, now.getDate() - 6), to: iso(now) };
    case "last": return { from: D(y, m - 1, 1), to: D(y, m, 0) };
    case "quarter": { const since = (m - fm + 12) % 12; const qs = m - (since % 3); return { from: D(y, qs, 1), to: D(y, qs + 3, 0) }; }
    case "fy": return { from: D(fyYear, fm, 1), to: iso(now) };
    case "lastfy": return { from: D(fyYear - 1, fm, 1), to: D(fyYear, fm, 0) };
    default: return { from: D(y, m, 1), to: iso(now) };
  }
}

/** Status filter on invoices and bills: the same five choices as the web, each a query for the API. */
export const STATUS_FILTERS: { value: string; label: string; q: Record<string, string> }[] = [
  { value: "all", label: "Any status", q: {} },
  { value: "due", label: "Due", q: { pay: "unpaid" } },
  { value: "overdue", label: "Overdue", q: { pay: "overdue" } },
  { value: "part", label: "Part paid", q: { pay: "part" } },
  { value: "paid", label: "Paid", q: { pay: "paid" } },
  { value: "cancelled", label: "Cancelled", q: { status: "cancelled" } },
];

export const SORTS = [["new", "Newest first"], ["old", "Oldest first"], ["high", "Amount, high to low"], ["low", "Amount, low to high"], ["party", "Customer A to Z"], ["due", "Due date, soonest"], ["number", "Number"]] as const;
export type SortKey = (typeof SORTS)[number][0];

/** Re-order the rows already loaded (the API gives newest first). */
export function sortDocs<T extends Pick<SalesDocItem, "date" | "total" | "partyName" | "dueDate" | "number" | "outstanding">>(rows: T[], key: SortKey): T[] {
  if (key === "new") return rows;
  const by: Record<Exclude<SortKey, "new">, (a: T, b: T) => number> = {
    old: (a, b) => a.date.localeCompare(b.date),
    high: (a, b) => b.total - a.total,
    low: (a, b) => a.total - b.total,
    party: (a, b) => a.partyName.localeCompare(b.partyName, "en", { numeric: true }),
    // Unpaid first, soonest due date first; bills with no due date or nothing left to pay go last.
    due: (a, b) => (a.outstanding > 0 ? a.dueDate ?? "9999" : "9999-z").localeCompare(b.outstanding > 0 ? b.dueDate ?? "9999" : "9999-z"),
    number: (a, b) => a.number.localeCompare(b.number, "en", { numeric: true }),
  };
  return [...rows].sort(by[key]);
}
