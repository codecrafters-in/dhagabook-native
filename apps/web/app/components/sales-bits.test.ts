import { describe, expect, it } from "vitest";
import { periodRange } from "../lib/period";

describe("periodRange", () => {
  const d = new Date(2026, 11, 13); // Sunday 13 Dec 2026
  it("this week is Monday to Sunday", () => expect(periodRange("week", d)).toEqual({ from: "2026-12-07", to: "2026-12-13" }));
  it("this quarter follows the financial year", () => {
    expect(periodRange("quarter", d)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodRange("quarter", new Date(2027, 1, 10))).toEqual({ from: "2027-01-01", to: "2027-03-31" });
    expect(periodRange("quarter", new Date(2026, 4, 2))).toEqual({ from: "2026-04-01", to: "2026-06-30" });
  });
  it("custom uses the dates given", () => expect(periodRange("custom", d, { from: "2026-10-01", to: "2026-11-15" })).toEqual({ from: "2026-10-01", to: "2026-11-15" }));
  it("keeps month, last month and year", () => {
    expect(periodRange("month", d)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodRange("year", d)).toEqual({ from: "2026-04-01", to: "2027-03-31" });
  });
});
