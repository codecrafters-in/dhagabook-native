import { describe, expect, it } from "vitest";
import { cnBody, cnMissing, leftToReturn, returnValue, sortCn } from "./cn-logic";

const lines = [{ variantId: "a", qty: 10, taxable: 1000, tax: 50 }, { variantId: "b", qty: 4, taxable: 400, tax: 20 }];
describe("credit note logic", () => {
  it("leaves what is not yet returned", () => { expect(leftToReturn(10, 3.5)).toBe(6.5); expect(leftToReturn(2, 5)).toBe(0); });
  it("values returned quantities with tax", () => { expect(returnValue(lines, { a: 2, b: 0 })).toEqual({ value: 200, tax: 10, total: 210, picked: true }); expect(returnValue(lines, {}).picked).toBe(false); });
  it("asks for the right thing", () => {
    expect(cnMissing("return", { picked: false, amount: "", reason: "" })).toMatch(/came back/);
    expect(cnMissing("return", { picked: true, amount: "", reason: "ab" })).toMatch(/reason/);
    expect(cnMissing("discount", { picked: false, amount: "0", reason: "good" })).toMatch(/amount/);
    expect(cnMissing("discount", { picked: false, amount: "50", reason: "good" })).toBe("");
  });
  it("builds the bodies like web", () => {
    expect(cnBody("return", { reason: " Fade ", amount: "", back: { a: 2, b: 0 }, restock: false, godownId: "g" })).toEqual({ path: "credit-note", body: { reason: "Fade", godownId: null, lines: [{ variantId: "a", qty: 2 }] } });
    expect(cnBody("debit", { reason: "x1y", amount: "50", back: {}, restock: true, godownId: "g" })).toEqual({ path: "value-note", body: { type: "debit", amount: 50, reason: "x1y" } });
  });
  it("sorts", () => { const xs = [{ date: "2026-01-02", total: 5 }, { date: "2026-01-01", total: 9 }]; expect(sortCn(xs, "old")[0]?.total).toBe(9); expect(sortCn(xs, "high")[0]?.total).toBe(9); expect(sortCn(xs, "new")[0]?.total).toBe(5); });
});
