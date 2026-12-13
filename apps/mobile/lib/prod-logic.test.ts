import { describe, expect, it } from "vitest";
import type { JobWorkRow, PlanRow } from "@dhagabook/shared";
import { blankLine, bomPayload, challanLines, filterJobs, filterPlans, isLate, jobOwed, planMoves } from "./prod-logic";

const plan = (o: Partial<PlanRow>) => ({ id: "1", number: "PP-1", item: "Kurta", status: "planned", ...o }) as PlanRow;
const job = (o: Partial<JobWorkRow>) => ({ id: "1", number: "JW-1", party: "Rang", workType: "Dyeing", status: "with_party", dueDate: null, ...o }) as JobWorkRow;

describe("plans", () => {
  it("open tab shows planned and in progress", () => expect(filterPlans([plan({}), plan({ id: "2", status: "done" }), plan({ id: "3", status: "in_progress" })], "open", "").map((r) => r.id)).toEqual(["1", "3"]));
  it("search by item", () => expect(filterPlans([plan({}), plan({ id: "2", item: "Saree" })], "all", "sar")).toHaveLength(1));
  it("moves", () => { expect(planMoves("planned").map((m) => m.to)).toEqual(["in_progress", "done"]); expect(planMoves("done")[0]?.label).toBe("Reopen"); expect(planMoves("cancelled")).toEqual([]); });
});
describe("job work", () => {
  it("late only when open and past due", () => { expect(isLate(job({ dueDate: "2026-01-01" }), "2026-02-01")).toBe(true); expect(isLate(job({ dueDate: "2026-01-01", status: "received" }), "2026-02-01")).toBe(false); });
  it("filters by tab and party", () => expect(filterJobs([job({}), job({ id: "2", party: "Other", status: "received" })], "with", "", "2026-01-01", "Rang")).toHaveLength(1));
  it("owed adds GST and takes off TDS", () => expect(jobOwed(1000, 5, 1)).toBe(1040));
});
describe("bom and challan payloads", () => {
  it("drops empty components", () => { const p = bomPayload({ name: " A ", outputQty: "2", unit: "pcs", note: "" }, [{ ...blankLine(), component: "Cloth", qty: "3" }, blankLine()], ""); expect(p.lines).toHaveLength(1); expect(p.lines[0]?.rate).toBe(0); expect(p.outputVariantId).toBeNull(); });
  it("challan defaults to the balance and skips zero", () => expect(challanLines([{ id: "a", variantId: "v1", qty: 10, dispatchedQty: 4 }, { id: "b", variantId: "v2", qty: 5, dispatchedQty: 5 }], {}, {})).toEqual([{ variantId: "v1", qty: 6, pieces: "" }]));
});
import { challanText } from "./prod-logic";
describe("challanText", () => it("lists items and dispatch", () => {
  const t = challanText({ number: "CH-1", date: "2026-12-01", partyName: "A", partyAddress: "Surat", partyGstin: "", reason: "Supply", lines: [{ label: "Cloth", qty: 5, unit: "m", pieces: "1,2" }], transporterName: null, lrNo: "", vehicleNo: "" } as never);
  expect(t).toContain("Cloth: 5 m (thaan 1,2)"); expect(t).toContain("Transporter: -");
}));
