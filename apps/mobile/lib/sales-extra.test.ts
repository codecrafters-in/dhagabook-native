import { describe, expect, it } from "vitest";
import { addBundles, addLine, cartBundles, clearCart, getCart, patchCart, patchLine, setBundleCount, setKind, setParty } from "./cart";
import { buildDocBody } from "./sales-body";
import { docCalc } from "./sales-calc";

const item = (id: string) => ({ variantId: id, label: id, taxPct: 5 });
const start = () => { clearCart(); setParty({ id: "p", name: "P" }); };

describe("CH book, cess and bundles on a sale", () => {
  it("a CH bill has no tax, cess or charges", () => {
    start(); addLine(item("a"), 2, 100); patchLine("a", { cessPct: 3 }); patchCart({ chBook: true, chPercent: "40", tcsPct: "1", charges: [{ label: "Freight", amount: "50", taxPct: 18 }] });
    expect(buildDocBody(getCart(), "p", "g")).toMatchObject({ book: "ch", chPercent: 0, tcsPct: 0, charges: [], lines: [{ taxPct: 0, cessPct: 0 }] });
    expect(docCalc(getCart().lines, { intra: true, ch: true })).toMatchObject({ total: 200, tax: 0 });
    setKind("order"); patchCart({ chPercent: "40" });
    expect(buildDocBody(getCart(), "p")).toMatchObject({ kind: "order", chPercent: 40, lines: [{ taxPct: 5, cessPct: 3 }] });
  });
  it("a share goes to a second bill without tax", () => {
    const c = docCalc([{ qty: 10, rate: 100, discPct: 0, taxPct: 5 }], { intra: true, chPercent: 40 });
    expect([c.subtotal, c.tax, c.total, c.chTotal, c.discount]).toEqual([600, 30, 630, 400, 0]);
  });
  it("counts cess and sends the SAC of a charge", () => {
    expect(docCalc([{ qty: 1, rate: 100, discPct: 0, taxPct: 5, cessPct: 2 }], { intra: true }).cess).toBe(2);
    start(); addLine(item("a"), 1, 10); patchCart({ charges: [{ label: "Freight", amount: "50", taxPct: 18, sac: "9965" }] });
    expect(buildDocBody(getCart(), "p", "g").charges).toEqual([{ label: "Freight", sac: "9965", amount: 50, taxPct: 18 }]);
  });
  it("a bundle's goods join the lines and go with it", () => {
    start(); addLine(item("a"), 1, 10);
    addBundles({ items: [{ item: { ...item("a"), rate: 9 } as never, qty: 4 }, { item: { ...item("b"), rate: 20 } as never, qty: 2 }], bundles: [{ id: "b1", name: "Pack", count: 2, items: [{ variantId: "a", qty: 2 }, { variantId: "b", qty: 1 }] }] });
    expect(getCart().lines.map((l) => [l.variantId, l.qty, l.rate])).toEqual([["a", 5, 10], ["b", 2, 20]]);
    setBundleCount(0, 1);
    expect(getCart().lines.map((l) => l.qty)).toEqual([3, 1]);
    patchLine("b", { qty: 0 });
    expect(cartBundles(getCart())).toEqual([]);
    clearCart();
  });
});
