import type { JobWorkRow, PlanRow, PurchaseOrderItem, ShopFloor, TodayRow } from "@dhagabook/shared";
import { isLate } from "./prod-logic";

type Po = Pick<PurchaseOrderItem, "status" | "qty" | "receivedQty">;
/** A purchase order whose goods have not all come. */
export const stillToCome = (o: Po): boolean => (o.status === "sent" || o.status === "part_received") && o.receivedQty < o.qty;
export const toReceive = (xs: Po[]): number => xs.filter(stillToCome).length;

/** Bills to pay from today up to seven days on, the soonest first. What is already late is under Overdue. */
export const dueInWeek = <T extends { dueDate: string | null; outstanding: number }>(xs: T[], today: string, end: string): T[] =>
  xs.filter((b) => b.outstanding > 0 && !!b.dueDate && b.dueDate >= today && b.dueDate <= end).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));

/** Production in a few figures. */
export function makingNow(plans: PlanRow[], floor: Pick<ShopFloor, "orders">, jobs: JobWorkRow[], today: string) {
  const open = plans.filter((p) => p.status === "planned" || p.status === "in_progress"), out = jobs.filter((j) => j.status === "with_party" || j.status === "part"), planned = open.filter((p) => p.status === "planned").length;
  return {
    planned, making: open.length - planned, late: open.filter((p) => !!p.dueDate && p.dueDate < today).length,
    doing: floor.orders.filter((o) => o.status === "in_progress").length, ready: floor.orders.filter((o) => o.status === "ready").length,
    jobs: out.length, jobsLate: out.filter((j) => isLate(j, today)).length,
  };
}

type Marked = { id: string; marks: Record<string, string> };
/** One person's day: the mark on the attendance page, else what today's punches and approved leave say, else "". */
export const dayMark = (e: Marked, day: string, status?: string): string => e.marks[String(Number(day.slice(8)))] || (status === "leave" ? "L" : status && status !== "not_in" ? "P" : "");

export function dayCount(grid: { employees: Marked[] }, board: Pick<TodayRow, "id" | "status">[], today: string) {
  const st = new Map(board.map((b) => [b.id, b.status])), n = { P: 0, A: 0, L: 0, H: 0, W: 0, none: 0 };
  for (const e of grid.employees) { const m = dayMark(e, today, st.get(e.id)); n[(m in n ? m : "none") as keyof typeof n]++; }
  return { ...n, all: grid.employees.length };
}
