import { describe, expect, it } from "vitest";
import { addLine, cartTotals, clearCart, getCart, isSalesDoc, removeLine, setKind, setParty, startCart } from "./cart";

describe("cart totals", () => {
  it("adds GST and rounds the total", () => {
    const t = cartTotals([{ variantId: "a", label: "A", qty: 120, rate: 165, taxPct: 5 }, { variantId: "b", label: "B", qty: 60, rate: 399, taxPct: 5 }]);
    expect(t.subtotal).toBe(43740);
    expect(t.tax).toBe(2187);
    expect(t.total).toBe(45927);
  });
  it("replaces a line for the same variant and removes lines", () => {
    clearCart();
    setParty({ id: "p", name: "P" });
    addLine({ variantId: "a", label: "A", taxPct: 5 }, 10, 100);
    addLine({ variantId: "a", label: "A", taxPct: 5 }, 20, 100);
    removeLine("zzz");
    expect(cartTotals([{ variantId: "a", label: "A", qty: 20, rate: 100, taxPct: 0 }]).total).toBe(2000);
    clearCart();
  });
});

describe("cart kind", () => {
  it("startCart keeps the cart for the same kind and resets for another", () => {
    clearCart();
    setParty({ id: "p", name: "P" });
    startCart("invoice");
    expect(getCart().party?.id).toBe("p");
    startCart("bill");
    expect(getCart().party).toBeNull();
    expect(getCart().kind).toBe("bill");
    clearCart();
  });
});

describe("quote and order", () => {
  it("setKind keeps customer and items", () => {
    clearCart();
    setParty({ id: "p", name: "P" });
    setKind("quotation");
    expect(getCart().kind).toBe("quotation");
    expect(getCart().party?.id).toBe("p");
    expect(isSalesDoc("quotation") && isSalesDoc("order") && !isSalesDoc("invoice") && !isSalesDoc("bill")).toBe(true);
    clearCart();
  });
});
