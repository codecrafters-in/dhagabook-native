import { describe, expect, it } from "vitest";
import { einvoiceJson, einvoiceProblems, type EinvIn } from "./einvoice-core";

const base: EinvIn = {
  doc: { number: "INV/26-27/0001", date: "2026-12-05", total: 11200, place: "27" },
  seller: { gstin: "27ABCDE1234F1Z5", name: "Aura Textiles", address: "12 Ring Road", city: "Mumbai", pincode: "400003", state: "27" },
  buyer: { gstin: "27AAACB2230M1ZT", name: "Mehta Fabrics", address: "5 Market", city: "Pune", pincode: "411001", state: "27" },
  lines: [{ name: "Cotton 60in", hsn: "5208", unit: "MTR", qty: 100, rate: 100, taxable: 10000, taxPct: 12 }],
};

describe("e-invoice JSON (NIC schema 1.1)", () => {
  it("intra-state splits CGST and SGST and the totals add up to the invoice total", () => {
    const j = einvoiceJson(base);
    expect(j).toMatchObject({ Version: "1.1", TranDtls: { TaxSch: "GST", SupTyp: "B2B" }, DocDtls: { Typ: "INV", No: "INV/26-27/0001", Dt: "05/12/2026" }, SellerDtls: { Gstin: "27ABCDE1234F1Z5", Pin: 400003, Stcd: "27" }, BuyerDtls: { Pos: "27", Stcd: "27", Pin: 411001 } });
    expect(j.ItemList[0]).toMatchObject({ SlNo: "1", IsServc: "N", HsnCd: "5208", Qty: 100, Unit: "MTR", TotAmt: 10000, AssAmt: 10000, GstRt: 12, CgstAmt: 600, SgstAmt: 600, IgstAmt: 0, TotItemVal: 11200 });
    expect(j.ValDtls).toMatchObject({ AssVal: 10000, CgstVal: 600, SgstVal: 600, IgstVal: 0, RndOffAmt: 0, TotInvVal: 11200 });
  });
  it("inter-state uses IGST, a discount shows, and rounding closes the gap to the invoice total", () => {
    const j = einvoiceJson({ ...base, doc: { ...base.doc, total: 5253, place: "24" }, buyer: { ...base.buyer, gstin: "24AAACB2230M1ZT", state: "24" }, lines: [{ name: "Silk", hsn: "5007", unit: "MTR", qty: 10.5, rate: 500, taxable: 5000.4, taxPct: 5 }] });
    expect(j.ItemList[0]).toMatchObject({ Qty: 10.5, TotAmt: 5250, Discount: 249.6, AssAmt: 5000.4, IgstAmt: 250.02, CgstAmt: 0, SgstAmt: 0, TotItemVal: 5250.42 });
    expect(j.ValDtls).toMatchObject({ IgstVal: 250.02, RndOffAmt: 2.58, TotInvVal: 5253 });
    expect(j.BuyerDtls.Stcd).toBe("24");
  });
  it("reports what is missing", () => {
    expect(einvoiceProblems(base)).toEqual([]);
    const p = einvoiceProblems({ ...base, seller: { ...base.seller, gstin: "", pincode: "" }, buyer: { ...base.buyer, gstin: "", pincode: "41" }, lines: [{ ...base.lines[0]!, hsn: "" }] });
    expect(p).toHaveLength(5);
  });
});
