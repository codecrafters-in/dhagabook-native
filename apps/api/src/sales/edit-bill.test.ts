import { describe, expect, it } from "vitest";
import { costAfterEdit, lineChanges } from "./edit-bill";

describe("cost after a purchase bill is corrected", () => {
  const base = { cost: 10, before: 10, after: 10, oldQty: 10, oldRate: 10, newQty: 10, newRate: 12 };
  it("follows the corrected price when only this bill's goods are on hand", () => {
    expect(costAfterEdit(base)).toBe(12);
    expect(costAfterEdit({ ...base, before: 2, after: 2 })).toBe(12); // eight are sold: the two left still cost 12, not more
  });
  it("keeps the older goods at their own cost", () => {
    // 10 at 8 and 10 at 10 average 9; the second bill was really 14
    expect(costAfterEdit({ cost: 9, before: 20, after: 20, oldQty: 10, oldRate: 10, newQty: 10, newRate: 14 })).toBe(11);
    // the item was on the bill by mistake: back to 8
    expect(costAfterEdit({ cost: 9, before: 20, after: 10, oldQty: 10, oldRate: 10, newQty: 0, newRate: 0 })).toBe(8);
  });
  it("takes the new price when nothing is on hand, and leaves the cost when the item is gone too", () => {
    expect(costAfterEdit({ ...base, before: 0, after: 0 })).toBe(12);
    expect(costAfterEdit({ ...base, after: 0, newQty: 0, newRate: 0 })).toBe(10);
  });
});

describe("what changed on the items", () => {
  const name = (id: string) => ({ a: "Pen", b: "Book", c: "Bag", d: "Cup" })[id] ?? id;
  it("names quantity, price, added and removed items", () => {
    expect(lineChanges([{ variantId: "a", qty: 10, rate: 20 }, { variantId: "b", qty: 1, rate: 5 }], [{ variantId: "a", qty: 8, rate: 25 }, { variantId: "c", qty: 2, rate: 1 }], name)).toEqual(["Pen 10 → 8, price Rs 20 → Rs 25", "Book removed (1)", "Bag added (2)"]);
    expect(lineChanges([{ variantId: "a", qty: 1, rate: 1 }], [{ variantId: "a", qty: 1, rate: 1 }], name)).toEqual([]);
  });
  it("is cut short when many items changed", () => {
    const l = (qty: number) => ["a", "b", "c", "d"].map((variantId) => ({ variantId, qty, rate: 1 }));
    expect(lineChanges(l(1), l(2), name)[3]).toBe("1 more item changes");
  });
});
