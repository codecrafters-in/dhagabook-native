import { ymd } from "./ymd";

export type Period = "week" | "month" | "last" | "quarter" | "year" | "all" | "custom";
export const PERIODS: { id: Period; label: string }[] = [{ id: "week", label: "This week" }, { id: "month", label: "This month" }, { id: "last", label: "Last month" }, { id: "quarter", label: "This quarter" }, { id: "year", label: "This financial year" }, { id: "all", label: "All time" }];
/** The same list with a From-To choice, for screens that show the two date boxes. */
export const PERIODS_CUSTOM: { id: Period; label: string }[] = [...PERIODS, { id: "custom", label: "Custom range" }];
export function periodRange(p: Period, now = new Date(), custom?: { from?: string; to?: string }): { from?: string; to?: string } {
  const y = now.getFullYear(), m = now.getMonth();
  if (p === "custom") return { from: custom?.from || undefined, to: custom?.to || undefined };
  if (p === "week") { const back = (now.getDay() + 6) % 7; return { from: ymd(new Date(y, m, now.getDate() - back)), to: ymd(new Date(y, m, now.getDate() - back + 6)) }; } // Monday to Sunday
  if (p === "quarter") { const q0 = m - ((m + 9) % 3); const qs = new Date(y, q0 < 0 ? q0 + 12 : q0, 1); if (q0 < 0) qs.setFullYear(y - 1); return { from: ymd(qs), to: ymd(new Date(qs.getFullYear(), qs.getMonth() + 3, 0)) }; } // financial quarters: Apr-Jun, Jul-Sep, Oct-Dec, Jan-Mar
  if (p === "month") return { from: ymd(new Date(y, m, 1)), to: ymd(new Date(y, m + 1, 0)) };
  if (p === "last") return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
  if (p === "year") { const s = m >= 3 ? y : y - 1; return { from: `${s}-04-01`, to: `${s + 1}-03-31` }; }
  return {};
}

