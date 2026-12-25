import { describe, expect, it } from "vitest";
import { financialYear, formatNumber, gstinCheckChar } from "@dhagabook/shared";
import { taxFor, taxWarning } from "./tax-for";
import { B2CL_LIMIT, isB2cl, issuedRows } from "../gst/reports-gst.service";

const g = (b14: string) => b14 + gstinCheckChar(b14);
const SURAT = g("24AABCU9603R1Z"), PUNE = g("27AABCU9603R1Z");

describe("taxFor: one rule for place of supply and tax head", () => {
  it("another state is IGST, the seller's own state is CGST + SGST", () => {
    expect(taxFor({ companyGstin: SURAT, partyState: "08", partyGstin: "" })).toMatchObject({ place: "08", intra: false });
    expect(taxFor({ companyGstin: SURAT, partyState: "24", partyGstin: "" })).toMatchObject({ place: "24", intra: true });
  });
  it("a customer with a GSTIN but no state saved is still taxed by the state in the GSTIN", () => {
    expect(taxFor({ companyGstin: SURAT, partyState: null, partyGstin: PUNE })).toMatchObject({ place: "27", intra: false });
  });
  it("a place typed on the document wins over the customer's state", () => {
    expect(taxFor({ companyGstin: SURAT, partyState: "24", partyGstin: "", stored: "27" })).toMatchObject({ place: "27", intra: false });
  });
  it("a credit note takes the place of the invoice it reverses, never the customer's current state", () => {
    expect(taxFor({ companyGstin: SURAT, partyState: "24", partyGstin: "", parentPlace: "27" })).toMatchObject({ place: "27", intra: false });
    expect(taxFor({ companyGstin: SURAT, partyState: "24", partyGstin: "", parentPlace: null, parentInter: true })).toMatchObject({ intra: false });
  });
  it("warns when a GSTIN of another state is billed CGST + SGST, and the other way round", () => {
    expect(taxWarning(SURAT, PUNE, 309, 0)).toMatch(/another state/);
    expect(taxWarning(SURAT, PUNE, 0, 618)).toBeNull();
    expect(taxWarning(SURAT, g("24AAACT1234A1Z"), 0, 50)).toMatch(/your state/);
    expect(taxWarning("", PUNE, 309, 0)).toBeNull();
  });
});

describe("GSTR-1 helpers", () => {
  const unreg = { kind: "invoice", gstin: "", place: "08", state: null };
  it("an inter-state sale of Rs 4,72,000 to someone without a GSTIN is B2CL; the limit, same-state and GSTIN sales are not", () => {
    expect(isB2cl({ ...unreg, total: 472_000 }, "24")).toBe(true);
    expect(isB2cl({ ...unreg, total: B2CL_LIMIT }, "24")).toBe(false);
    expect(isB2cl({ ...unreg, total: 472_000, place: "24" }, "24")).toBe(false);
    expect(isB2cl({ ...unreg, total: 472_000, gstin: PUNE }, "24")).toBe(false);
    expect(isB2cl({ ...unreg, total: 472_000, kind: "credit_note" }, "24")).toBe(false);
  });
  it("documents issued: first and last come from the NUMBER, not the date, for 70 invoices with two back-dated", () => {
    // listed in date order: the back-dated 0065 and the future-dated 0066 sit at the ends
    const nums = Array.from({ length: 76 }, (_, i) => i + 1).filter((n) => n !== 65 && n !== 66);
    const docs = [65, ...nums.slice(0, 68), 66].map((n) => ({ number: `FT/26-27/${String(n).padStart(4, "0")}`, status: n % 5 === 0 ? "cancelled" : "confirmed" }));
    expect(docs).toHaveLength(70);
    const [row, ...rest] = issuedRows("Invoices for outward supply", docs);
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({ from: "FT/26-27/0001", to: "FT/26-27/0070", total: 70 });
  });
  it("one row per series when the year changes", () => {
    const rows = issuedRows("Invoices", [{ number: "FT/26-27/0009", status: "confirmed" }, { number: "FT/25-26/0200", status: "cancelled" }, { number: "FT/26-27/0010", status: "confirmed" }]);
    expect(rows.map((r) => [r.from, r.to, r.total, r.cancelled])).toEqual([["FT/25-26/0200", "FT/25-26/0200", 1, 1], ["FT/26-27/0009", "FT/26-27/0010", 2, 0]]);
  });
});

describe("invoice number year follows the invoice date", () => {
  const num = (d: string) => formatNumber("FT/{FY}/{####}", 1, financialYear(new Date(`${d}T00:00:00Z`), 4));
  it("1 Apr 2027 is FY 27-28 and 31 Mar 2026 is FY 25-26", () => {
    expect(num("2027-04-01")).toBe("FT/27-28/0001");
    expect(num("2026-03-31")).toBe("FT/25-26/0001");
    expect(num("2026-12-12")).toBe("FT/26-27/0001");
  });
});
