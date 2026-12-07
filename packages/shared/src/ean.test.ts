import { describe, expect, it } from "vitest";
import { ean13CheckDigit, isValidEan13, makeEan13 } from "./ean";

describe("EAN-13 (S3-TC-02)", () => {
  it("matches known codes", () => {
    expect(ean13CheckDigit("400638133393")).toBe(1); // 4006381333931
    expect(isValidEan13("4006381333931")).toBe(true);
    expect(isValidEan13("4006381333932")).toBe(false);
    expect(isValidEan13("123")).toBe(false);
  });
  it("makes valid, unique in-store codes", () => {
    const seen = new Set<string>();
    for (let n = 1; n <= 5000; n++) { const c = makeEan13(n); expect(isValidEan13(c)).toBe(true); expect(c.startsWith("2")).toBe(true); seen.add(c); }
    expect(seen.size).toBe(5000);
  });
});
