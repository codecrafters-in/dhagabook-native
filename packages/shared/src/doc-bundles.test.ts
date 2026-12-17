import { describe, expect, it } from "vitest";
import { fitBundles, paperRows, type DocBundle } from "./doc-bundles";

const A = "a", B = "b", set = (count: number): DocBundle => ({ id: "x", name: "111", count, items: [{ variantId: A, qty: 2 }, { variantId: B, qty: 1 }] });
const line = (variantId: string, qty: number, rate: number, taxPct = 5) => ({ id: `l${variantId}`, variantId, qty, rate, discPct: 0, taxPct, taxable: Math.round(qty * rate * 100) / 100, hsn: "6204", unit: "pc" });

describe("bundles on a document", () => {
  it("shows a bundle as one row and nothing else", () => {
    const rows = paperRows([line(A, 4, 100), line(B, 2, 100)], [set(2)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ bundle: { name: "111", count: 2 }, qty: 6, rate: 100, taxable: 600, tax: "5", hsn: "6204", unit: "pc" });
  });
  it("keeps loose pieces of the same size on their own row, and the amounts still add up", () => {
    const lines = [line(A, 7, 33.33), line(B, 2, 10.01, 12)], rows = paperRows(lines, [set(2)]);
    expect(rows.map((r) => r.qty)).toEqual([6, 3]);
    expect(rows[0]!.tax).toBe("5 / 12");
    expect(rows.reduce((a, r) => a + r.taxable, 0)).toBeCloseTo(lines.reduce((a, l) => a + l.taxable, 0), 2);
  });
  it("lowers or drops a bundle whose goods are not all there", () => {
    expect(fitBundles([set(3)], [line(A, 5, 1), line(B, 3, 1)])[0]!.count).toBe(2);
    expect(fitBundles([set(1)], [line(A, 1, 1), line(B, 3, 1)])).toEqual([]);
    expect(fitBundles([set(2), set(2)], [line(A, 6, 1), line(B, 3, 1)]).map((b) => b.count)).toEqual([2, 1]);
  });
  it("keeps every line when one item stands on two lines", () => {
    const two = [line(A, 3, 10), { ...line(A, 4, 20), id: "l2" }, line(B, 2, 5)];
    expect(paperRows(two)).toHaveLength(3);
    const rows = paperRows(two, [set(2)]);
    expect(rows.map((r) => r.qty)).toEqual([6, 3]);
    expect(rows.reduce((a, r) => a + r.taxable, 0)).toBe(120);
  });
  it("leaves a document without bundles exactly as it was", () => { expect(paperRows([line(A, 4, 100)], undefined)).toHaveLength(1); });
});
