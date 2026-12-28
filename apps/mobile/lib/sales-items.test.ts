import { describe, expect, it } from "vitest";
import type { SalesItem } from "@dhagabook/shared";
import { byColour, groupItems } from "./sales-items";

const it_ = (variantId: string, name: string, designNo: string, colour: string, rate: number) => ({ variantId, name, designNo, colour, size: "", rate }) as SalesItem;

describe("groupItems", () => {
  it("makes one row per product with its variants and the price range", () => {
    const g = groupItems([it_("1", "Poplin", "P-1", "Red", 100), it_("2", "Poplin", "P-1", "Blue", 120), it_("3", "Twill", "T-1", "", 80)]);
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ name: "Poplin", minRate: 100, maxRate: 120 });
    expect(g[0]?.items.map((i) => i.variantId)).toEqual(["1", "2"]);
    expect(g[1]?.items).toHaveLength(1);
  });
});

describe("byColour", () => {
  it("puts the sizes under their colour, in order", () => {
    expect(byColour([{ colour: "Red", n: 1 }, { colour: "Blue", n: 2 }, { colour: "Red", n: 3 }])).toEqual([{ colour: "Red", items: [{ colour: "Red", n: 1 }, { colour: "Red", n: 3 }] }, { colour: "Blue", items: [{ colour: "Blue", n: 2 }] }]);
  });
});
