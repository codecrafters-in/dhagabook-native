import { describe, expect, it } from "vitest";
import type { ProductDetail } from "@dhagabook/shared";
import { needsMatrix, setProblem, setSummary, type SetPiece } from "./set-logic";

const prod = { id: "p1", variants: [{ colourId: "red", sizeId: "s", archived: false }, { colourId: "red", sizeId: "m", archived: true }] } as unknown as ProductDetail;
const row = (o: Partial<SetPiece>): SetPiece => ({ key: 1, custom: false, prod: null, text: "", qty: "1", price: "", ...o });

describe("sets", () => {
  it("adds up the price and counts the bundles and pieces", () => {
    const rows = [row({ prod, qty: "2", price: "100" }), row({ custom: true, text: "Lace", price: "10" }), row({})];
    expect(setSummary(rows, "per_colour", "3", 2, 4)).toEqual({ price: 210, bundles: 4, per: 12 });
    expect(setSummary(rows, "per_size", "1", 2, 0)).toEqual({ price: 210, bundles: 2, per: 2 });
    expect(setSummary(rows, "none", "1", 2, 4).bundles).toBe(0);
  });
  it("says what is missing", () => {
    expect(setProblem("", [], [])).toMatch(/name/);
    expect(setProblem("A", [row({ prod })], [])).toMatch(/size/);
    expect(setProblem("A", [row({ custom: true, text: "Lace" })], ["s"])).toMatch(/design/);
    expect(setProblem("A", [row({ prod })], ["s"])).toBeNull();
  });
  it("knows when a design needs more colours or sizes (archived ones do not count)", () => {
    expect(needsMatrix(prod, ["red"], ["s"])).toBe(false);
    expect(needsMatrix(prod, ["red"], ["s", "m"])).toBe(true);
    expect(needsMatrix(prod, [], ["s"])).toBe(true);
  });
});
