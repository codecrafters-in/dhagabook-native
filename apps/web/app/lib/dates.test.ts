import { afterEach, describe, expect, it, vi } from "vitest";
import { periodRange } from "./dates";

afterEach(() => vi.useRealTimers());
const at = (iso: string) => { vi.useFakeTimers(); vi.setSystemTime(new Date(`${iso}T10:00:00`)); };

describe("report periods follow the company's financial year", () => {
  it("April year: this and last financial year, and the quarter", () => {
    at("2026-12-13");
    expect(periodRange("fy", 4)).toEqual(["2026-04-01", "2026-12-13"]);
    expect(periodRange("lastfy", 4)).toEqual(["2025-04-01", "2026-03-31"]);
    expect(periodRange("quarter", 4)).toEqual(["2026-10-01", "2026-12-31"]);
  });
  it("in February the April year is still the one that began last April", () => {
    at("2027-02-10");
    expect(periodRange("fy", 4)).toEqual(["2026-04-01", "2027-02-10"]);
    expect(periodRange("quarter", 4)).toEqual(["2027-01-01", "2027-03-31"]);
  });
  it("a January year starts in January and its quarters are calendar quarters", () => {
    at("2026-12-13");
    expect(periodRange("fy", 1)).toEqual(["2026-01-01", "2026-12-13"]);
    expect(periodRange("lastfy", 1)).toEqual(["2025-01-01", "2025-12-31"]);
    expect(periodRange("quarter", 1)).toEqual(["2026-10-01", "2026-12-31"]);
  });
  it("a July year puts December in the quarter that began in October", () => {
    at("2026-12-13");
    expect(periodRange("fy", 7)).toEqual(["2026-07-01", "2026-12-13"]);
    expect(periodRange("quarter", 7)).toEqual(["2026-10-01", "2026-12-31"]);
    at("2026-08-02");
    expect(periodRange("quarter", 7)).toEqual(["2026-07-01", "2026-09-30"]);
  });
  it("custom dates are used as typed", () => {
    expect(periodRange("custom", 4, { from: "2026-04-01", to: "2026-06-30" })).toEqual(["2026-04-01", "2026-06-30"]);
  });
});
