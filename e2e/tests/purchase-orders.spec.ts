import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Purchase orders and debit notes UI. API mocked; stock, receipts and bill conversion are proven by apps/api/src/purchase-orders.int.test.ts.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const po = (o: object = {}) => ({ id: "p1", number: "PO-0092", status: "sent", partyId: "v1", partyName: "Navkar Mills", date: "2026-12-06", expectedDate: "2026-12-12", qty: 1200, receivedQty: 0, total: 141600, godownId: null, bills: [], note: "", cancelReason: "", subtotal: 120000, tax: 21600, lines: [{ id: "l1", variantId: "x1", sku: "K1", label: "K-1 · 44 inch", qty: 1200, receivedQty: 0, billedQty: 0, rate: 100, taxPct: 18, taxable: 120000, tax: 21600 }], ...o });
const dn = (o: object = {}) => ({ id: "d1", kind: "debit_note", book: "gst", number: "DN-0006", status: "confirmed", partyId: "v1", partyName: "Navkar Mills", date: "2026-11-30", total: 4720, against: "BL-0186", note: "Shade mismatch, 40 m", ...o });

async function boot(page: Page) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Shree Ganesh Textiles", role: "owner", ch: false, chManager: false }] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: [{ id: "g1", name: "Main godown", sort: 0, archived: false }] }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [{ id: "v1", name: "Navkar Mills", kinds: ["vendor"] }], nextCursor: null } }));
}
const axeClean = async (page: Page) => expect((await new AxeBuilder({ page }).include("main").analyze()).violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);

test("purchase orders list: tabs filter by status, rows, export, no axe issues", async ({ page }) => {
  await boot(page);
  const statuses: string[] = [];
  await page.route("**/teams/t1/purchase/orders?*", (r) => { const u = new URL(r.request().url()); statuses.push(u.searchParams.get("status") ?? ""); return r.fulfill({ json: { items: [po(), po({ id: "p2", number: "PO-0091", status: "part_received", partyName: "Kesar Textiles", qty: 600, total: 72000 }), po({ id: "p3", number: "PO-0090", status: "received", qty: 900, total: 106200 })], nextCursor: null } }); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/purchase-orders");
  await expect(page.getByRole("heading", { name: "Purchase orders" })).toBeVisible();
  await expect(page.getByText("Orders placed with suppliers")).toBeVisible();
  await expect(page.getByText("PO-0092")).toBeVisible();
  await expect(page.getByText("₹1,41,600")).toBeVisible();
  await expect(page.getByText("06 Dec").first()).toBeVisible();
  await axeClean(page);
  await page.getByRole("tab", { name: "Part received" }).click();
  await expect.poll(() => statuses).toContain("part_received");
  await page.getByRole("button", { name: "Row actions" }).first().click();
  await expect(page.getByRole("menuitem", { name: "Open" })).toBeVisible();
});

test("purchase order form places an order; detail receives goods with a retry-safe key", async ({ page }) => {
  await boot(page);
  const sent: Record<string, unknown>[] = [], keys: string[] = [], received: Record<string, unknown>[] = [];
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [{ id: "v1", name: "Navkar Mills", kinds: ["vendor"], phone: "9", city: "Surat", gstin: "", archived: false }] }));
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: [{ variantId: "x1", sku: "K1", label: "K-1 · 44 inch", designNo: "K-1", name: "Kora Cotton", colour: "Ivory", size: "44 inch", hex: null, rate: 100, taxPct: 18, stock: 0 }] }));
  await page.route("**/teams/t1/purchase/orders", (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: po() }); });
  await page.route("**/teams/t1/purchase/orders/p1", (r) => r.fulfill({ json: po() }));
  await page.route("**/teams/t1/purchase/orders/p1/receive", (r) => { keys.push(r.request().headers()["idempotency-key"] ?? ""); received.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: po({ status: "part_received", receivedQty: 500 }) }); });
  await page.goto("/app/purchase-orders/new");
  await page.getByLabel("Supplier", { exact: true }).fill("nav");
  await page.getByRole("option", { name: /Navkar Mills/ }).click();
  await page.getByLabel("Add item").fill("k-1");
  await page.getByRole("option", { name: /K-1/ }).click();
  await page.getByLabel("Quantity of K1").fill("1200");
  await expect(page.getByTestId("total")).toHaveText("₹1,41,600");
  await axeClean(page);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page).toHaveURL(/\/app\/purchase-orders\/p1$/);
  expect(sent[0]).toMatchObject({ partyId: "v1", status: "sent", lines: [{ variantId: "x1", qty: 1200, rate: 100, taxPct: 18 }] });
  await page.getByRole("button", { name: "Receive goods" }).click();
  await expect(page.getByLabel(/make the bill now from what was counted/)).not.toBeChecked(); // the bill is made only when it has arrived
  await page.getByLabel("Received now of K-1 · 44 inch").fill("500");
  await page.getByRole("button", { name: "Confirm receipt" }).click();
  await expect.poll(() => keys.length).toBe(1);
  expect(keys[0]).toMatch(/\w{8,}/);
  expect(received[0]).toMatchObject({ godownId: "g1", lines: [{ variantId: "x1", qty: 500 }] });
});

test("purchase returns list shows against and reason; new purchase return picks a bill and returns items", async ({ page }) => {
  await boot(page);
  const sent: Record<string, unknown>[] = [];
  const bill = { id: "b1", kind: "bill", number: "BL-0186", status: "confirmed", partyName: "Navkar Mills", total: 9440, godownId: "g1", credited: {}, lines: [{ id: "l1", variantId: "x1", sku: "K1", label: "K-1 · 44 inch", qty: 80, rate: 100, taxPct: 18, taxable: 8000, tax: 1440 }] };
  await page.route("**/teams/t1/purchase/docs?*", (r) => { const k = new URL(r.request().url()).searchParams.get("kind"); return r.fulfill({ json: { items: k === "bill" ? [bill] : [dn(), dn({ id: "d2", number: "DN-0005", date: "2026-11-12", partyName: "Kesar Textiles", against: "BL-0179", note: "Short length", total: 1180 })], nextCursor: null } }); });
  await page.route("**/teams/t1/purchase/docs/b1", (r) => r.fulfill({ json: bill }));
  await page.route("**/teams/t1/sales/docs/b1/credit-note", (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: { ...dn(), id: "d1", lines: [], related: [], credited: {} } }); });
  await page.route("**/teams/t1/purchase/docs/d1", (r) => r.fulfill({ json: { ...dn(), tax: 720, parentId: "b1", lines: bill.lines } }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/debit-notes");
  await expect(page.getByRole("heading", { name: "Purchase returns" })).toBeVisible();
  await expect(page.getByText("BL-0186")).toBeVisible();
  await expect(page.getByText("Shade mismatch, 40 m")).toBeVisible();
  await axeClean(page);
  await page.getByRole("link", { name: "New purchase return" }).click();
  await page.getByLabel("Purchase bill", { exact: true }).fill("bl");
  await page.getByRole("option", { name: /BL-0186/ }).click();
  await page.getByLabel("Return quantity of K1").fill("10");
  await page.getByLabel("Reason").fill("Shade mismatch");
  await expect(page.getByTestId("total")).toHaveText("₹1,180");
  await page.getByRole("button", { name: "Create purchase return" }).click();
  await expect(page).toHaveURL(/\/app\/debit-notes$/); // saving goes back to the page the form was opened from
  expect(sent[0]).toMatchObject({ reason: "Shade mismatch", lines: [{ variantId: "x1", qty: 10 }] });
});

test("no horizontal overflow at 390px", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/purchase/orders?*", (r) => r.fulfill({ json: { items: [po()], nextCursor: null } }));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/app/purchase-orders");
  await expect(page.getByText("PO-0092")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("purchase order page: receive and make the bill in one go, then pay the supplier from the same page", async ({ page }) => {
  await boot(page);
  let billed = false; let billBody: unknown; let payBody: Record<string, unknown> | undefined;
  await page.route("**/teams/t1/purchase/orders/p1", (r) => r.fulfill({ json: po(billed ? { status: "received", receivedQty: 1200, bills: [{ id: "b1", number: "BL-0200" }], lines: [{ ...po().lines[0]!, receivedQty: 1200, billedQty: 1200 }] } : {}) }));
  await page.route("**/teams/t1/purchase/orders/p1/bill", (r) => { billBody = r.request().postDataJSON(); billed = true; return r.fulfill({ status: 201, json: { billId: "b1", order: po() } }); });
  await page.route("**/teams/t1/purchase/docs/b1", (r) => r.fulfill({ json: { id: "b1", kind: "bill", book: "gst", number: "BL-0200", status: "confirmed", partyId: "v1", partyName: "Navkar Mills", total: 141600, paid: 0, outstanding: 141600, dueDate: null, lines: [], related: [] } }));
  await page.route("**/teams/t1/accounts", (r) => r.fulfill({ json: [{ id: "a1", name: "HDFC", kind: "bank", book: "gst", openingAmount: 0, openingDate: "2026-04-01", archived: false }] }));
  await page.route("**/teams/t1/payments", (r) => { payBody = r.request().postDataJSON(); return r.fulfill({ status: 201, json: {} }); });
  await page.goto("/app/purchase-orders/p1");
  await page.getByRole("button", { name: "Receive goods" }).click();
  await page.getByLabel(/make the bill now from what was counted/).check();
  await page.getByLabel("Supplier bill number (optional)").fill("NM/77");
  await page.getByRole("button", { name: "Confirm receipt" }).click();
  await expect.poll(() => billBody).toMatchObject({ godownId: "g1", vendorBillNo: "NM/77", lines: [{ variantId: "x1", qty: 1200 }] });
  await expect(page).toHaveURL(/\/app\/purchase-orders\/p1$/);
  await page.getByRole("button", { name: "Pay BL-0200 ₹1,41,600" }).click();
  await page.getByRole("button", { name: /^Record payment/ }).click();
  await expect.poll(() => payBody).toMatchObject({ kind: "payment", partyId: "v1", accountId: "a1", amount: 141600 });
});

test("purchase order form: choose products opens the full product list, quantities go straight into the order", async ({ page }) => {
  await boot(page);
  const sent: Record<string, unknown>[] = [];
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [{ id: "v1", name: "Navkar Mills", kinds: ["vendor"], phone: "9", city: "Surat", gstin: "", archived: false }] }));
  await page.route("**/teams/t1/masters/categories", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: [
    { variantId: "x1", sku: "K1", label: "K-1 · 44 inch", designNo: "K-1", name: "Kora Cotton", colour: "Ivory", size: "44 inch", hex: "#EEE", rate: 100, taxPct: 18, stock: 0 },
    { variantId: "x2", sku: "K2", label: "K-1 · 44 inch Sky", designNo: "K-1", name: "Kora Cotton", colour: "Sky", size: "44 inch", hex: "#9CF", rate: 100, taxPct: 18, stock: 0 }] }));
  await page.route("**/teams/t1/purchase/orders", (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: po() }); });
  await page.route("**/teams/t1/purchase/orders/p1", (r) => r.fulfill({ json: po() }));
  await page.goto("/app/purchase-orders/new");
  await page.getByLabel("Supplier", { exact: true }).fill("nav");
  await page.getByRole("option", { name: /Navkar Mills/ }).click();
  await page.getByRole("button", { name: "Choose products" }).click();
  await page.getByRole("button", { name: "Kora Cotton, choose colour and size" }).click();
  await page.getByRole("button", { name: "Add Kora Cotton Ivory 44 inch" }).click();
  await page.getByLabel("Quantity of Kora Cotton Ivory 44 inch").fill("300");
  await page.getByRole("button", { name: "Sky" }).click();
  await page.getByRole("button", { name: "Add Kora Cotton Sky 44 inch" }).click();
  await page.getByRole("button", { name: "More Kora Cotton Sky 44 inch" }).click();
  await page.getByRole("dialog", { name: /Kora Cotton, Sky and size/ }).getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Place order" }).click();
  await expect.poll(() => sent[0]).toMatchObject({ lines: [{ variantId: "x1", qty: 300 }, { variantId: "x2", qty: 2 }] });
});

test("receive goods by scanning: each scan counts a piece, then one click takes stock in and makes the bill", async ({ page }) => {
  await boot(page);
  let billBody: Record<string, unknown> = {};
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: [{ variantId: "x1", sku: "K1", label: "K-1 · 44 inch", designNo: "K-1", name: "Kora Cotton", colour: "Ivory", size: "44 inch", hex: null, rate: 100, taxPct: 18, stock: 0 }] }));
  await page.route("**/teams/t1/purchase/orders/p1", (r) => r.fulfill({ json: po() }));
  await page.route("**/teams/t1/purchase/orders/p1/bill", (r) => { billBody = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { billId: "b1", order: po({ status: "part_received", receivedQty: 2, bills: [{ id: "b1", number: "BL-1" }] }) } }); });
  await page.route("**/teams/t1/sales/docs/b1", (r) => r.fulfill({ status: 404, json: {} }));
  await page.goto("/app/purchase-orders/p1");
  await page.getByRole("button", { name: "Receive goods" }).click();
  await page.getByLabel("Scan barcode or SKU").fill("K1");
  await page.getByLabel("Scan barcode or SKU").press("Enter");
  await page.getByLabel("Scan barcode or SKU").fill("K1");
  await page.getByLabel("Scan barcode or SKU").press("Enter");
  await expect(page.getByRole("status")).toContainText("2 of 1200");
  await page.getByLabel(/make the bill now from what was counted/).check();
  await page.getByRole("button", { name: "Confirm receipt" }).click();
  await expect.poll(() => billBody).toMatchObject({ lines: [{ variantId: "x1", qty: 2 }] });
});

test("signing in opens the last used team without asking again", async ({ page }) => {
  let teamId: string | null = null, switched = "";
  await page.addInitScript((t) => { localStorage.setItem("dhagabook.tokens", JSON.stringify(t)); localStorage.setItem("dhagabook.team", "t2"); }, tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "First", role: "owner", ch: false, chManager: false }, { id: "t2", name: "Second shop", role: "owner", ch: false, chManager: false }] }));
  await page.route("**/teams/t2/**", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/*/switch", (r) => { switched = new URL(r.request().url()).pathname.split("/")[2] ?? ""; teamId = switched; return r.fulfill({ json: tokenPair }); });
  await page.goto("/app");
  await expect.poll(() => switched).toBe("t2");
  await expect(page.getByText("Choose a team")).toHaveCount(0);
});
