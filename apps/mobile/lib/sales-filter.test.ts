import { describe, expect, it } from "vitest";
import { periodRange } from "./sales-filter";

const now = new Date(2026, 11, 14); // 14 Dec 2026
describe("periodRange", () => {
  it("matches the web ranges", () => {
    expect(periodRange("all", now)).toEqual({});
    expect(periodRange("month", now)).toEqual({ from: "2026-12-01", to: "2026-12-14" });
    expect(periodRange("last", now)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(periodRange("week", now)).toEqual({ from: "2026-12-08", to: "2026-12-14" });
    expect(periodRange("fy", now)).toEqual({ from: "2026-04-01", to: "2026-12-14" });
    expect(periodRange("lastfy", now)).toEqual({ from: "2025-04-01", to: "2026-03-31" });
    expect(periodRange("quarter", now)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodRange("custom", now, 4, { from: "2026-01-01", to: "" })).toEqual({ from: "2026-01-01", to: undefined });
  });
});
