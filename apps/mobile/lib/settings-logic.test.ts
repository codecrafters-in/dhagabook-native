import { describe, expect, it } from "vitest";
import { MASTERS, masterBody, masterStart, masterSub, prefixOf } from "./settings-logic";

describe("master forms", () => {
  it("needs a name and a rate for a tax", () => {
    expect(masterBody(MASTERS.taxes, masterStart(MASTERS.taxes))).toEqual({ error: "Enter name." });
    expect(masterBody(MASTERS.taxes, { name: "AUD 5", rate: "150", hsnDefault: "", appliesTo: "Sales only" })).toEqual({ error: "A tax rate is at most 100%." });
  });
  it("builds the web payload", () => {
    expect(masterBody(MASTERS.taxes, { name: "AUD 5", rate: "5", hsnDefault: "", appliesTo: "Sales only" })).toEqual({ body: { name: "AUD 5", rate: 5, hsnDefault: "", appliesTo: "Sales only" } });
    expect(masterBody(MASTERS.terms, { name: "Net 15", days: "15", earlyDiscountPct: "", earlyDiscountDays: "" })).toEqual({ body: { name: "Net 15", days: 15, earlyDiscountPct: 0, earlyDiscountDays: 0 } });
    expect(masterBody(MASTERS.godowns, { name: "AUD G", kind: "shop", city: "", inCharge: "", address: "" })).toMatchObject({ body: { address: null, kind: "shop" } });
  });
  it("starts from a row", () => expect(masterStart(MASTERS.units, { name: "Metre", code: "m" })).toMatchObject({ name: "Metre", code: "m", usedFor: "" }));
  it("describes rows", () => { expect(masterSub("taxes", { rate: 5 }, 2)).toContain("CGST 2.5%"); expect(masterSub("terms", { days: 0 }, 0)).toContain("Same day"); });
  it("prefix", () => expect(prefixOf("FT/{FY}/{####}")).toBe("FT/"));
});
