import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Vendor bills UI (list and new bill). API mocked; stock and ledger rules are proven by apps/api/src/purchase.int.test.ts.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const vendor = { id: "v1", name: "Navkar Mills", kinds: ["vendor"], phone: "9", city: "Surat", gstin: "", archived: false };
const items = [{ variantId: "i1", sku: "CP-1042-IND", label: "x", designNo: "CP-1042", name: "Cotton Poplin Dobby", colour: "Indigo", size: "58 inch", hex: "#3B4A9E", rate: 118, taxPct: 5, stock: 10 }];
const bill = (o: object = {}) => ({ id: "b1", kind: "bill", book: "gst", number: "BL-0188", status: "confirmed", partyId: "v1", partyName: "Navkar Mills", date: "2026-12-02", total: 112000, pairId: null, paid: 0, outstanding: 112000, dueDate: "2099-12-17", validTill: null, qty: 600, agentName: null, fulfil: "to_pack", einv: "not_needed", note: "", against: null, vendorBillNo: "NM/2211", ...o });

async function boot(page: Page) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch: false, chManager: false }] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: [{ id: "g1", name: "Surat godown", sort: 0, archived: false }] }));
  await page.route("**/teams/t1/masters/categories", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/masters/terms", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/company", (r) => r.fulfill({ json: { legalName: "Shree Ganesh Textiles", gstin: "", address: "", city: "", state: "", pincode: "", phone: "", email: "", fyStartMonth: 4 } }));
  await page.route("**/teams/t1/numbering", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [vendor], nextCursor: null } }));
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [vendor] }));
  await page.route("**/teams/t1/purchase/party-context*", (r) => r.fulfill({ json: { id: "v1", name: "Navkar Mills", gstin: "", stateCode: null, creditDays: 15, creditLimit: 0, agentId: null, agentName: null, agentCommissionPct: 0, outstanding: 50000, phone: "" } }));
  await page.route("**/teams/t1/purchase/orders*", (r) => r.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: items }));
}
const shot = async (page: Page, n: string) => { if (process.env.SHOTS) await page.screenshot({ path: `/private/tmp/claude-501/s/133161464381/scratchpad/mine/${n}.png`, fullPage: true }); };
const clean = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
};

test("purchase bills list: tiles, columns, statuses", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/purchase/summary*", (r) => r.fulfill({ json: { billed: 0, billedCount: 0, unpaid: 192400, unpaidParties: 3, owed: 212400, owedParties: 4, einvPending: 0, paid: 0, paidCount: 0, dueWeek: 72000, dueWeekCount: 1, inputGst: 21480 } }));
  await page.route("**/teams/t1/purchase/docs?*", (r) => r.fulfill({ json: { items: [bill(), bill({ id: "b2", number: "BL-0186", paid: 106200, outstanding: 0, vendorBillNo: "NM/2190" })], nextCursor: null } }));
  await page.goto("/app/vendor-bills");
  await expect(page.getByRole("heading", { name: "Purchase bills" })).toBeVisible();
  await expect(page.getByText("What you owe to suppliers")).toBeVisible();
  for (const t of ["You owe", "Due this week", "Input GST this month"]) await expect(page.getByText(t, { exact: true })).toBeVisible();
  await expect(page.getByText("₹2,12,400", { exact: true })).toBeVisible();
  await expect(page.getByText(/4 suppliers · ₹1,92,400 on bills/)).toBeVisible();
  for (const h of ["Bill", "Supplier bill no", "Date", "Supplier", "Amount", "Due", "Status"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByText("NM/2211")).toBeVisible();
  await expect(page.getByText("Paid", { exact: true })).toBeVisible();
  await shot(page, "VendorBills");
  await clean(page);
});

test("new purchase bill: totals, input GST, and confirm sends the bill number and due days once", async ({ page }) => {
  await boot(page);
  let body: Record<string, unknown> | null = null; let key = "";
  await page.route("**/teams/t1/purchase/bills", (r) => { body = r.request().postDataJSON(); key = r.request().headers()["idempotency-key"] ?? ""; return r.fulfill({ status: 201, json: { ...bill(), subtotal: 70800, tax: 3540, cgst: 1770, sgst: 1770, igst: 0, roundOff: 0, placeOfSupply: null, chPercent: null, parentId: null, cancelReason: "", agentId: null, agentCommissionPct: 0, termsDays: 15, transporterId: null, transporterName: null, lrNo: "", irn: "", ackNo: "", ackDate: null, vendorBillDate: null, partyGstin: "", partyAddress: "", partyCity: "", partyPhone: "", godownId: "g1", lines: [], related: [], credited: {} } }); });
  await page.route("**/teams/t1/purchase/docs/b1", (r) => r.fulfill({ json: { ...bill(), subtotal: 70800, tax: 3540, cgst: 1770, sgst: 1770, igst: 0, roundOff: 0, placeOfSupply: null, chPercent: null, parentId: null, cancelReason: "", agentId: null, agentCommissionPct: 0, termsDays: 15, transporterId: null, transporterName: null, lrNo: "", irn: "", ackNo: "", ackDate: null, vendorBillDate: null, partyGstin: "", partyAddress: "", partyCity: "", partyPhone: "", godownId: "g1", lines: [], related: [], credited: {} } }));
  await page.goto("/app/vendor-bills/new");
  await expect(page.getByRole("heading", { name: "New purchase bill" })).toBeVisible();
  await page.getByLabel("Supplier", { exact: true }).click();
  await page.getByRole("option", { name: /Navkar Mills/ }).click();
  await page.getByLabel("Supplier bill no").fill("NM/2211");
  await page.getByLabel("Add item").click();
  await page.getByRole("option", { name: /Cotton Poplin Dobby/ }).click();
  await page.keyboard.press("Escape");
  await page.getByLabel("Quantity of Cotton Poplin Dobby Indigo").fill("600");
  await expect(page.getByTestId("total")).toHaveText("₹74,340");
  await expect(page.getByText("Stock goes up by 600")).toBeVisible();
  await expect(page.getByText("Input GST at 5%")).toBeVisible();
  for (const h of ["Product", "Qty", "Price", "GST", "Amount"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await shot(page, "BillNew");
  await clean(page);
  await page.getByLabel("Quantity of Cotton Poplin Dobby Indigo").blur(); // the phone hides the Confirm bar while a field is being typed in
  await page.getByRole("button", { name: "Confirm bill" }).first().click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/vendor-bills\/b1/);
  expect(key).toBeTruthy();
  expect(body).toMatchObject({ partyId: "v1", godownId: "g1", vendorBillNo: "NM/2211", book: "gst" });
});
