import { r2 } from "@dhagabook/shared";

/** Everything the NIC e-invoice JSON (schema 1.1) needs, already read from the database. */
export interface EinvIn {
  doc: { number: string; date: string; total: number; place: string | null };
  seller: { gstin: string; name: string; address: string; city: string; pincode: string; state: string };
  buyer: { gstin: string; name: string; address: string; city: string; pincode: string; state: string };
  lines: { name: string; hsn: string; unit: string; qty: number; rate: number; taxable: number; taxPct: number }[];
}
const dmy = (d: string) => d.split("-").reverse().join("/");
const digits = (v: string) => v.replace(/\D/g, "");
const pin = (v: string) => Number(digits(v).slice(0, 6)) || 0;
const addr = (a: string) => a.trim().slice(0, 100) || "-";

/**
 * One invoice as the e-invoice portal's bulk-upload JSON (NIC schema 1.1, B2B, regular supply). Item tax is worked out from the taxable value, so
 * every total is the sum of the items; the rounding line makes the invoice value equal the invoice total. Intra-state (buyer state = seller state) splits CGST / SGST, otherwise IGST.
 */
export function einvoiceJson(i: EinvIn) {
  const pos = (i.doc.place && /^\d\d/.test(i.doc.place) ? i.doc.place.slice(0, 2) : i.buyer.state) || i.buyer.gstin.slice(0, 2);
  const inter = i.seller.state !== pos;
  const items = i.lines.map((l, n) => {
    const gross = r2(l.qty * l.rate), ass = r2(l.taxable), half = r2((ass * l.taxPct) / 200), tax = inter ? r2((ass * l.taxPct) / 100) : r2(2 * half); // CGST = SGST on every line
    const cg = inter ? 0 : half, sg = cg, ig = inter ? tax : 0;
    return {
      SlNo: String(n + 1), PrdDesc: l.name.slice(0, 300), IsServc: digits(l.hsn).startsWith("99") ? "Y" : "N", HsnCd: digits(l.hsn), Qty: l.qty, Unit: l.unit, UnitPrice: r2(l.rate), TotAmt: gross, Discount: Math.max(0, r2(gross - ass)),
      AssAmt: ass, GstRt: l.taxPct, IgstAmt: ig, CgstAmt: cg, SgstAmt: sg, CesRt: 0, CesAmt: 0, CesNonAdvlAmt: 0, StateCesRt: 0, StateCesAmt: 0, StateCesNonAdvlAmt: 0, OthChrg: 0, TotItemVal: r2(ass + ig + cg + sg),
    };
  });
  const sum = (k: "AssAmt" | "IgstAmt" | "CgstAmt" | "SgstAmt" | "Discount") => r2(items.reduce((a, x) => a + x[k], 0));
  const itemTotal = r2(items.reduce((a, x) => a + x.TotItemVal, 0));
  return {
    Version: "1.1",
    TranDtls: { TaxSch: "GST", SupTyp: "B2B", RegRev: "N", IgstOnIntra: "N" },
    DocDtls: { Typ: "INV", No: i.doc.number, Dt: dmy(i.doc.date) },
    SellerDtls: { Gstin: i.seller.gstin, LglNm: i.seller.name, Addr1: addr(i.seller.address), Loc: i.seller.city || "-", Pin: pin(i.seller.pincode), Stcd: i.seller.state },
    BuyerDtls: { Gstin: i.buyer.gstin, LglNm: i.buyer.name, Pos: pos, Addr1: addr(i.buyer.address), Loc: i.buyer.city || "-", Pin: pin(i.buyer.pincode), Stcd: i.buyer.gstin.slice(0, 2) || i.buyer.state },
    ItemList: items,
    ValDtls: { AssVal: sum("AssAmt"), CgstVal: sum("CgstAmt"), SgstVal: sum("SgstAmt"), IgstVal: sum("IgstAmt"), CesVal: 0, StCesVal: 0, Discount: 0, OthChrg: 0, RndOffAmt: r2(i.doc.total - itemTotal), TotInvVal: r2(i.doc.total) },
  };
}

/** What stops an invoice going into the e-invoice file. */
export function einvoiceProblems(i: EinvIn): string[] {
  const out: string[] = [];
  if (!i.seller.gstin) out.push("Your company GSTIN is missing (Settings > Company).");
  if (!/^\d{6}$/.test(i.seller.pincode.trim())) out.push("Your company pincode should be 6 digits (Settings > Company).");
  if (!i.buyer.gstin) out.push(`${i.buyer.name} has no GSTIN.`);
  if (!/^\d{6}$/.test(i.buyer.pincode.trim())) out.push(`${i.buyer.name}: pincode should be 6 digits.`);
  if (!i.lines.length) out.push("The invoice has no items.");
  for (const l of i.lines) if (!/^(\d{4}|\d{6}|\d{8})$/.test(digits(l.hsn))) out.push(`Item ${l.name}: the HSN code should have 4, 6 or 8 digits.`);
  return out;
}
