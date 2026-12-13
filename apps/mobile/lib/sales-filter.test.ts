import { describe, expect, it } from "vitest";
import { periodRange, sortDocs } from "./sales-filter";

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

const r = (number: string, partyName: string, total: number, date: string, dueDate: string | null, outstanding: number) => ({ number, partyName, total, date, dueDate, outstanding });
describe("sortDocs", () => {
  const rows = [r("FT/2", "Mehta", 500, "2026-12-02", "2026-12-20", 500), r("FT/10", "Arora", 900, "2026-12-03", "2026-12-10", 0), r("FT/1", "Zaveri", 100, "2026-12-01", "2026-12-05", 100)];
  it("sorts by amount, party, date, number and due date", () => {
    expect(sortDocs(rows, "high").map((x) => x.number)).toEqual(["FT/10", "FT/2", "FT/1"]);
    expect(sortDocs(rows, "low").map((x) => x.number)).toEqual(["FT/1", "FT/2", "FT/10"]);
    expect(sortDocs(rows, "party").map((x) => x.partyName)).toEqual(["Arora", "Mehta", "Zaveri"]);
    expect(sortDocs(rows, "old").map((x) => x.number)).toEqual(["FT/1", "FT/2", "FT/10"]);
    expect(sortDocs(rows, "number").map((x) => x.number)).toEqual(["FT/1", "FT/2", "FT/10"]);
    expect(sortDocs(rows, "due").map((x) => x.number)).toEqual(["FT/1", "FT/2", "FT/10"]);
    expect(sortDocs(rows, "new")).toBe(rows);
  });
});
