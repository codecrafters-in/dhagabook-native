import { EWAY_DOC_LABEL, EWAY_TRANS_CODE, gstinProblem, r2, vehicleNoProblem, type EWayAddr, type EWayIssue, type EWayParty, type EWayPartABill } from "@dhagabook/shared";
import { uqc } from "./reports-gst.service";

/** Everything the e-way bill JSON and the pre-generate checks need, already read from the database. The JSON and the checks follow Odoo's l10n_in_ewaybill (see the notes on each function). */
export interface EwayIn {
  userGstin: string;
  billFrom: EWayParty; billTo: EWayParty; shipFrom: EWayAddr; shipTo: EWayAddr; shipFromSet: boolean; shipToSet: boolean; partyId: string;
  doc: { number: string; date: string; status: string; cgst: number; sgst: number; igst: number; roundOff: number };
  lines: { productId?: string; name: string; design: string; hsn: string; unit: string; ucode: string; qty: number; taxable: number; taxPct: number }[];
  f: { docType: "INV" | "BIL"; subType: 1 | 3 | 9; mode: keyof typeof EWAY_TRANS_CODE; vehicleType: "R" | "O"; vehicleNo: string; distanceKm: number; transDocNo: string; transDocDate: string | null; transporterId: string | null; transporter: string; tGstin: string };
}

const dmy = (d: string) => d.split("-").reverse().join("/");
const digits = (v: string) => v.replace(/\D/g, "");
const lines2 = (a: string): [string, string] => { const t = a.trim(); return [t.slice(0, 120), t.slice(120, 240)]; };
const same = (a: EWayAddr, b: EWayAddr) => (["address", "place", "pincode", "state"] as const).every((k) => a[k].trim().toLowerCase() === b[k].trim().toLowerCase());
const addrOf = (p: EWayParty): EWayAddr => ({ address: p.address, place: p.place, pincode: p.pincode, state: p.state });
const sNum = (c: string) => Number(c) || 0;

/** Odoo get_transaction_type: 1 regular, 2 bill to / ship to, 3 bill from / dispatch from, 4 both. */
export const transType = (i: EwayIn) => { const f = !same(i.shipFrom, addrOf(i.billFrom)), t = !same(i.shipTo, addrOf(i.billTo)); return f && t ? 4 : f ? 3 : t ? 2 : 1; };

/**
 * The portal's bulk-upload bill. Keys and values follow Odoo's _prepare_ewaybill_base_json_payload + _transportation_ + _tax_details_:
 * Gstin/TrdName/StateCode come from the bill parties, address/place/pincode from the ship parties, act*StateCode from the ship parties,
 * otherValue is the rounding, totInvValue = taxable + tax + rounding, and Part B keys are left out when empty. An export goes to URP, state 99 / 97, pincode 999999.
 */
export function ewayPartA(i: EwayIn): EWayPartABill {
  const exp = i.f.subType === 3, inter = i.doc.igst > 0;
  const items = i.lines.map((l) => ({
    productName: l.name.slice(0, 100), productDesc: l.design.slice(0, 100), hsnCode: Number(digits(l.hsn)) || 0, quantity: l.qty, qtyUnit: uqc(l.unit, l.ucode), taxableAmount: r2(l.taxable),
    cgstRate: inter ? 0 : r2(l.taxPct / 2), sgstRate: inter ? 0 : r2(l.taxPct / 2), igstRate: inter ? l.taxPct : 0, cessRate: 0,
  }));
  const taxable = r2(items.reduce((a, x) => a + x.taxableAmount, 0));
  const [f1, f2] = lines2(i.shipFrom.address), [t1, t2] = lines2(i.shipTo.address);
  const b: EWayPartABill = {
    userGstin: i.userGstin, supplyType: "O", subSupplyType: i.f.subType, subSupplyDesc: "", docType: i.f.docType, docNo: i.doc.number, docDate: dmy(i.doc.date), transType: transType(i),
    fromGstin: i.billFrom.gstin, fromTrdName: i.billFrom.name, fromAddr1: f1, fromAddr2: f2, fromPlace: i.shipFrom.place.slice(0, 50), fromPincode: sNum(i.shipFrom.pincode), actFromStateCode: sNum(i.shipFrom.state), fromStateCode: sNum(i.billFrom.state),
    toGstin: exp ? "URP" : i.billTo.gstin || "URP", toTrdName: i.billTo.name, toAddr1: t1, toAddr2: t2, toPlace: i.shipTo.place.slice(0, 50), toPincode: exp ? 999999 : sNum(i.shipTo.pincode), actToStateCode: exp ? 97 : sNum(i.shipTo.state), toStateCode: exp ? 99 : sNum(i.billTo.state),
    totalValue: taxable, cgstValue: r2(i.doc.cgst), sgstValue: r2(i.doc.sgst), igstValue: r2(i.doc.igst), cessValue: 0, cessNonAdvolValue: 0, otherValue: r2(i.doc.roundOff),
    totInvValue: r2(taxable + i.doc.cgst + i.doc.sgst + i.doc.igst + i.doc.roundOff),
    transMode: EWAY_TRANS_CODE[i.f.mode], transDistance: String(i.f.distanceKm), itemList: items,
  };
  if (i.f.tGstin) b.transporterId = i.f.tGstin.toUpperCase();
  if (i.f.transporter) b.transporterName = i.f.transporter;
  if (i.f.transDocNo) b.transDocNo = i.f.transDocNo;
  if (i.f.transDocNo && i.f.transDocDate) b.transDocDate = dmy(i.f.transDocDate);
  if (i.f.vehicleNo && (i.f.mode === "road" || i.f.mode === "ship")) { b.vehicleNo = i.f.vehicleNo.replace(/[^A-Z0-9]/gi, "").toUpperCase(); b.vehicleType = i.f.vehicleType; }
  return b;
}

/** Odoo _check_configuration: partners, document number, lines, GST treatment, transporter, document state, pincode. Plus the Part B fields Odoo's form marks as required. */
export function ewayChecks(i: EwayIn): EWayIssue[] {
  const out: EWayIssue[] = [], add = (t: string, href?: string) => out.push({ t, href });
  const exp = i.f.subType === 3, party = `/app/parties/${i.partyId}/edit`;
  const where = (label: string, name: string, a: { pincode: string; state: string }, href?: string) => {
    if (!a.state) add(`${label} ${name}: state is required.`, href);
    if (!/^\d{6}$/.test(a.pincode.trim())) add(`${label} ${name}: pincode is required and should be 6 digits.`, href);
  };
  // _check_partners: each distinct address once (ship addresses only when changed, as they default to the bill address)
  where("Bill from", i.billFrom.name || "(your company)", i.billFrom, "/app/settings/company");
  if (!exp) where("Bill to", i.billTo.name, i.billTo, party);
  if (i.shipFromSet) where("Ship from", "address", i.shipFrom);
  if (i.shipToSet && !exp) where("Ship to", "address", i.shipTo);
  if (!i.userGstin) add("Your company GSTIN is missing.", "/app/settings/company");
  else if (gstinProblem(i.userGstin)) add("Your company GSTIN is not valid.", "/app/settings/company");
  // _check_document_number
  if (!/^.{1,16}$/.test(i.doc.number)) add("Document number should be set and not more than 16 characters.");
  // _check_state
  if (i.doc.status !== "confirmed") add(`An e-way bill cannot be generated for a ${i.doc.status} invoice.`);
  // _check_lines: a goods line must exist, not all services (HSN 99...), HSN 4/6/8 digits
  if (!i.lines.length) add("Ensure that at least one line item includes a product.");
  else if (i.lines.every((l) => digits(l.hsn).startsWith("99"))) add("You need at least one line with goods: every HSN starts with 99, which is a service.", "/app/products");
  for (const l of i.lines) {
    const h = digits(l.hsn);
    if (h.startsWith("99")) continue;
    if (!h) add(`HSN code is not set in item ${l.name}.`, l.productId ? `/app/products/${l.productId}` : "/app/products");
    else if (!/^(\d{4}|\d{6}|\d{8})$/.test(h)) add(`Invalid HSN code (${h}) in item ${l.name}: it has 4, 6 or 8 digits.`, l.productId ? `/app/products/${l.productId}` : "/app/products");
  }
  // _check_gst_treatment: a customer with a GSTIN must have a valid one, otherwise the bill goes as URP
  if (!exp && i.billTo.gstin && gstinProblem(i.billTo.gstin)) add(`${i.billTo.name}: the GSTIN is not valid. Fix it, or clear it to send the bill to an unregistered buyer (URP).`, party);
  // _check_transporter
  if (i.f.transporterId && gstinProblem(i.f.tGstin) && (i.f.mode !== "road" || !i.f.vehicleNo)) add(`Transporter ${i.f.transporter} does not have a valid GST number.`, `/app/parties/${i.f.transporterId}/edit`);
  if ((i.f.mode === "road" || i.f.mode === "ship") && vehicleNoProblem(i.f.vehicleNo)) add("The vehicle number is not valid. Enter it like GJ05AB1234.");
  if (i.f.mode === "ship" && i.f.vehicleNo && i.f.vehicleType === "R") add("Vehicle type cannot be regular when the transportation mode is ship.");
  // _check_pincode
  if (i.shipFrom.pincode.trim() === i.shipTo.pincode.trim() && i.shipFrom.pincode.trim() && !i.f.distanceKm) add("Set a valid distance when the dispatch and delivery pincodes are the same.");
  // Part B fields that Odoo's form requires
  if (i.f.mode === "road") { if (!i.f.vehicleNo && !i.f.transDocNo && !i.f.transporterId) add("Enter a vehicle number, a transporter doc no, or choose a transporter."); }
  else {
    const l = EWAY_DOC_LABEL[i.f.mode];
    if (!i.f.transDocNo) add(`${l[0]!.toUpperCase() + l.slice(1)} is required for ${i.f.mode} transport.`);
    if (!i.f.transDocDate) add(`The ${l} date is required for ${i.f.mode} transport.`);
  }
  return out;
}
