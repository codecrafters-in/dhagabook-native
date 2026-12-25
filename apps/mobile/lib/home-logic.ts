import type { AttendanceGrid, JobWorkRow, PlanRow, PurchaseOrderItem, ShopFloor, TodayRow } from "@dhagabook/shared";
import { isLate } from "./prod-logic";

/** Purchase orders whose goods have not all come. */
export const toReceive = (xs: Pick<PurchaseOrderItem, "status" | "qty" | "receivedQty">[]): number => xs.filter((o) => (o.status === "sent" || o.status === "part_received") && o.receivedQty < o.qty).length;

/** Production in a few figures. */
export function makingNow(plans: PlanRow[], floor: Pick<ShopFloor, "orders">, jobs: JobWorkRow[], today: string) {
  const open = plans.filter((p) => p.status === "planned" || p.status === "in_progress"), out = jobs.filter((j) => j.status === "with_party" || j.status === "part"), planned = open.filter((p) => p.status === "planned").length;
  return {
    planned, making: open.length - planned, late: open.filter((p) => !!p.dueDate && p.dueDate < today).length,
    doing: floor.orders.filter((o) => o.status === "in_progress").length, ready: floor.orders.filter((o) => o.status === "ready").length,
    jobs: out.length, jobsLate: out.filter((j) => isLate(j, today)).length,
  };
}

/** Today's attendance: the mark on the attendance page, else what the punches and approved leave say. */
export function dayCount(grid: Pick<AttendanceGrid, "employees">, board: Pick<TodayRow, "id" | "status">[], today: string) {
  const st = new Map(board.map((b) => [b.id, b.status])), n = { P: 0, A: 0, L: 0, H: 0, W: 0, none: 0 }, day = String(Number(today.slice(8)));
  for (const e of grid.employees) {
    const s = st.get(e.id), m = e.marks[day] || (s === "leave" ? "L" : s && s !== "not_in" ? "P" : "");
    n[(m in n ? m : "none") as keyof typeof n]++;
  }
  return { ...n, all: grid.employees.length };
}
