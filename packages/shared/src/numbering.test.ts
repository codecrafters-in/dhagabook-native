import { describe, expect, it } from "vitest";
import { financialYear, formatNumber } from "./numbering";
import { can, MODULES, ACTIONS } from "./permissions";

describe("numbering (S2-AT-06)", () => {
  it("rolls the financial year on 1 April", () => {
    expect(financialYear(new Date("2027-03-31T12:00:00Z"))).toBe("26-27");
    expect(financialYear(new Date("2027-04-01T00:00:00Z"))).toBe("27-28");
    expect(financialYear(new Date("2026-12-07T00:00:00Z"))).toBe("26-27");
  });
  it("supports a calendar-year company", () => { expect(financialYear(new Date("2027-01-15T00:00:00Z"), 1)).toBe("27-27"); });
  it("formats the Odoo-style series", () => {
    expect(formatNumber("FT/{FY}/{####}", 1, "26-27")).toBe("FT/26-27/0001");
    expect(formatNumber("FT/Q/{####}", 12, "26-27")).toBe("FT/Q/0012");
    expect(formatNumber("CHO/{####}", 12345, "26-27")).toBe("CHO/12345");
  });
});

describe("permission matrix", () => {
  it("owner can do everything, unknown roles nothing", () => {
    for (const m of MODULES) for (const a of ACTIONS) { expect(can("owner", m, a)).toBe(true); expect(can("nobody", m, a)).toBe(false); expect(can(null, m, a)).toBe(false); }
  });
  it("staff cannot open settings but can read masters", () => {
    expect(can("staff", "settings", "view")).toBe(false);
    expect(can("staff", "masters", "view")).toBe(true);
    expect(can("staff", "masters", "edit")).toBe(false);
  });
  it("only owner and manager edit masters and settings", () => {
    for (const r of ["salesperson", "accountant", "staff"]) { expect(can(r, "masters", "edit")).toBe(false); expect(can(r, "settings", "edit")).toBe(false); }
    expect(can("manager", "masters", "delete")).toBe(true);
  });
});
