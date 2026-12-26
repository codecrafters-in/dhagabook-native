import { describe, expect, it } from "vitest";
import { billCalc, billDiscPct, billState, canReturn, daysBetween, debitValue, dueFrom, effDisc, groupItems, poShownStatus, receiveDefaults, sameState, type PLine } from "./purchase-calc";

const line = (o: Partial<PLine> = {}): PLine => ({ variantId: "v", label: "L", designNo: "D", name: "N", colour: "", size: "", sku: "S", unit: "m", qty: 10, rate: 100, taxPct: 5, discPct: 0, cessPct: 0, ...o });

describe("billCalc", () => {
  it("splits GST in the same state", () => { const c = billCalc([line()], { intra: true }); expect(c.subtotal).toBe(1000); expect(c.tax).toBe(50); expect(c.total).toBe(1050); expect(c.byRate).toEqual([{ rate: 5, taxable: 1000, tax: 50 }]); });
  it("applies a bill discount over lines", () => { const c = billCalc([line()], { intra: true, billDisc: 10 }); expect(c.total).toBe(945); });
  it("adds charges with their own GST", () => { const c = billCalc([line()], { intra: false, charges: [{ label: "Freight", amount: 100, taxPct: 18 }] }); expect(c.total).toBe(1050 + 118); });
});
describe("discount", () => {
  it("turns an amount into a percent", () => expect(billDiscPct([line()], "amt", 100)).toBe(10));
  it("keeps a percent", () => expect(billDiscPct([line()], "pct", 5)).toBe(5));
  it("ignores empty", () => expect(billDiscPct([line()], "amt", 0)).toBe(0));
  it("combines line and bill discount", () => expect(effDisc(10, 10)).toBe(19));
});
describe("dates", () => {
  it("counts days", () => { expect(daysBetween("2026-12-01", "2026-12-16")).toBe(15); expect(daysBetween("2026-12-16", "2026-12-01")).toBe(0); });
  it("adds days", () => expect(dueFrom("2026-12-30", 3)).toBe("2027-01-02"));
});
describe("sameState", () => {
  it("unknown supplier state counts as same", () => expect(sameState(null, "24ABCDE1234F1Z5")).toBe(true));
  it("different state is IGST", () => expect(sameState("27", "24ABCDE1234F1Z5")).toBe(false));
});
describe("billState", () => {
  const d = (o: object) => ({ status: "confirmed", paid: 0, outstanding: 100, dueDate: "2026-12-20", ...o });
  it("paid", () => expect(billState(d({ outstanding: 0 }), "2026-12-14").label).toBe("Paid"));
  it("overdue", () => expect(billState(d({ dueDate: "2026-12-01" }), "2026-12-14").label).toBe("Overdue"));
  it("due soon", () => expect(billState(d({}), "2026-12-14").label).toBe("Due soon"));
  it("part paid", () => expect(billState(d({ paid: 10, dueDate: "2027-02-01" }), "2026-12-14").label).toBe("Part paid"));
  it("cancelled", () => expect(billState(d({ status: "cancelled" }), "2026-12-14").label).toBe("Cancelled"));
});
describe("items and orders", () => {
  it("groups variants by product", () => expect(groupItems([{ designNo: "A", name: "x", c: 1 }, { designNo: "A", name: "x", c: 2 }, { designNo: "B", name: "y", c: 3 }]).map((g) => g.variants.length)).toEqual([2, 1]));
  it("defaults receive to the due qty", () => expect(receiveDefaults([{ variantId: "a", qty: 10, receivedQty: 4 }])).toEqual({ a: 6 }));
  it("fully received order is shown received", () => expect(poShownStatus({ status: "sent", lines: [{ qty: 5, receivedQty: 5 }] })).toBe("received"));
  it("part received", () => expect(poShownStatus({ status: "sent", lines: [{ qty: 5, receivedQty: 1 }] })).toBe("part_received"));
});
describe("purchase return", () => {
  const bill = { lines: [{ variantId: "a", qty: 10, taxable: 1000, taxPct: 5 }], credited: { a: 2 } } as never;
  it("values the returned quantity with GST", () => expect(debitValue(bill, { a: 4 })).toBe(420));
  it("limits to what is left", () => expect(canReturn(bill, { variantId: "a", qty: 10 })).toBe(8));
});
