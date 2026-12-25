import { describe, expect, it } from "vitest";
import type { JobWorkRow, PlanRow, ShopFloor } from "@dhagabook/shared";
import { makingNow, owedLate, toReceive } from "./home-logic";

const plan = (id: string, status: string, dueDate: string | null) => ({ id, status, dueDate }) as PlanRow;
describe("home figures", () => {
  it("adds up late bills and orders still to come", () => {
    expect(owedLate([{ outstanding: 100 }, { outstanding: 50 }])).toEqual({ n: 2, amount: 150 });
    expect(toReceive([{ status: "sent", qty: 5, receivedQty: 0 }, { status: "part_received", qty: 5, receivedQty: 5 }, { status: "draft", qty: 5, receivedQty: 0 }])).toBe(1);
  });
  it("counts open production, nearest date first", () => {
    const m = makingNow([plan("a", "planned", null), plan("b", "in_progress", "2026-12-20"), plan("c", "planned", "2026-12-30"), plan("d", "done", "2026-12-01")],
      { orders: [{ status: "in_progress" }, { status: "ready" }, { status: "ready" }] } as unknown as ShopFloor, [{ status: "part", dueDate: "2026-12-01" }, { status: "received", dueDate: "2026-12-01" }] as JobWorkRow[], "2026-12-25");
    expect(m).toMatchObject({ planned: 2, making: 1, late: 1, doing: 1, ready: 2, jobs: 1, jobsLate: 1 });
    expect(m.next.map((p) => p.id)).toEqual(["b", "c", "a"]);
  });
});
