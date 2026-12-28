import { describe, expect, it } from "vitest";
import type { JobWorkRow, PlanRow, ShopFloor } from "@dhagabook/shared";
import { dayCount, dueInWeek, makingNow, toReceive } from "./home-logic";

const plan = (status: string, dueDate: string | null) => ({ status, dueDate }) as PlanRow;
describe("home figures", () => {
  it("counts orders still to come", () => expect(toReceive([{ status: "sent", qty: 5, receivedQty: 0 }, { status: "part_received", qty: 5, receivedQty: 5 }, { status: "draft", qty: 5, receivedQty: 0 }])).toBe(1));
  it("counts open production", () => expect(makingNow([plan("planned", null), plan("in_progress", "2026-12-20"), plan("planned", "2026-12-30"), plan("done", "2026-12-01")],
    { orders: [{ status: "in_progress" }, { status: "ready" }, { status: "ready" }] } as unknown as ShopFloor, [{ status: "part", dueDate: "2026-12-01" }, { status: "received", dueDate: "2026-12-01" }] as JobWorkRow[], "2026-12-25")).toEqual({ planned: 2, making: 1, late: 1, doing: 1, ready: 2, jobs: 1, jobsLate: 1 }));
  it("counts everyone once for today", () => {
    const e = (id: string, mark?: string) => ({ id, name: id, total: 0, marks: (mark ? { "5": mark } : {}) as Record<string, string> });
    expect(dayCount({ employees: [e("a", "P"), e("b", "A"), e("c"), e("d"), e("e"), e("f", "H"), e("g", "W")] }, [{ id: "a", status: "leave" }, { id: "c", status: "leave" }, { id: "d", status: "working" }, { id: "e", status: "not_in" }], "2026-12-05"))
      .toEqual({ P: 2, A: 1, L: 1, H: 1, W: 1, none: 1, all: 7 });
  });
  it("lists bills to pay within a week, soonest first, without late or paid ones", () => {
    const b = (dueDate: string | null, outstanding = 5) => ({ dueDate, outstanding });
    expect(dueInWeek([b("2026-12-12"), b("2026-12-05"), b("2026-12-04"), b("2026-12-13"), b("2026-12-06", 0), b(null)], "2026-12-05", "2026-12-12").map((x) => x.dueDate)).toEqual(["2026-12-05", "2026-12-12"]);
  });
});
