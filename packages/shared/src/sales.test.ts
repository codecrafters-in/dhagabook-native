import { describe, expect, it } from "vitest";
import { computeTotals, r2, splitAmount, lineTaxable, lineTax } from "./sales";

const rnd = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));

describe("sales totals (S6-AT-01)", () => {
  it("₹10,000 at 5% tax, intra-state: CGST and SGST halves, total 10,500", () => {
    const t = computeTotals([{ qty: 10, rate: 1000, taxPct: 5 }], { book: "gst", intra: true });
    expect(t).toMatchObject({ subtotal: 10000, tax: 500, cgst: 250, sgst: 250, igst: 0, total: 10500, roundOff: 0 });
  });
  it("inter-state uses IGST only", () => {
    expect(computeTotals([{ qty: 1, rate: 999, taxPct: 12 }], { book: "gst", intra: false })).toMatchObject({ igst: 119.88, cgst: 0, sgst: 0, total: 1119, roundOff: 0.12 });
  });
  it("CH has no tax and no rounding", () => {
    expect(computeTotals([{ qty: 3, rate: 33.33, taxPct: 18 }], { book: "ch", intra: true })).toMatchObject({ tax: 0, roundOff: 0, total: 99.99 });
  });
  it("for random carts the total equals the sum of the lines, tax halves add up, and rounding is under 50 paise", () => {
    for (let i = 0; i < 2000; i++) {
      const lines = Array.from({ length: rnd(1, 8) }, () => ({ qty: rnd(1, 50), rate: rnd(1, 99999) / 100, taxPct: [0, 5, 12, 18, 28][rnd(0, 4)]! }));
      for (const intra of [true, false]) {
        const t = computeTotals(lines, { book: "gst", intra });
        expect(t.subtotal).toBe(r2(lines.reduce((a, l) => a + lineTaxable(l), 0)));
        expect(t.tax).toBe(r2(lines.reduce((a, l) => a + lineTax(l, intra), 0)));
        expect(r2(t.cgst + t.sgst + t.igst)).toBe(t.tax);
        expect(Math.abs(t.roundOff)).toBeLessThanOrEqual(0.5);
        expect(Number.isInteger(t.total)).toBe(true);
        expect(r2(t.subtotal + t.tax + t.roundOff)).toBe(t.total);
      }
    }
  });
  it("a 60/40 split of ₹10,000 gives GST 6,000 and CH 4,000, and parts always add back to the whole", () => {
    expect(splitAmount(10000, 40)).toEqual({ gst: 6000, ch: 4000 });
    for (let i = 0; i < 2000; i++) { const a = rnd(1, 9_999_999) / 100, p = rnd(1, 9999) / 100; const s = splitAmount(a, p); expect(r2(s.gst + s.ch)).toBe(r2(a)); }
  });
});
