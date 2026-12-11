import { describe, expect, it } from "vitest";
import { gstinCheckChar } from "@dhagabook/shared";
import { ewayChecks, ewayPartA, transType, type EwayIn } from "./eway-core";

const g = (b14: string) => b14 + gstinCheckChar(b14);
const SELLER = g("27AABCU9603R1Z"), BUYER = g("27AAACL1234A1Z"), OUT = g("24AAACG1234A1Z"), TRANS = g("24AAACT1234A1Z");
const seller = { name: "Aura Textiles", gstin: SELLER, address: "12 Ring Road", place: "Mumbai", pincode: "400003", state: "27" };
const buyer = { name: "Local Buyer", gstin: BUYER, address: "5 Market Road", place: "Pune", pincode: "411001", state: "27" };
const mk = (o: Partial<EwayIn> = {}, f: Partial<EwayIn["f"]> = {}, doc: Partial<EwayIn["doc"]> = {}): EwayIn => ({
  userGstin: SELLER, billFrom: seller, billTo: buyer,
  shipFrom: { address: seller.address, place: seller.place, pincode: seller.pincode, state: "27" }, shipTo: { address: buyer.address, place: buyer.place, pincode: buyer.pincode, state: "27" },
  shipFromSet: false, shipToSet: false, partyId: "p1",
  doc: { number: "INV-0001", date: "2026-12-05", status: "confirmed", cgst: 600, sgst: 600, igst: 0, roundOff: 0, ...doc },
  lines: [{ name: "Cotton cloth", design: "D-1", hsn: "5208", unit: "Meter", ucode: "", qty: 10, taxable: 10000, taxPct: 12 }],
  f: { docType: "INV", subType: 1, mode: "road", vehicleType: "R", vehicleNo: "GJ05AB4412", distanceKm: 120, transDocNo: "", transDocDate: null, transporterId: null, transporter: "", tGstin: "", ...f },
  ...o,
});
const texts = (i: EwayIn) => ewayChecks(i).map((x) => x.t);

// Expected values are what Odoo's l10n_in_ewaybill gives for the same invoice, derived from models/l10n_in_ewaybill.py.
describe("Part A JSON vs Odoo _ewaybill_generate_direct_json", () => {
  it("intra-state: _prepare_ewaybill_tax_details_json_payload (taxes by code) and base payload", () => {
    // Odoo: totalValue = base_amount 10000, cgstValue = 600, sgstValue = 600, igstValue 0, cess 0, otherValue = other_amount 0 + rounding 0, totInvValue = 10000 + 1200 + 0
    const b = ewayPartA(mk());
    expect(b).toMatchObject({ supplyType: "O", subSupplyType: 1, docType: "INV", docNo: "INV-0001", docDate: "05/12/2026", transType: 1,
      fromGstin: SELLER, fromTrdName: "Aura Textiles", fromAddr1: "12 Ring Road", fromPlace: "Mumbai", fromPincode: 400003, fromStateCode: 27, actFromStateCode: 27,
      toGstin: BUYER, toTrdName: "Local Buyer", toAddr1: "5 Market Road", toPlace: "Pune", toPincode: 411001, toStateCode: 27, actToStateCode: 27,
      totalValue: 10000, cgstValue: 600, sgstValue: 600, igstValue: 0, cessValue: 0, cessNonAdvolValue: 0, otherValue: 0, totInvValue: 11200, transMode: 1, transDistance: "120", vehicleNo: "GJ05AB4412", vehicleType: "R" });
    // _get_l10n_in_ewaybill_line_details: hsnCode digits, quantity, taxableAmount, cgstRate = 6, sgstRate = 6
    expect(b.itemList).toEqual([{ productName: "Cotton cloth", productDesc: "D-1", hsnCode: 5208, quantity: 10, qtyUnit: "MTR", taxableAmount: 10000, cgstRate: 6, sgstRate: 6, igstRate: 0, cessRate: 0 }]);
  });
  it("inter-state with rounding: otherValue is the rounding line and totInvValue includes it", () => {
    // Odoo: igst 119.88 on 999; rounding line 0.12 -> otherValue = 0 + 0.12 + 0, totInvValue = 999 + 119.88 + 0.12 = 1119
    const b = ewayPartA(mk({ billTo: { ...buyer, gstin: OUT, state: "24" }, shipTo: { address: buyer.address, place: "Surat", pincode: "395002", state: "24" },
      lines: [{ name: "Cloth", design: "", hsn: "5208", unit: "", ucode: "", qty: 1, taxable: 999, taxPct: 12 }] }, {}, { cgst: 0, sgst: 0, igst: 119.88, roundOff: 0.12 }));
    expect(b).toMatchObject({ totalValue: 999, igstValue: 119.88, cgstValue: 0, sgstValue: 0, otherValue: 0.12, totInvValue: 1119, fromStateCode: 27, toStateCode: 24, actToStateCode: 24, transType: 2 });
    expect(b.itemList[0]).toMatchObject({ igstRate: 12, cgstRate: 0, sgstRate: 0, qtyUnit: "OTH" });
  });
  it("an unregistered buyer goes as URP (Odoo: commercial_partner_id.vat or 'URP')", () => { expect(ewayPartA(mk({ billTo: { ...buyer, gstin: "" } })).toGstin).toBe("URP"); });
  it("transType follows Odoo get_transaction_type", () => {
    const shipTo = { address: "9 Godown Lane", place: "Thane", pincode: "400601", state: "27" }, shipFrom = { address: "Plot 4", place: "Bhiwandi", pincode: "421302", state: "27" };
    expect(transType(mk())).toBe(1);
    expect(transType(mk({ shipTo, shipToSet: true }))).toBe(2);        // buyer != ship_to
    expect(transType(mk({ shipFrom, shipFromSet: true }))).toBe(3);    // seller != dispatch
    expect(transType(mk({ shipTo, shipFrom, shipToSet: true, shipFromSet: true }))).toBe(4);
    const b = ewayPartA(mk({ shipTo, shipToSet: true }));
    // Odoo: Gstin / TrdName / StateCode from the bill party, Addr / Place / Pincode and act*StateCode from the ship party
    expect(b).toMatchObject({ transType: 2, toGstin: BUYER, toTrdName: "Local Buyer", toAddr1: "9 Godown Lane", toPlace: "Thane", toPincode: 400601, toStateCode: 27, actToStateCode: 27 });
  });
  it("export: toGstin URP, to state 99, actual state 97, pincode 999999", () => {
    const b = ewayPartA(mk({}, { subType: 3 }));
    expect(b).toMatchObject({ subSupplyType: 3, toGstin: "URP", toStateCode: 99, actToStateCode: 97, toPincode: 999999 });
  });
  it("_prepare_ewaybill_transportation_json_payload: only non-empty keys, mode as a code, dd/mm/yyyy", () => {
    const none = ewayPartA(mk({}, { vehicleNo: "" }));
    for (const k of ["transporterId", "transporterName", "transDocNo", "transDocDate", "vehicleNo", "vehicleType"]) expect(none).not.toHaveProperty(k);
    const rail = ewayPartA(mk({}, { mode: "rail", vehicleNo: "GJ05AB4412", transDocNo: "RR123", transDocDate: "2026-12-04", transporterId: "t1", transporter: "Sahyog Transport", tGstin: TRANS }));
    expect(rail).toMatchObject({ transMode: 2, transDocNo: "RR123", transDocDate: "04/12/2026", transporterId: TRANS, transporterName: "Sahyog Transport" });
    expect(rail).not.toHaveProperty("vehicleNo");    // Odoo's form shows the vehicle only for road and ship
    expect(ewayPartA(mk({}, { mode: "ship", vehicleType: "O" }))).toMatchObject({ transMode: 4, vehicleType: "O", vehicleNo: "GJ05AB4412" });
    expect(ewayPartA(mk({}, { mode: "air" })).transMode).toBe(3);
  });
});

describe("checks vs Odoo _check_configuration", () => {
  it("a complete bill has no issue", () => { expect(ewayChecks(mk())).toEqual([]); });
  it("_check_partners: state and 6 digit pincode, for each distinct address", () => {
    expect(texts(mk({ billTo: { ...buyer, pincode: "" } }))).toEqual(["Bill to Local Buyer: pincode is required and should be 6 digits."]);
    expect(texts(mk({ billTo: { ...buyer, pincode: "4110" } }))[0]).toMatch(/6 digits/);
    expect(texts(mk({ billTo: { ...buyer, state: "" } }))).toEqual(["Bill to Local Buyer: state is required."]);
    expect(texts(mk({ billFrom: { ...seller, pincode: "" } }))[0]).toMatch(/^Bill from Aura Textiles: pincode/);
    expect(texts(mk({ shipTo: { address: "x", place: "y", pincode: "12", state: "27" }, shipToSet: true }))).toEqual(["Ship to address: pincode is required and should be 6 digits."]);
    expect(ewayChecks(mk({ billTo: { ...buyer, state: "" } }))[0]!.href).toBe("/app/parties/p1/edit");
  });
  it("company GSTIN", () => {
    expect(texts(mk({ userGstin: "" }))).toEqual(["Your company GSTIN is missing."]);
    expect(texts(mk({ userGstin: "27AABCU9603R1Z0" }))).toEqual(["Your company GSTIN is not valid."]);
  });
  it("_check_document_number: 1 to 16 characters", () => { expect(texts(mk({}, {}, { number: "INV/2026-27/0000001" }))).toEqual(["Document number should be set and not more than 16 characters."]); });
  it("_check_state: only a confirmed invoice", () => { expect(texts(mk({}, {}, { status: "cancelled" }))).toEqual(["An e-way bill cannot be generated for a cancelled invoice."]); });
  it("_check_lines: a goods line, not all services, HSN of 4, 6 or 8 digits", () => {
    const line = (hsn: string) => ({ name: "Cloth", design: "", hsn, unit: "", ucode: "", qty: 1, taxable: 100, taxPct: 5 });
    expect(texts(mk({ lines: [] }))).toEqual(["Ensure that at least one line item includes a product."]);
    expect(texts(mk({ lines: [line("9983")] }))[0]).toMatch(/at least one line with goods/);
    expect(texts(mk({ lines: [line("9983"), line("5208")] }))).toEqual([]);          // service plus goods is fine
    expect(texts(mk({ lines: [line("")] }))).toEqual(["HSN code is not set in item Cloth."]);
    expect(texts(mk({ lines: [line("520")] }))[0]).toBe("Invalid HSN code (520) in item Cloth: it has 4, 6 or 8 digits.");
    expect(texts(mk({ lines: [line("5208 10")] }))).toEqual([]);                      // spaces are dropped like _l10n_in_extract_digits
  });
  it("_check_gst_treatment: a GSTIN must be valid, none means URP", () => {
    expect(texts(mk({ billTo: { ...buyer, gstin: "27AAACL1234A1Z0" } }))[0]).toMatch(/GSTIN is not valid/);
    expect(texts(mk({ billTo: { ...buyer, gstin: "" } }))).toEqual([]);
  });
  it("_check_transporter: a valid GSTIN unless road with a vehicle; ship cannot be regular", () => {
    const t = { transporterId: "t1", transporter: "Sahyog Transport", tGstin: "" };
    expect(texts(mk({}, { ...t, vehicleNo: "" }))).toEqual(["Transporter Sahyog Transport does not have a valid GST number."]);
    expect(texts(mk({}, { ...t, vehicleNo: "GJ05AB4412" }))).toEqual([]);
    expect(texts(mk({}, { ...t, tGstin: TRANS, vehicleNo: "" }))).toEqual([]);
    expect(texts(mk({}, { mode: "ship", vehicleType: "R", transDocNo: "B/L 1", transDocDate: "2026-12-01" }))).toEqual(["Vehicle type cannot be regular when the transportation mode is ship."]);
  });
  it("_check_pincode: same dispatch and delivery pincode needs a distance", () => {
    const same = { address: "x", place: "y", pincode: "400003", state: "27" };
    expect(texts(mk({ shipTo: same }, { distanceKm: 0 }))).toEqual(["Set a valid distance when the dispatch and delivery pincodes are the same."]);
    expect(texts(mk({ shipTo: same }, { distanceKm: 5 }))).toEqual([]);
  });
  it("Part B fields the Odoo form requires", () => {
    expect(texts(mk({}, { vehicleNo: "" }))).toEqual(["Enter a vehicle number, a transporter doc no, or choose a transporter."]);
    expect(texts(mk({}, { mode: "rail", vehicleNo: "" }))).toEqual(["RR no is required for rail transport.", "The RR no date is required for rail transport."]);
    expect(texts(mk({}, { mode: "air", vehicleNo: "", transDocNo: "AWB1", transDocDate: "2026-12-01" }))).toEqual([]);
  });
});
