import { describe, expect, it } from "vitest";
import { batches, photoName, withPhoto, activeFilters, stockState, blankProduct, noFilter, parseBigger, productBody, productQuery, variantCount } from "./product-logic";
import { flatten, labelsDocument, paginate, perSheet, defaultShow, type LabelItem } from "./label-logic";

const item: LabelItem = { variantId: "v", name: "Poplin", designNo: "P1", colour: "Red", size: "44", sku: "P1-44-RED", ean13: "8901234567897", price: 120, unit: "m", count: 3 };

describe("product list query", () => {
  it("sends the same params as web", () => {
    expect(productQuery({ ...noFilter, q: "red", price: "500", stock: "low", sort: "name" })).toMatchObject({ q: "red", minPrice: "500", maxPrice: "1000", stock: "low", sort: "name" });
    expect(productQuery(noFilter).sort).toBeUndefined();
    expect(productQuery({ ...noFilter, drafts: true }).archived).toBe("only");
  });
  it("counts active filters", () => { expect(activeFilters({ ...noFilter, stock: "in", sort: "code" })).toBe(2); });
});
describe("stock state", () => {
  it("says out before low", () => { expect([stockState({ stock: 0, lowCount: 1 }), stockState({ stock: 5, lowCount: 1 }), stockState({ stock: 5, lowCount: 0 }), stockState({ stock: -2, lowCount: 0 })]).toEqual(["out", "low", "ok", "out"]); });
});
describe("product body", () => {
  it("parses the bigger unit", () => { expect(parseBigger("1 thaan = 90 m")).toEqual({ name: "thaan", qty: 90 }); expect(parseBigger("")).toBeNull(); expect(parseBigger("nonsense")).toBeUndefined(); });
  it("builds the body and makes a code from the name", () => {
    const b = productBody({ ...blankProduct, name: "Cotton Poplin", wholesale: "1,200", bigger: "1 thaan = 90 m", slabLimit: "2500", slabPct: "18" });
    expect(b).toMatchObject({ designNo: "COTTON-POPLIN", priceWholesale: 1200, biggerUnitName: "thaan", biggerUnitQty: 90, slabLimit: 2500, slabPct: 18, categoryId: null });
    expect(() => productBody({ ...blankProduct, name: "x", bigger: "bad" })).toThrow();
  });
  it("counts variants", () => { expect(variantCount(2, 0)).toBe(2); expect(variantCount(2, 3)).toBe(6); });
});
describe("labels", () => {
  it("lays out sheets and rolls", () => {
    expect(perSheet("A4 sheet, 3 across", "50 x 25 mm")).toBe(33);
    expect(paginate(flatten([item]), "A4 sheet, 3 across", "50 x 25 mm", 3)[0]!.slice(0, 3)).toEqual([null, null, item]);
    expect(paginate(flatten([item]), "Roll, 1 across", "50 x 25 mm", 1)).toHaveLength(3);
  });
  it("makes a document with barcode and QR", () => {
    const o = { mode: "barcode" as const, size: "50 x 25 mm", code: "CODE128" as const, show: defaultShow(), company: "Aura" };
    expect(labelsDocument([item], "A4 sheet, 3 across", 1, o)).toMatch(/<rect/);
    expect(labelsDocument([item], "Roll, 1 across", 1, { ...o, mode: "qr" })).toContain("viewBox");
  });
});
describe("sharing photos", () => {
  it("leaves out products without a photo", () => { expect(withPhoto([{ id: 1, imageUrl: "/img/1" }, { id: 2, imageUrl: null }])).toEqual([{ id: 1, imageUrl: "/img/1" }]); });
  it("makes safe file names that never clash", () => { expect([photoName("AK 10/1", 0), photoName("AK 10/1", 1), photoName("", 2)]).toEqual(["1-AK-10-1.jpg", "2-AK-10-1.jpg", "3-photo.jpg"]); });
  it("splits into groups the server accepts", () => { expect(batches(Array.from({ length: 23 }, (_, i) => i), 10).map((b) => b.length)).toEqual([10, 10, 3]); expect(batches([], 10)).toEqual([]); });
});
