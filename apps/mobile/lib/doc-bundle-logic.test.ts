import { describe, expect, it } from "vitest";
import type { BundleInfo, SalesItem } from "@dhagabook/shared";
import { billRows, expandBundles, mergeBundles, moveBundle, shared } from "./doc-bundle-logic";

const b = { id: "b1", name: "Red pack", items: [{ productId: "p", piece: "Kurti", sizeId: "s", size: "S", colourId: "red", colour: "Red", qty: 2, price: 0 }, { productId: "p", piece: "Kurti", sizeId: "m", size: "M", colourId: "red", colour: "Red", qty: 1, price: 0 }] } as unknown as BundleInfo;
const src = (ids: string[]) => new Map([["p", { p: { variants: [{ id: "v1", sizeId: "s", colourId: "red" }, { id: "v2", sizeId: "m", colourId: "red" }] } as never, items: ids.map((variantId) => ({ variantId }) as SalesItem) }]]);

describe("bundles on a bill", () => {
  it("puts every size on the bill, times the count", () => {
    const r = expandBundles([{ b, n: 3 }], src(["v1", "v2"]));
    expect(r.items.map((x) => [x.item.variantId, x.qty])).toEqual([["v1", 6], ["v2", 3]]);
    expect(r.bundles).toEqual([{ id: "b1", name: "Red pack", count: 3, items: [{ variantId: "v1", qty: 2 }, { variantId: "v2", qty: 1 }] }]);
  });
  it("refuses a bundle with a part that is not for sale", () => { expect(() => expandBundles([{ b, n: 1 }], src(["v1"]))).toThrow(/not for sale/); });
  it("raises the count of the same bundle and moves the lines with it", () => {
    const [one] = expandBundles([{ b, n: 1 }], src(["v1", "v2"])).bundles;
    expect(mergeBundles([one!], [one!])[0]!.count).toBe(2);
    const lines = [{ variantId: "v1", qty: 5 }, { variantId: "v2", qty: 1 }, { variantId: "x", qty: 4 }];
    expect(moveBundle(lines, one!, 2)).toEqual([{ variantId: "v1", qty: 7 }, { variantId: "v2", qty: 2 }, { variantId: "x", qty: 4 }]);
    expect(moveBundle(lines, one!, 0)).toEqual([{ variantId: "v1", qty: 3 }, { variantId: "x", qty: 4 }]);
  });
});

describe("rows of a bill", () => {
  const pack = { id: "b1", name: "Red pack", count: 2, items: [{ variantId: "v1", qty: 2 }, { variantId: "v2", qty: 1 }] };
  it("shows a bundle once and hides its sizes", () => {
    const r = billRows([{ variantId: "v1", qty: 4 }, { variantId: "v2", qty: 2 }], [pack]);
    expect(r.packs).toMatchObject([{ per: 3, parts: [{ variantId: "v1", qty: 4 }, { variantId: "v2", qty: 2 }] }]);
    expect(r.loose).toEqual([]);
  });
  it("shows only the loose pieces of an item that is also in a bundle", () => {
    expect(billRows([{ variantId: "v1", qty: 7 }, { variantId: "v2", qty: 2 }, { variantId: "v3", qty: 0 }], [pack]).loose).toEqual([{ line: { variantId: "v1", qty: 3 }, inside: 4 }, { line: { variantId: "v3", qty: 0 }, inside: 0 }]);
  });
  it("knows when a value is the same for all", () => { expect([shared([{ r: 5 }, { r: 5 }], (x) => x.r), shared([{ r: 5 }, { r: 6 }], (x) => x.r)]).toEqual([5, null]); });
});
