import { expect, test, type Locator, type Page } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

/** The app's own dropdown: a button named by its label ("Mode", or "Mode: Cash" with what is chosen) opens a list of options. */
const choose = async (scope: Page | Locator, label: string, option: string | RegExp) => {
  await scope.getByRole("button", { name: new RegExp(`^${label}(:|$)`) }).click();
  await scope.getByRole("listbox", { name: label, exact: true }).getByRole("option", { name: option, exact: true }).click();
};

const g1 = { month: "2026-11", due: "2026-12-11", taxable: 548300, tax: 27415, igst: 19110, cgst: 4152.5, sgst: 4152.5, invoiceCount: 41,
  issues: [{ ref: "INV-0419", title: "INV-0419 has no HSN code on one item", hint: "Add an HSN code to Khadi Check" }],
  b2b: [{ gstin: "27ABCDE1234F1Z5", name: "Mehta Fabrics", invoices: 4, taxable: 246500, igst: 12325, cgst: 0, sgst: 0 }], b2c: [], creditNotes: [], hsn: [], documents: [{ type: "Invoices for outward supply", from: "INV-0001", to: "INV-0041", total: 41, cancelled: 0 }], invoices: [] };
const einv = { rows: [
  { docId: "d1", number: "INV-0451", date: "2026-12-07", party: "Shah Textile Traders", gstin: "24AAAAA0000A1Z3", total: 38760, status: "pending", irn: "" },
  { docId: "d2", number: "INV-0452", date: "2026-12-07", party: "Mehta Fabrics", gstin: "27AAAAA0000A1Z5", total: 45302, status: "pending", irn: "" }], pending: 2, doneThisMonth: 0, failed: 0, gspConnected: false };

test("GSTR-1 shows totals, fixes and tabs", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/reports/gstr1?*", (r) => r.fulfill({ json: g1 }));
  await page.goto("/app/gstr-1");
  await expect(page.getByTestId("g1-taxable")).toContainText("₹5,48,300");
  await expect(page.getByText("INV-0419 has no HSN code on one item")).toBeVisible();
  await expect(page.getByRole("cell", { name: /Mehta Fabrics/ })).toBeVisible();
  await page.getByRole("tab", { name: "Documents" }).click();
  await expect(page.getByText("Invoices for outward supply")).toBeVisible();
  await clean(page);
});

test("GSTR-3B and HSN summary render from the API", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/reports/gstr3b*", (r) => r.fulfill({ json: { month: "2026-11", due: "2026-12-20", outward: { taxable: 16000, igst: 0, cgst: 750, sgst: 750 }, itc: { taxable: 5000, igst: 0, cgst: 300, sgst: 300 }, itcBlocked: { igst: 0, cgst: 0, sgst: 0, bills: 0, numbers: [] }, payable: { igst: 0, cgst: 450, sgst: 450, total: 900 } } }));
  await page.route("**/teams/t1/reports/hsn-summary*", (r) => r.fulfill({ json: { month: "2026-11", rows: [{ hsn: "6204", description: "Kurta", qty: 10, taxable: 10000, rate: 12, igst: 0, cgst: 600, sgst: 600 }], totals: { qty: 10, taxable: 10000, igst: 0, cgst: 600, sgst: 600 } } }));
  await page.goto("/app/gstr-3b");
  await expect(page.getByTestId("g3-pay")).toContainText("₹900");
  await expect(page.getByRole("button", { name: "Download JSON" })).toBeEnabled();
  await expect(page.getByText("4A(5) All other ITC")).toBeVisible();
  await clean(page);
  await page.goto("/app/hsn-summary");
  await expect(page.getByTestId("hsn-taxable")).toContainText("₹10,000");
  await expect(page.getByRole("cell", { name: "6204" })).toBeVisible();
  await clean(page);
});

test("e-Invoice: select two and download their JSON for the portal, then type back the IRN", async ({ page }) => {
  await boot(page);
  let asked = "", done: Record<string, unknown> | undefined;
  const list = () => ({ ...einv, rows: einv.rows.map((r) => (r.docId === "d1" && done ? { ...r, status: "done", irn: done.irn, ackNo: done.ackNo } : r)), pending: done ? 1 : 2, doneThisMonth: done ? 1 : 0 });
  await page.route("**/teams/t1/e-invoices?*", (r) => r.fulfill({ json: list() }));
  await page.route("**/teams/t1/e-invoices/json?*", (r) => { asked = new URL(r.request().url()).searchParams.get("ids") ?? ""; return r.fulfill({ json: [{ Version: "1.1" }, { Version: "1.1" }] }); });
  await page.route("**/teams/t1/e-invoices/d1/done", (r) => { done = r.request().postDataJSON(); return r.fulfill({ json: { ok: true } }); });
  await page.goto("/app/e-invoice");
  await expect(page.getByTestId("einv-pending")).toContainText("2");
  await expect(page.getByRole("note").filter({ hasText: "Not connected to the GST portal" })).toBeVisible();
  for (const box of await page.getByRole("checkbox", { name: "Select row" }).all()) await box.check();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download JSON for 2 selected" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^e-invoices-\d{4}-\d{2}\.json$/);
  expect(asked).toBe("d1,d2");
  await page.getByRole("button", { name: "Row actions" }).first().click();
  await page.getByRole("menuitem", { name: "Mark as generated" }).click();
  const dlg = page.getByRole("dialog", { name: "Mark INV-0451 as generated" });
  await dlg.getByLabel("IRN").fill("abc");
  await dlg.getByRole("button", { name: "Save" }).click();
  await expect(dlg.getByText("The IRN has 64 letters and digits. Copy it from the portal.")).toBeVisible();
  await dlg.getByLabel("IRN").fill("a1".repeat(32));
  await dlg.getByLabel("Acknowledgement number").fill("112010036563310");
  await dlg.getByRole("button", { name: "Save" }).click();
  await expect(dlg).toHaveCount(0);
  expect(done).toMatchObject({ irn: "a1".repeat(32), ackNo: "112010036563310" });
  await expect(page.getByTestId("einv-pending")).toContainText("1");
  await clean(page);
});

const today = new Date().toISOString().slice(0, 10);
const party = { name: "Aura Textiles", gstin: "27AABCU9603R1Z5", address: "12 Ring Road", place: "Mumbai", pincode: "400003", state: "27" };
const buyer = { name: "Mehta Fabrics", gstin: "27AAACL1234A1Z8", address: "5 Market Road", place: "Pune", pincode: "", state: "27" };
const partA = { userGstin: party.gstin, supplyType: "O", subSupplyType: 1, subSupplyDesc: "", docType: "INV", docNo: "INV-0452", docDate: "07/12/2026", transType: 1, fromGstin: party.gstin, fromTrdName: "Aura Textiles", fromAddr1: "12 Ring Road", fromAddr2: "", fromPlace: "Mumbai", fromPincode: 400003, actFromStateCode: 27, fromStateCode: 27, toGstin: buyer.gstin, toTrdName: "Mehta Fabrics", toAddr1: "5 Market Road", toAddr2: "", toPlace: "Pune", toPincode: 411001, actToStateCode: 27, toStateCode: 27, totalValue: 10000, cgstValue: 600, sgstValue: 600, igstValue: 0, cessValue: 0, cessNonAdvolValue: 0, otherValue: 0, totInvValue: 11200, transMode: 1, transDistance: "0", itemList: [{ productName: "Khadi Check", productDesc: "KC-1", hsnCode: 5208, quantity: 10, qtyUnit: "MTR", taxableAmount: 10000, cgstRate: 6, sgstRate: 6, igstRate: 0, cessRate: 0 }] };
const BUYER = "aaaaaaaa-0000-4000-8000-0000000000a2";
const mkBill = () => ({ id: "w1", status: "draft", billNo: "", ewayDate: null, validTill: null, docId: "d2", invoice: "INV-0452", invoiceDate: "2026-12-07", total: 11200, partyId: BUYER, party: "Mehta Fabrics", docType: "INV", subType: 1, billFrom: party, billTo: { ...buyer }, shipFrom: { address: party.address, place: party.place, pincode: party.pincode, state: "27" }, shipTo: { address: buyer.address, place: buyer.place, pincode: "", state: "27" }, shipFromSet: false, shipToSet: false,
  transporterId: null, transporter: "", transporterGstin: "", mode: "road", vehicleType: "R", vehicleNo: "", distanceKm: 0, transDocNo: "", transDocDate: null, cancelReason: null, cancelRemarks: "", history: [], issues: [] as { t: string; href?: string }[], partA });

test("e-Way bill index: status filter, open the form, bulk content JSON, and Create from an invoice link", async ({ page }) => {
  await boot(page);
  const mk = (id: string, status: string, billNo: string, invoice: string) => ({ id, billNo, docId: "d" + id, invoice, party: "Mehta Fabrics", vehicleNo: status === "draft" ? "" : "GJ05AB4412", validTill: status === "active" ? "2026-12-20T18:29:59Z" : null, status, transporter: "", mode: "road", distanceKm: 120, fromPlace: "", toPlace: "", total: 45302, madeOn: today });
  const rows = [mk("w1", "draft", "", "INV-0452"), mk("w2", "active", "291005551234", "INV-0453"), mk("w3", "cancelled", "291005559999", "INV-0454")];
  let asked = "", made: unknown;
  await page.route("**/teams/t1/e-way-bills/w1/part-a", (r) => { asked = r.request().url(); return r.fulfill({ json: { version: "1.0.0621", billLists: [partA] } }); });
  await page.route("**/teams/t1/e-way-bills", (r) => r.request().method() === "POST" ? (made = r.request().postDataJSON(), r.fulfill({ status: 201, json: { id: "w9", existed: false } })) : r.fulfill({ json: { rows, active: 2, endingToday: 0, madeThisMonth: 3 } }));
  await page.goto("/app/e-way-bill");
  await expect(page.getByText("To make one, press New e-way bill and choose the invoice.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Not made yet" })).toBeVisible();
  await expect(page.getByText("INV-0453").first()).toBeVisible();
  await expect(page.getByText("20/12/2026").first()).toBeVisible();
  await page.getByRole("tab", { name: "Generated" }).click();
  await expect(page.getByText("INV-0452")).toHaveCount(0);
  await expect(page.getByText("INV-0453").first()).toBeVisible();
  await page.getByRole("tab", { name: "All" }).click();
  await page.getByRole("checkbox", { name: "Select row" }).first().check();
  const direct = page.getByRole("button", { name: "Download content JSON (1)" }), more = page.getByRole("button", { name: "More actions" });
  await expect(direct.or(more).first()).toBeVisible();
  if (!(await direct.isVisible())) await more.click(); // on a phone it is in the More menu
  const [dl] = await Promise.all([page.waitForEvent("download"), direct.or(page.getByRole("menuitem", { name: "Download content JSON (1)" })).first().click()]);
  expect(dl.suggestedFilename()).toBe("EWB-INV-0452.json");
  expect(asked).toContain("/e-way-bills/w1/part-a");
  await page.route("**/teams/t1/e-way-bills/w9", (r) => r.fulfill({ json: { ...mkBill(), id: "w9" } }));
  await page.route("**/teams/t1/sales/docs/d2", (r) => r.fulfill({ json: { id: "d2", number: "INV-0452", partyName: "Mehta Fabrics" } }));
  await page.goto("/app/e-way-bill/new?doc=d2");
  await expect(page.getByText("Invoice INV-0452 · Mehta Fabrics")).toBeVisible();
  expect(made).toBeUndefined(); // opening the page makes nothing
  await page.getByRole("button", { name: "Create e-way bill" }).click();
  await expect(page).toHaveURL(/\/app\/e-way-bill\/w9$/);
  expect(made).toMatchObject({ docId: "d2" });
  await clean(page);
});

test("e-Way bill form: checks block Download and Generate until fixed, then Generate, Cancel and Reset like Odoo", async ({ page }) => {
  await boot(page);
  const bill = mkBill(), calls: Record<string, unknown> = {};
  const edit = `/app/parties/${BUYER}/edit`;
  const issues = () => (bill.billTo.pincode.length === 6 ? [] : [{ t: "Bill to Mehta Fabrics: state is required.", href: edit }, { t: "Bill to Mehta Fabrics: pincode is required and should be 6 digits.", href: edit }]);
  const out = () => ({ ...bill, issues: bill.status === "draft" ? issues() : [] });
  await page.route("**/teams/t1/e-way-bills/w1", async (r) => {
    const m = r.request().method();
    if (m === "PATCH") {
      const b = r.request().postDataJSON() as Record<string, unknown>; calls.patch = { ...(calls.patch as object), ...b };
      for (const [k, base] of [["shipFrom", { ...party, state: "27" }], ["shipTo", bill.billTo]] as const) if (k in b) { Object.assign(bill, { [`${k}Set`]: b[k] !== null, [k]: b[k] ?? { address: base.address, place: base.place, pincode: base.pincode, state: base.state } }); delete b[k]; }
      Object.assign(bill, b); return r.fulfill({ json: { id: "w1" } });
    }
    if (m === "DELETE") return r.fulfill({ status: 204 });
    return r.fulfill({ json: out() });
  });
  await page.route("**/teams/t1/e-way-bills/w1/part-a", (r) => r.fulfill({ json: { version: "1.0.0621", billLists: [partA] } }));
  await page.route("**/teams/t1/e-way-bills/w1/number", (r) => { calls.number = r.request().postDataJSON(); Object.assign(bill, { status: "active", billNo: "291005551234", ewayDate: today, validTill: "2026-12-20T18:29:59Z" }); return r.fulfill({ json: { id: "w1" } }); });
  await page.route("**/teams/t1/e-way-bills/w1/cancel", (r) => { calls.cancel = r.request().postDataJSON(); Object.assign(bill, { status: "cancelled", cancelReason: 1, cancelRemarks: "Raised twice" }); return r.fulfill({ json: { id: "w1" } }); });
  await page.route("**/teams/t1/e-way-bills/w1/reset", (r) => { Object.assign(bill, { status: "draft", billNo: "", ewayDate: null, validTill: null, cancelReason: null, cancelRemarks: "" }); return r.fulfill({ json: { id: "w1" } }); });
  const stage = page.locator('[aria-current="step"]');
  await page.goto("/app/e-way-bill/w1");
  await expect(page.getByRole("heading", { name: "e-Way bill (pending)" })).toBeVisible();
  await expect(stage).toHaveText("Pending");
  for (const h of ["Document details", "Address details", "Transporter details", "Transportation details (Part B)"]) await expect(page.getByRole("heading", { name: h })).toBeVisible();
  // the error block is on top and Download / Generate are blocked
  const block = page.getByRole("alert").filter({ hasText: "Fix these before you download or generate" });
  await expect(block).toContainText("Bill to Mehta Fabrics: pincode is required and should be 6 digits.");
  await expect(block.getByRole("link", { name: "Fix it" })).toHaveAttribute("href", edit);
  await expect(page.getByRole("button", { name: "Download content JSON" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Mark as generated" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Print challan" }).or(page.getByRole("link", { name: "Print challan" }))).toBeVisible();
  await expect(page.getByRole("link", { name: "Print", exact: true })).toHaveCount(0);   // Print only once generated
  // a missing pincode is typed right here and saved on the party: the block is gone
  await page.route(`**/teams/t1/parties/${BUYER}`, (r) => { calls.party = r.request().postDataJSON(); bill.billTo.pincode = "411001"; bill.shipTo.pincode = "411001"; return r.fulfill({ json: { id: BUYER } }); });
  await block.getByLabel("Pincode").fill("411001");
  await block.getByRole("button", { name: "Save pincode" }).click();
  await expect.poll(() => calls.party).toEqual({ pincode: "411001" });
  await expect(block).toHaveCount(0);
  // Part B follows the mode: vehicle for road, RR no for rail
  await page.getByLabel("Vehicle number").fill("gj05ab4412");
  await page.getByLabel("Distance (km)").fill("120");
  // nothing is saved while typing: Save changes sends it, and until then the bill cannot be downloaded or marked
  await expect(page.getByText("You have changes that are not saved yet. Press Save changes.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download content JSON" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Mark as generated" })).toBeDisabled();
  expect(calls.patch).toBeUndefined();
  const save = page.getByRole("button", { name: "Save changes" });
  await save.click();
  await expect.poll(() => calls.patch).toMatchObject({ vehicleNo: "GJ05AB4412", distanceKm: 120 });
  await expect(save).toHaveCount(0);
  await choose(page, "Transportation mode", "Rail");
  await expect(page.getByLabel("RR no", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Vehicle number")).toHaveCount(0);
  await choose(page, "Transportation mode", "Ship or ship cum road/rail");
  await expect(page.getByLabel("Vehicle type")).toHaveText("Over dimensional cargo");
  await choose(page, "Transportation mode", "By road");
  await choose(page, "Vehicle type", "Regular");
  // ship to is its own address, defaulting to bill to
  await page.getByRole("checkbox", { name: /Same as bill to/ }).uncheck();
  await page.getByLabel("Ship to pincode").fill("421302");
  await save.click();
  await expect.poll(() => (calls.patch as { shipTo?: { pincode: string } }).shipTo?.pincode).toBe("421302");
  await page.getByRole("checkbox", { name: /Same as bill to/ }).check();
  await save.click();
  await expect.poll(() => (calls.patch as { shipTo?: unknown }).shipTo).toBeNull();
  await expect(save).toHaveCount(0);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download content JSON" }).click()]);
  expect(dl.suggestedFilename()).toBe("EWB-INV-0452.json");
  // Mark as generated with the portal's number
  await page.getByRole("button", { name: "Mark as generated" }).click();
  const gen = page.getByRole("dialog", { name: "Record the portal number" });
  await gen.getByLabel("E-way bill number").fill("123");
  await gen.getByRole("button", { name: "Save portal number" }).click();
  await expect(gen.getByText("The e-way bill number has 12 digits.")).toBeVisible();
  await gen.getByLabel("E-way bill number").fill("291005551234");
  await gen.getByLabel("E-way bill date").fill("2026-12-05");
  await gen.getByLabel("Valid upto").fill("2026-12-20");
  await gen.getByRole("button", { name: "Save portal number" }).click();
  await expect(gen.getByText(/Valid upto is too far: 120 km allows 1 day, up to/)).toBeVisible();
  await gen.getByLabel("Valid upto").fill("2026-12-06");
  await gen.getByRole("button", { name: "Save portal number" }).click();
  await expect.poll(() => calls.number).toMatchObject({ billNo: "291005551234", ewayDate: "2026-12-05", validTill: "2026-12-06" });
  await expect(stage).toHaveText("Generated");
  await expect(page.getByRole("heading", { name: "e-Way bill 291005551234" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark as generated" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download content JSON" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Print", exact: true })).toHaveAttribute("href", "/app/e-way-bill/w1/print?kind=ewb");
  await expect(page.getByLabel("Vehicle number")).toHaveJSProperty("readOnly", true);
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
  // Cancel with Odoo's reasons
  await page.getByRole("button", { name: "Cancel e-way bill" }).click();
  const cd = page.getByRole("dialog", { name: "Cancel e-way bill" });
  await cd.getByRole("button", { name: /^Cancel reason/ }).click();
  await expect(cd.getByRole("option")).toHaveText(["Duplicate", "Data entry mistake", "Order cancelled", "Others"]);
  await expect(cd.getByText(/within 24 hours/)).toBeVisible();
  await cd.getByRole("option", { name: "Duplicate" }).click();
  await cd.getByLabel("Cancel remarks").fill("Raised twice");
  await cd.getByRole("button", { name: "Cancel e-way bill" }).click();
  await expect.poll(() => calls.cancel).toEqual({ reason: 1, remarks: "Raised twice" });
  await expect(stage).toHaveText("Cancelled");
  await expect(page.getByRole("heading", { name: "Cancel details" })).toBeVisible();
  await expect(page.getByText("Also cancel it on the e-way bill portal")).toBeVisible();
  await clean(page);
  // Reset to pending clears the number and the cancel details
  await page.getByRole("button", { name: "Reset to pending" }).click();
  await page.getByRole("dialog", { name: "Reset to pending" }).getByRole("button", { name: "Reset to pending" }).click();
  await expect(stage).toHaveText("Pending");
  await expect(page.getByRole("heading", { name: "Cancel details" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark as generated" })).toBeEnabled();
  await clean(page);
});

test("e-Way bill print: the e-way bill sheet only once generated, the challan any time", async ({ page }) => {
  await boot(page);
  const bill = mkBill();
  await page.route("**/teams/t1/e-way-bills/w1", (r) => r.fulfill({ json: bill }));
  await page.route("**/teams/t1/company", (r) => r.fulfill({ json: { legalName: "Aura Textiles", phone: "9800000000" } }));
  await page.goto("/app/e-way-bill/w1/print?kind=ewb");
  await expect(page.getByText("Please generate the e-way bill to print it.")).toBeVisible();
  await page.goto("/app/e-way-bill/w1/print");
  await expect(page.getByText("Delivery challan / e-way bill details")).toBeVisible();
  Object.assign(bill, { status: "active", billNo: "291005551234", ewayDate: today, validTill: "2026-12-20T18:29:59Z", vehicleNo: "GJ05AB4412" });
  await page.goto("/app/e-way-bill/w1/print?kind=ewb");
  const sheet = page.getByTestId("ewb-sheet");
  for (const t of ["E-WAY BILL Details", "Address Details", "Goods Details", "Transportation Details", "Vehicle Details", "291005551234", "6.00 + 6.00 + 0.00 + 0.00 + NE", "Total Inv. Amt"]) await expect(sheet.getByText(t).first()).toBeVisible();
  await expect(sheet.getByRole("img", { name: "Barcode 291005551234" })).toBeVisible();
});
