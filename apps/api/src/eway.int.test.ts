import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gstinCheckChar, type EWayBillDetail, type EWayBillList, type EWayPartA } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>, other: Awaited<ReturnType<TestApi["newOwner"]>>, staff: Awaited<ReturnType<TestApi["joinTeam"]>>;
const call = <R = any>(method: string, path: string, body?: unknown, t: { token: string; teamId?: string } = o) => api.call<R>(method, `/teams/${t.teamId ?? o.teamId}${path}`, { token: t.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
const gstin = (b14: string) => b14 + gstinCheckChar(b14);
const COMPANY = gstin("27AABCU9603R1Z");
const ok = (r: { status: number; body: { id: string } }, what: string) => { if (r.status >= 300) throw new Error(`${what} ${r.status} ${JSON.stringify(r.body)}`); return r.body.id; };
let godown: string, v1: string, v2: string, vNoHsn: string, transporter: string, transporterNoGstin: string;
let ph = 9300000010;
const party = async (name: string, extra: object) => ok(await call("POST", "/parties", { name, kinds: ["customer"], phone: String(ph++), ...extra }), `party ${name}`);
const invoice = async (p: string, lines: object[]) => ok(await call("POST", "/sales/invoices", { partyId: p, godownId: godown, lines }), "invoice");
const make = async (docId: string) => ok(await call("POST", "/e-way-bills", { docId }), "eway");
const get = async (id: string, t = o) => (await call<EWayBillDetail>("GET", `/e-way-bills/${id}`, undefined, t));
const texts = async (id: string) => (await get(id)).body.issues.map((i) => i.t);

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("eway"); other = await api.newOwner("ewayother"); staff = await api.joinTeam(o, "ewaystaff", "staff");
  expect((await call("PUT", "/company", { legalName: "Aura Textiles", gstin: COMPANY, address: "12 Ring Road", city: "Mumbai", state: "Maharashtra", pincode: "400003" })).status).toBe(200);
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  const mk = async (designNo: string, hsn: string) => (await call("POST", "/products", { designNo, name: `Cloth ${designNo}`, hsn, sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
  v1 = await mk("PA-1", "5208"); v2 = await mk("PA-2", "5209"); vNoHsn = await mk("PA-3", "");
  await call("POST", "/stock/adjust", { godownId: godown, lines: [v1, v2, vNoHsn].map((variantId) => ({ variantId, qty: 1000 })) });
  transporter = ok(await call("POST", "/parties", { name: "Sahyog Transport", kinds: ["transporter"], phone: String(ph++), gstin: gstin("24AAACT1234A1Z"), stateCode: "24" }), "transporter");
  transporterNoGstin = ok(await call("POST", "/parties", { name: "Local Tempo", kinds: ["transporter"], phone: String(ph++) }), "transporter 2");
});
afterAll(async () => { await api.app.close(); });

describe("e-way bill per invoice, pending until generated", () => {
  let doc: string, id: string, buyer: string;
  beforeAll(async () => {
    buyer = await party("Pin Missing Buyer", { gstin: gstin("27AAACL1234A1Z"), stateCode: "27", city: "Pune", address: "5 Market Road" });
    doc = await invoice(buyer, [{ variantId: v1, qty: 10, rate: 1000, taxPct: 12 }]);
  });
  it("is made from a confirmed GST invoice, pending and prefilled, and only one per invoice", async () => {
    id = await make(doc);
    const again = await call<{ id: string; existed: boolean }>("POST", "/e-way-bills", { docId: doc });
    expect(again.body).toEqual({ id, existed: true });
    const d = (await get(id)).body;
    expect(d).toMatchObject({ status: "draft", billNo: "", docType: "INV", subType: 1, mode: "road", vehicleType: "R", distanceKm: 0, invoice: expect.stringMatching(/^INV/), shipFromSet: false, shipToSet: false });
    expect(d.billFrom).toMatchObject({ gstin: COMPANY, state: "27", pincode: "400003" });
    expect(d.shipTo).toEqual({ address: "5 Market Road", place: "Pune", pincode: "", state: "27" });   // ship to defaults to the bill-to address
    expect((await call("POST", "/e-way-bills", { docId: "00000000-0000-4000-8000-000000000000" })).status).toBe(400);
    expect((await call("POST", "/e-way-bills", { docId: doc }, staff)).status).toBe(403);
    const l = (await call<EWayBillList>("GET", "/e-way-bills")).body;
    expect(l.rows.filter((r) => r.docId === doc)).toHaveLength(1);
  });
  it("blocks Generate and Download while a check fails, and lists each error", async () => {
    expect(await texts(id)).toEqual(["Bill to Pin Missing Buyer: pincode is required and should be 6 digits.", "Enter a vehicle number, a transporter doc no, or choose a transporter."]);
    const dl = await call("GET", `/e-way-bills/${id}/part-a`);
    expect(dl.status).toBe(400);
    expect(dl.body.message).toContain("pincode is required");
    expect((await call("GET", `/e-way-bills/part-a?ids=${id}`)).status).toBe(400);
    const gen = await call("POST", `/e-way-bills/${id}/number`, { billNo: "291005551234", ewayDate: "2026-12-05", validTill: "2026-12-06" });
    expect(gen.status).toBe(400);
    expect((await get(id)).body.status).toBe("draft");
  });
  it("each Odoo check: state, pincode, document, HSN, GSTIN, transporter, ship mode, same pincode", async () => {
    const edit = (b: object) => call("PATCH", `/e-way-bills/${id}`, b);
    expect((await call("PATCH", `/parties/${buyer}`, { pincode: "411001" })).status).toBe(200);
    expect(await texts(id)).toEqual(["Enter a vehicle number, a transporter doc no, or choose a transporter."]);
    expect((await edit({ vehicleNo: "gj 05 ab 4412", distanceKm: 120 })).status).toBe(200);
    expect(await texts(id)).toEqual([]);
    // transporter without a GSTIN and no vehicle
    expect((await edit({ transporterId: transporterNoGstin, vehicleNo: "" })).status).toBe(200);
    expect(await texts(id)).toEqual(["Transporter Local Tempo does not have a valid GST number."]);
    expect((await edit({ vehicleNo: "GJ05AB4412" })).status).toBe(200);
    expect(await texts(id)).toEqual([]);                                          // road with a vehicle number is allowed
    // ship mode switches the vehicle type to over-dimensional; a regular vehicle then is an error
    expect((await edit({ mode: "ship", transDocNo: "BL-77", transDocDate: "2026-12-01" })).status).toBe(200);
    expect((await get(id)).body.vehicleType).toBe("O");
    expect(await texts(id)).toEqual(["Transporter Local Tempo does not have a valid GST number."]);
    expect((await edit({ transporterId: transporter, vehicleType: "R" })).status).toBe(200);
    expect(await texts(id)).toEqual(["Vehicle type cannot be regular when the transportation mode is ship."]);
    // rail needs the RR number and date
    expect((await edit({ mode: "rail", transDocNo: "", transDocDate: null })).status).toBe(200);
    expect(await texts(id)).toEqual(["RR no is required for rail transport.", "The RR no date is required for rail transport."]);
    expect((await edit({ mode: "road", transDocNo: "" })).status).toBe(200);
    // ship to the same pincode as ship from needs a distance
    expect((await edit({ distanceKm: 0, shipFrom: { address: "Dock", place: "Pune", pincode: "411001", state: "27" } })).status).toBe(200);
    expect(await texts(id)).toEqual(["Set a valid distance when the dispatch and delivery pincodes are the same."]);
    expect((await edit({ shipFrom: null, distanceKm: 120 })).status).toBe(200);
    // ship to with a bad pincode
    expect((await edit({ shipTo: { address: "Yard", place: "Thane", pincode: "40", state: "27" } })).status).toBe(200);
    expect(await texts(id)).toEqual(["Ship to address: pincode is required and should be 6 digits."]);
    expect((await edit({ shipTo: null })).status).toBe(200);
    expect(await texts(id)).toEqual([]);
    expect((await edit({ vehicleNo: "GJ05AB4412", mode: "road", transporterId: null })).status).toBe(200);
  });
  it("document checks: missing HSN, invalid HSN, services only, company GSTIN, cancelled invoice", async () => {
    const mkDoc = async (lines: object[]) => make(await invoice(buyer, lines));
    const noHsn = await mkDoc([{ variantId: vNoHsn, qty: 1, rate: 100, taxPct: 5 }]);
    expect(await texts(noHsn)).toContain("HSN code is not set in item Cloth PA-3.");
    const svc = await call("POST", "/products", { designNo: "SV-1", name: "Stitching", hsn: "9988", sizeIds: [((await call("GET", "/masters/sizes")).body as { id: string }[])[0]!.id] });
    await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: svc.body.variants[0].id, qty: 10 }] });
    const onlySvc = await mkDoc([{ variantId: svc.body.variants[0].id, qty: 1, rate: 100, taxPct: 18 }]);
    expect((await texts(onlySvc))[0]).toMatch(/at least one line with goods/);
    const bad = await call("POST", "/products", { designNo: "BD-1", name: "Odd", hsn: "5208", sizeIds: [((await call("GET", "/masters/sizes")).body as { id: string }[])[0]!.id] });
    await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: bad.body.variants[0].id, qty: 10 }] });
    { const c = new Client({ connectionString: process.env.TEST_ADMIN_URL }); await c.connect(); try { await c.query("UPDATE products SET hsn = '520' WHERE id = $1", [bad.body.id]); } finally { await c.end(); } } // an old product saved before HSN had to be 4, 6 or 8 digits
    expect(await texts(await mkDoc([{ variantId: bad.body.variants[0].id, qty: 1, rate: 100, taxPct: 5 }]))).toContain("Invalid HSN code (520) in item Odd: it has 4, 6 or 8 digits.");
    // cancelled invoice
    const d2 = await invoice(buyer, [{ variantId: v1, qty: 1, rate: 100, taxPct: 5 }]); const e2 = await make(d2);
    expect((await call("POST", `/sales/docs/${d2}/cancel`, { reason: "wrong customer" })).status).toBe(200);
    expect((await get(e2)).body).toMatchObject({ status: "cancelled", cancelRemarks: "Invoice cancelled" });   // the pending bill goes with its invoice
    expect((await call("POST", `/e-way-bills/${e2}/reset`)).status).toBe(200);                                    // reset to pending: it still cannot be generated
    expect(await texts(e2)).toContain("An e-way bill cannot be generated for a cancelled invoice.");
    // company GSTIN
    expect((await call("PUT", "/company", { legalName: "Aura Textiles", gstin: "", address: "12 Ring Road", city: "Mumbai", state: "Maharashtra", pincode: "400003" })).status).toBe(200);
    expect(await texts(id)).toContain("Your company GSTIN is missing.");
    expect((await call("PUT", "/company", { legalName: "Aura Textiles", gstin: COMPANY, address: "12 Ring Road", city: "Mumbai", state: "Maharashtra", pincode: "400003" })).status).toBe(200);
  });
  it("lifecycle: pending -> generated -> cancelled -> reset to pending -> generated", async () => {
    const gen = (n = "291005551234", extra = {}) => call("POST", `/e-way-bills/${id}/number`, { billNo: n, ewayDate: "2026-12-05", validTill: "2026-12-06", ...extra });
    expect((await gen("123")).status).toBe(400);
    expect((await gen("291005551234", { validTill: "2026-12-04" })).status).toBe(400);
    expect((await call("POST", `/e-way-bills/${id}/number`, { billNo: "291005551234", ewayDate: "2026-12-05", validTill: "2026-12-06" }, other)).status).toBe(404);
    expect((await call("POST", `/e-way-bills/${id}/cancel`, { reason: 1 })).status).toBe(400);   // pending cannot be cancelled
    expect((await call("POST", `/e-way-bills/${id}/reset`)).status).toBe(400);
    expect((await gen()).status).toBe(200);
    let d = (await get(id)).body;
    expect(d).toMatchObject({ status: "active", billNo: "291005551234", ewayDate: "2026-12-05", issues: [] });
    expect(d.validTill?.startsWith("2026-12-06")).toBe(true);
    expect((await gen()).status).toBe(400);                                                      // only pending
    expect((await call("PATCH", `/e-way-bills/${id}`, { vehicleNo: "MH12AB1" })).status).toBe(400);
    expect((await call("DELETE", `/e-way-bills/${id}`)).status).toBe(400);
    expect((await call("POST", `/e-way-bills/${id}/cancel`, { reason: 9 })).status).toBe(400);
    expect((await call("POST", `/e-way-bills/${id}/cancel`, { reason: 2, remarks: "Wrong vehicle" })).status).toBe(200);
    d = (await get(id)).body;
    expect(d).toMatchObject({ status: "cancelled", cancelReason: 2, cancelRemarks: "Wrong vehicle", billNo: "291005551234" });
    expect((await call("POST", `/e-way-bills/${id}/cancel`, { reason: 2 })).status).toBe(400);
    const fresh = await make(doc);                                                               // a cancelled bill is kept as history and a new one can be made
    expect(fresh).not.toBe(id);
    expect(await make(doc)).toBe(fresh);                                                         // but only one live bill per invoice
    expect((await call("DELETE", `/e-way-bills/${fresh}`)).status).toBe(204);
    expect((await call("POST", `/e-way-bills/${id}/reset`)).status).toBe(200);
    d = (await get(id)).body;
    expect(d).toMatchObject({ status: "draft", billNo: "", ewayDate: null, validTill: null, cancelReason: null, cancelRemarks: "" });
    expect((await gen("291005559999")).status).toBe(200);
    expect((await get(id)).body.billNo).toBe("291005559999");
  });
  it("a pending bill can be deleted, then the invoice can get a new one; staff cannot edit", async () => {
    const d3 = await invoice(buyer, [{ variantId: v1, qty: 1, rate: 100, taxPct: 5 }]); const e3 = await make(d3);
    expect((await call("PATCH", `/e-way-bills/${e3}`, { vehicleNo: "X" }, staff)).status).toBe(403);
    expect((await call("DELETE", `/e-way-bills/${e3}`, undefined, other)).status).toBe(404);
    expect((await call("DELETE", `/e-way-bills/${e3}`)).status).toBe(204);
    expect((await get(e3)).status).toBe(404);
    expect(await make(d3)).not.toBe(e3);
  });
});

describe("Part A JSON (checked against Odoo's payload, see eway-core.test.ts)", () => {
  let intra: string, inter: string, urp: string, shipTo: string, d1: string;
  beforeAll(async () => {
    const local = await party("Local Buyer", { gstin: gstin("27AAACL1234B1Z"), stateCode: "27", address: "5 Market Road", city: "Pune", pincode: "411001" });
    const gj = await party("Gujarat Buyer", { gstin: gstin("24AAACG1234A1Z"), stateCode: "24", address: "9 Ring Road", city: "Surat", pincode: "395002" });
    const walkin = await party("Unregistered Buyer", { stateCode: "27", city: "Nashik", pincode: "422001" });
    d1 = await invoice(local, [{ variantId: v1, qty: 10, rate: 1000, taxPct: 12 }, { variantId: v2, qty: 5, rate: 333.33, taxPct: 5 }]);
    intra = await make(d1);
    expect((await call("PATCH", `/e-way-bills/${intra}`, { vehicleNo: "gj 05 ab 4412", distanceKm: 120 })).status).toBe(200);
    inter = await make(await invoice(gj, [{ variantId: v1, qty: 10, rate: 1000, taxPct: 12 }]));
    expect((await call("PATCH", `/e-way-bills/${inter}`, { transporterId: transporter })).status).toBe(200);
    urp = await make(await invoice(walkin, [{ variantId: v1, qty: 2, rate: 500, taxPct: 5 }]));
    await call("PATCH", `/e-way-bills/${urp}`, { vehicleNo: "MH12AB1234" });
    shipTo = await make(await invoice(local, [{ variantId: v1, qty: 1, rate: 1000, taxPct: 12 }]));
    await call("PATCH", `/e-way-bills/${shipTo}`, { vehicleNo: "MH12AB1234", distanceKm: 30, shipTo: { address: "Warehouse 3, MIDC", place: "Bhiwandi", pincode: "421302", state: "27" } });
  });
  const one = async (id: string, t: { token: string; teamId?: string } = o) => call<EWayPartA>("GET", `/e-way-bills/${id}/part-a`, undefined, t);
  it("intra-state splits tax in halves, the item amounts tie to the invoice and totInvValue to its total", async () => {
    const r = await one(intra);
    expect(r.status).toBe(200);
    expect(r.body.version).toBe("1.0.0621");
    const b = r.body.billLists[0]!;
    expect(b).toMatchObject({ supplyType: "O", subSupplyType: 1, docType: "INV", fromGstin: COMPANY, userGstin: COMPANY, fromPincode: 400003, toPincode: 411001, fromStateCode: 27, actFromStateCode: 27, toStateCode: 27, actToStateCode: 27, transDistance: "120", vehicleNo: "GJ05AB4412", vehicleType: "R", transMode: 1, transType: 1 });
    expect(b).not.toHaveProperty("transporterId");
    expect(b.docDate).toMatch(/^\d\d\/\d\d\/\d{4}$/);
    expect(b.itemList[0]).toMatchObject({ hsnCode: 5208, cgstRate: 6, sgstRate: 6, igstRate: 0, taxableAmount: 10000 });
    expect(b.itemList[1]).toMatchObject({ hsnCode: 5209, cgstRate: 2.5, sgstRate: 2.5, igstRate: 0 });
    expect(b.itemList.reduce((s, i) => s + i.taxableAmount, 0)).toBeCloseTo(b.totalValue, 2);
    const inv = (await call("GET", `/sales/docs/${d1}`)).body;
    expect(b.totInvValue).toBeCloseTo(inv.total, 2);
    expect(b.totalValue + b.cgstValue + b.sgstValue + b.igstValue + b.otherValue).toBeCloseTo(b.totInvValue, 2);
  });
  it("inter-state uses IGST; transporter keys appear, vehicle keys do not", async () => {
    const b = (await one(inter)).body.billLists[0]!;
    expect(b).toMatchObject({ toStateCode: 24, fromStateCode: 27, totalValue: 10000, igstValue: 1200, cgstValue: 0, sgstValue: 0, totInvValue: 11200, transporterName: "Sahyog Transport", transporterId: gstin("24AAACT1234A1Z"), transType: 1 });
    expect(b.itemList[0]).toMatchObject({ igstRate: 12, cgstRate: 0, sgstRate: 0 });
    expect(b).not.toHaveProperty("vehicleNo");
    expect(b).not.toHaveProperty("vehicleType");
    expect(b).not.toHaveProperty("transDocNo");
  });
  it("an unregistered customer goes as URP", async () => {
    const b = (await one(urp)).body.billLists[0]!;
    expect(b).toMatchObject({ toGstin: "URP", toPlace: "Nashik", toStateCode: 27 });
  });
  it("ship-to different from bill-to is transType 2: bill party for GSTIN and state, ship address for place and pincode", async () => {
    const b = (await one(shipTo)).body.billLists[0]!;
    expect(b).toMatchObject({ transType: 2, toGstin: gstin("27AAACL1234B1Z"), toTrdName: "Local Buyer", toAddr1: "Warehouse 3, MIDC", toPlace: "Bhiwandi", toPincode: 421302, toStateCode: 27, actToStateCode: 27, fromPincode: 400003 });
  });
  it("bulk ids give one file with many bills; an unknown or foreign id is 404; staff can read, other teams cannot", async () => {
    const r = await call<EWayPartA>("GET", `/e-way-bills/part-a?ids=${intra},${inter}`);
    expect(r.body.billLists).toHaveLength(2);
    expect((await call("GET", `/e-way-bills/part-a?ids=${intra},00000000-0000-4000-8000-000000000000`)).status).toBe(404);
    expect((await call("GET", `/e-way-bills/part-a?ids=${intra}`, undefined, other)).status).toBe(404);
    expect((await call("GET", "/e-way-bills/part-a")).status).toBe(400);
    expect((await one(intra, other)).status).toBe(404);
    expect((await get(intra, other)).status).toBe(404);
    expect((await call("GET", "/e-way-bills", undefined, other)).body.rows).toEqual([]);
    expect((await call("PATCH", `/e-way-bills/${intra}`, { vehicleNo: "X" }, other)).status).toBe(404);
    expect((await call("POST", `/e-way-bills/${intra}/cancel`, { reason: 1 }, other)).status).toBe(404);
    expect((await call("POST", `/e-way-bills/${intra}/reset`, undefined, other)).status).toBe(404);
  });
  it("a bulk file refuses a pending bill that fails its checks, naming nothing else", async () => {
    const p = await party("No State Buyer", { city: "Pune", pincode: "411001" });
    const e = await make(await invoice(p, [{ variantId: v1, qty: 1, rate: 100, taxPct: 5 }]));
    const r = await call("GET", `/e-way-bills/part-a?ids=${intra},${e}`);
    expect(r.status).toBe(400);
    expect(r.body.message).toContain("state is required");
  });
});

describe("after generating: Part B (vehicle change), extend validity, history, vehicle format, and invoice cancel", () => {
  let doc: string, id: string;
  const edit = (b: object) => call("PATCH", `/e-way-bills/${id}`, b);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const plus = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10);
  beforeAll(async () => {
    const buyer = await party("Part B Buyer", { gstin: gstin("27AAACP1234A1Z"), stateCode: "27", city: "Pune", address: "5 Market Road", pincode: "411001" });
    doc = await invoice(buyer, [{ variantId: v1, qty: 10, rate: 1000, taxPct: 12 }]);
    id = await make(doc);
  });
  it("a vehicle number must look like GJ05AB1234 (spaces and case are fine)", async () => {
    for (const bad of ["MH12AB1", "ABC", "1234", "GJ-5-ZZZZZ-12"]) expect((await edit({ vehicleNo: bad })).status).toBe(400);
    expect((await edit({ vehicleNo: "gj 05-ab 1234", distanceKm: 300 })).status).toBe(200);
    expect((await get(id)).body.vehicleNo).toBe("GJ05AB1234");
    expect((await edit({ vehicleNo: "22BH1234AB" })).status).toBe(200);
    expect((await edit({ vehicleNo: "GJ05AB1234" })).status).toBe(200);
  });
  it("valid upto must fit the distance: 300 km is 2 days at most", async () => {
    const gen = (validTill: string) => call("POST", `/e-way-bills/${id}/number`, { billNo: "291005559999", ewayDate: today, validTill });
    expect((await gen(plus(5))).status).toBe(400);
    expect((await call("POST", `/e-way-bills/${id}/number`, { billNo: "291005559999", ewayDate: plus(3), validTill: plus(4) })).status).toBe(400);   // future date
    expect((await gen(plus(2))).status).toBe(200);
  });
  it("Part B can be changed after generating, with a dated history; a pending bill has no Part B action", async () => {
    expect((await call("POST", `/e-way-bills/${id}/part-b`, { vehicleNo: "bad", reason: 1 })).status).toBe(400);
    expect((await call("POST", `/e-way-bills/${id}/part-b`, { vehicleNo: "GJ05AB1234", reason: 9 })).status).toBe(400);
    expect((await call("POST", `/e-way-bills/${id}/part-b`, { vehicleNo: "MH 12 CD 4321", reason: 1, remarks: "Truck broke down" }, staff)).status).toBe(403);
    expect((await call("POST", `/e-way-bills/${id}/part-b`, { vehicleNo: "MH 12 CD 4321", reason: 1, remarks: "Truck broke down" })).status).toBe(200);
    const d = (await get(id)).body;
    expect(d.vehicleNo).toBe("MH12CD4321");
    expect(d.history).toHaveLength(1);
    expect(d.history[0]).toMatchObject({ kind: "part_b", vehicleNo: "MH12CD4321", reason: 1, remarks: "Truck broke down" });
    const fresh = await make(await invoice(await party("Pending Buyer", { gstin: gstin("27AAACQ1234A1Z"), stateCode: "27", city: "Pune", address: "5 Market Road", pincode: "411001" }), [{ variantId: v1, qty: 1, rate: 100, taxPct: 12 }]));
    expect((await call("POST", `/e-way-bills/${fresh}/part-b`, { vehicleNo: "MH12CD4321", reason: 4 })).status).toBe(400);
    expect((await call("POST", `/e-way-bills/${fresh}/extend`, { validTill: plus(3), remainingKm: 200, fromPlace: "Surat", reason: 5 })).status).toBe(400);
    expect((await call("POST", `/e-way-bills/${id}/part-b`, { vehicleNo: "MH12CD4321", reason: 1 }, other)).status).toBe(404);
  });
  it("validity can be extended: later than now, not past, within the remaining distance; each change is recorded", async () => {
    const ext = (b: object) => call("POST", `/e-way-bills/${id}/extend`, { remainingKm: 200, fromPlace: "Vapi", reason: 1, ...b });
    expect((await ext({ validTill: plus(1) })).status).toBe(400);            // not later than the current valid-upto (today + 2)
    expect((await ext({ validTill: plus(-1) })).status).toBe(400);
    expect((await ext({ validTill: plus(6) })).status).toBe(400);            // 200 km allows 1 day from today
    expect((await ext({ validTill: plus(3), fromPlace: "" })).status).toBe(400);
    expect((await ext({ validTill: plus(1), remainingKm: 400 })).status).toBe(400);   // still not later than the current valid-upto
    expect((await ext({ validTill: plus(3), remainingKm: 600 })).status).toBe(200);   // 600 km = 3 days from today
    const d = (await get(id)).body;
    expect(d.validTill?.startsWith(plus(3))).toBe(true);
    expect(d.history.map((h) => h.kind)).toEqual(["part_b", "extend"]);
    expect(d.history[1]).toMatchObject({ fromPlace: "Vapi", distanceKm: 600, reason: 1 });
  });
  it("cancelling the invoice is blocked while its e-way bill is generated, then cancels a pending one automatically", async () => {
    const chk = (await call("GET", `/sales/docs/${doc}/delete-check`)).body;
    expect(chk.blockers[0].text).toMatch(/e-Way bill 291005559999 is still generated/);
    expect(chk.blockers[0].text).toMatch(/24 hours/);
    expect((await call("POST", `/sales/docs/${doc}/cancel`, { reason: "Wrong party" })).status).toBe(409);
    expect((await call("POST", `/e-way-bills/${id}/cancel`, { reason: 3, remarks: "Order cancelled" })).status).toBe(200);
    expect((await call("POST", `/sales/docs/${doc}/cancel`, { reason: "Wrong party" })).status).toBe(200);
    // a pending bill is cancelled together with its invoice
    const d2 = await invoice(await party("Pending Buyer 2", { gstin: gstin("27AAACR1234A1Z"), stateCode: "27", city: "Pune", address: "5 Market Road", pincode: "411001" }), [{ variantId: v1, qty: 1, rate: 100, taxPct: 12 }]);
    const e2 = await make(d2);
    expect((await call("GET", `/sales/docs/${d2}/delete-check`)).body.notes.join(" ")).toMatch(/pending e-way bill/);
    expect((await call("POST", `/sales/docs/${d2}/cancel`, { reason: "Duplicate" })).status).toBe(200);
    expect((await get(e2)).body).toMatchObject({ status: "cancelled", cancelRemarks: "Invoice cancelled" });
  });
});
