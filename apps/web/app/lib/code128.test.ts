import { describe, expect, it } from "vitest";
import { CODE128_PATTERNS, code128 } from "./code128";

describe("code128", () => {
  it("every pattern is 11 modules wide (the stop pattern 13)", () => {
    CODE128_PATTERNS.forEach((p, i) => expect([...p].reduce((a, c) => a + Number(c), 0)).toBe(i === 106 ? 13 : 11));
    expect(CODE128_PATTERNS).toHaveLength(107);
  });
  it("checksum of PJJ123C worked by hand: (104 + 48 + 2·42 + 3·42 + 4·17 + 5·18 + 6·19 + 7·35) mod 103 = 55", () => {
    const w = code128("PJJ123C");
    // start B + 7 characters + checksum = 9 symbols of 11 modules, then the stop of 13
    expect(w.reduce((a, b) => a + b, 0)).toBe(11 * 9 + 13);
    expect(w.slice(-13, -7).join("")).toBe(CODE128_PATTERNS[55]);
  });
});
