import type { JobWorkRow, PlanRow, PurchaseOrderItem, SalesDocItem, ShopFloor } from "@dhagabook/shared";
import { isLate } from "./prod-logic";

/** What has to be paid late to vendors. */
export const owedLate = (xs: Pick<SalesDocItem, "outstanding">[]) => ({ n: xs.length, amount: xs.reduce((a, x) => a + x.outstanding, 0) });
/** Purchase orders whose goods have not all come. */
export const toReceive = (xs: Pick<PurchaseOrderItem, "status" | "qty" | "receivedQty">[]): number => xs.filter((o) => (o.status === "sent" || o.status === "part_received") && o.receivedQty < o.qty).length;

/** Production in a few figures, and the open orders with the nearest date first. */
export function makingNow(plans: PlanRow[], floor: Pick<ShopFloor, "orders"> | null, jobs: JobWorkRow[], today: string) {
  const open = plans.filter((p) => p.status === "planned" || p.status === "in_progress"), out = jobs.filter((j) => j.status === "with_party" || j.status === "part");
  return {
    planned: open.filter((p) => p.status === "planned").length, making: open.filter((p) => p.status === "in_progress").length, late: open.filter((p) => !!p.dueDate && p.dueDate < today).length,
    doing: floor?.orders.filter((o) => o.status === "in_progress").length ?? 0, ready: floor?.orders.filter((o) => o.status === "ready").length ?? 0,
    jobs: out.length, jobsLate: out.filter((j) => isLate(j, today)).length,
    next: [...open].sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999")).slice(0, 3),
  };
}
