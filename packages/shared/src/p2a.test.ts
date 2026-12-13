import { describe, expect, it } from "vitest";
import { computeTotals, lineTax } from "./index";

describe("CGST = SGST on every line", () => {
  it("12% on 2350.43 is two halves of 141.03 inside a state", () => {
    expect(lineTax({ qty: 1, rate: 2350.43, taxPct: 12 }, true)).toBe(282.06);
    expect(lineTax({ qty: 1, rate: 2350.43, taxPct: 12 })).toBe(282.05); // IGST: one amount
    const t = computeTotals([{ qty: 1, rate: 2350.43, taxPct: 12 }, { qty: 1, rate: 100.01, taxPct: 5 }], { book: "gst", intra: true });
    expect(t.cgst).toBe(t.sgst);
    expect(t.tax).toBe(Math.round((t.cgst + t.sgst) * 100) / 100);
    expect(computeTotals([{ qty: 1, rate: 2350.43, taxPct: 12 }], { book: "gst", intra: false }).igst).toBe(282.05);
  });
});
