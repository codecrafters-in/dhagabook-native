import { expect, test } from "@playwright/test";
import { boot, clean, SHOTS } from "./ext-helpers";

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
  await page.screenshot({ path: `${SHOTS}/GSTR1.png` });
  await clean(page);
});

test("GSTR-3B and HSN summary render from the API", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/reports/gstr3b*", (r) => r.fulfill({ json: { month: "2026-11", due: "2026-12-20", outward: { taxable: 16000, igst: 0, cgst: 750, sgst: 750 }, itc: { taxable: 5000, igst: 0, cgst: 300, sgst: 300 }, payable: { igst: 0, cgst: 450, sgst: 450, total: 900 } } }));
  await page.route("**/teams/t1/reports/hsn-summary*", (r) => r.fulfill({ json: { month: "2026-11", rows: [{ hsn: "6204", description: "Kurta", qty: 10, taxable: 10000, rate: 12, igst: 0, cgst: 600, sgst: 600 }], totals: { qty: 10, taxable: 10000, igst: 0, cgst: 600, sgst: 600 } } }));
  await page.goto("/app/gstr-3b");
  await expect(page.getByTestId("g3-pay")).toContainText("₹900");
  await clean(page);
  await page.goto("/app/hsn-summary");
  await expect(page.getByTestId("hsn-taxable")).toContainText("₹10,000");
  await expect(page.getByRole("cell", { name: "6204" })).toBeVisible();
  await clean(page);
});

test("e-Invoice: select two, the dialog says no GSP is connected and queues them", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/e-invoices?*", (r) => r.fulfill({ json: einv }));
  let body = "";
  await page.route("**/teams/t1/e-invoices", (r) => { body = r.request().postData() ?? ""; return r.fulfill({ json: { queued: 2, gspConnected: false } }); });
  await page.goto("/app/e-invoice");
  await expect(page.getByTestId("einv-pending")).toContainText("2");
  await page.getByRole("checkbox", { name: "Select all" }).check();
  await page.screenshot({ path: `${SHOTS}/EInvoice.png` });
  await page.getByRole("button", { name: "Create for 2 selected" }).click();
  const dlg = page.getByRole("dialog", { name: "Create e-invoice for 2 invoices" });
  await expect(dlg.getByText(/No provider is connected/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/EInvoice-Generate.png` });
  await dlg.getByRole("button", { name: "Save request" }).click();
  await expect(dlg.getByText(/stay queued/)).toBeVisible();
  expect(JSON.parse(body)).toEqual({ docIds: ["d1", "d2"] });
  await clean(page);
});

test("e-Way bill: list and make dialog", async ({ page }) => {
  await boot(page);
  const row = { id: "w1", billNo: "", docId: "d2", invoice: "INV-0452", party: "Mehta Fabrics", vehicleNo: "GJ05AB4412", validTill: null, status: "draft", transporter: "Shree Roadlines", mode: "road", distanceKm: 280, fromPlace: "Surat", toPlace: "Mumbai", total: 45302, madeOn: new Date().toISOString().slice(0, 10) };
  await page.route("**/teams/t1/e-way-bills", (r) => r.request().method() === "GET" ? r.fulfill({ json: { rows: [row], active: 1, endingToday: 0, madeThisMonth: 1, gspConnected: false } }) : r.fulfill({ json: { id: "w2" } }));
  await page.route("**/teams/t1/e-way-bills/invoice-options", (r) => r.fulfill({ json: [{ id: "d2", number: "INV-0452", party: "Mehta Fabrics", total: 45302 }] }));
  await page.goto("/app/e-way-bill/new");
  await expect(page.getByRole("cell", { name: "Awaiting GSP" })).toBeVisible();
  const dlg = page.getByRole("dialog", { name: "Make e-way bill" });
  await dlg.getByLabel("Invoice").selectOption("d2");
  await expect(dlg.getByLabel("Goods value")).toHaveValue("₹45,302");
  await dlg.getByLabel("Distance").fill("280");
  await expect(dlg.getByText(/This trip: 2 days/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/EWayBill-New.png` });
  await clean(page);
});
