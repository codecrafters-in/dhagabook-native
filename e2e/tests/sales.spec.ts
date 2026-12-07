import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// S6 UI (S6-AT-05). API mocked; money rules are proven by the API integration tests and the shared unit tests.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const godowns = [{ id: "g1", name: "Main godown", sort: 0, archived: false }];
const item = { variantId: "v1", sku: "K1-S", label: "K-1 · S", rate: 1000, taxPct: 5, stock: 100 };
const doc = (o: object = {}) => ({ id: "d1", kind: "invoice", book: "gst", number: "FT/26-27/0001", status: "confirmed", partyId: "p1", partyName: "Raj Textiles", date: "2026-12-07", total: 10500, pairId: null, subtotal: 10000, tax: 500, cgst: 250, sgst: 250, igst: 0, roundOff: 0, dueDate: null, placeOfSupply: null, chPercent: null, parentId: null, cancelReason: "", note: "", lines: [{ id: "l1", variantId: "v1", sku: "K1-S", label: "K-1 · S", qty: 10, rate: 1000, taxPct: 5, taxable: 10000, tax: 500 }], related: [], credited: {}, ...o });

async function boot(page: Page, ch = false) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch, chManager: ch }] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: godowns }));
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [{ id: "p1", name: "Raj Textiles", kinds: ["customer"], phone: "9", city: "Surat", gstin: "", archived: false }] }));
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: [item] }));
}
async function fillInvoice(page: Page) {
  await page.getByLabel("Customer").fill("raj");
  await page.getByRole("option", { name: /Raj Textiles/ }).click();
  await page.getByLabel("Add item").fill("k-1");
  await page.getByRole("option", { name: /K-1 · S/ }).click();
}

test("invoice form: adding items updates totals at once, no server call until Save", async ({ page }) => {
  await boot(page);
  let calls = 0;
  await page.route("**/teams/t1/sales/invoices", (r) => { calls++; return r.fulfill({ status: 201, json: doc() }); });
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: doc() }));
  await page.goto("/app/sales/new?kind=invoice");
  await fillInvoice(page);
  await page.getByLabel("Quantity of K1-S").fill("10");
  await expect(page.getByTestId("total")).toHaveText("10,500.00");
  expect(calls).toBe(0);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
  await page.getByRole("button", { name: "Issue invoice" }).click();
  await expect(page).toHaveURL(/\/app\/sales\/d1$/);
  expect(calls).toBe(1);
});

test("a failed save keeps the form, shows the reason, and the retry sends the same Idempotency-Key", async ({ page }) => {
  await boot(page);
  const keys: string[] = []; let n = 0;
  await page.route("**/teams/t1/sales/invoices", (r) => { keys.push(r.request().headers()["idempotency-key"] ?? ""); n++; return n === 1 ? r.abort() : r.fulfill({ status: 201, json: doc() }); });
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: doc() }));
  await page.goto("/app/sales/new?kind=invoice");
  await fillInvoice(page);
  await page.getByRole("button", { name: "Issue invoice" }).click();
  await expect(page.locator("p[role=alert]")).toContainText(/will not make a second bill/);
  await expect(page.getByLabel("Quantity of K1-S")).toBeVisible();
  await page.getByRole("button", { name: "Issue invoice" }).click();
  await expect(page).toHaveURL(/\/app\/sales\/d1$/);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
});

test("split: 40% CH share shows the GST bill and the CH bill totals", async ({ page }) => {
  await boot(page, true);
  await page.goto("/app/sales/new?kind=invoice");
  await fillInvoice(page);
  await page.getByLabel("Quantity of K1-S").fill("10");
  await page.getByLabel(/CH share/).fill("40");
  await expect(page.getByTestId("total")).toHaveText("6,300.00");
  await expect(page.getByTestId("ch-total")).toHaveText("4,000.00");
});

test("a clerk without CH is not offered Book or CH share", async ({ page }) => {
  await boot(page, false);
  await page.goto("/app/sales/new?kind=invoice");
  await expect(page.getByLabel("Customer")).toBeVisible();
  await expect(page.getByLabel(/CH share/)).toHaveCount(0);
  await expect(page.getByLabel("Book")).toHaveCount(0);
});

test("invoice view: cancel needs a reason and shows the server's refusal", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: doc() }));
  await page.route("**/teams/t1/sales/docs/d1/cancel", (r) => r.fulfill({ status: 409, json: { statusCode: 409, message: "Cancel the CH bill first" } }));
  await page.goto("/app/sales/d1");
  await page.getByRole("button", { name: "Cancel invoice" }).click();
  await page.getByLabel("Reason").fill("customer changed mind");
  await page.getByRole("button", { name: "Confirm cancel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Cancel the CH bill first" })).toBeVisible();
});

test("sales list shows rows and filters by type", async ({ page }) => {
  await boot(page);
  const kinds: string[] = [];
  await page.route("**/teams/t1/sales/docs?*", (r) => { kinds.push(new URL(r.request().url()).searchParams.get("kind") ?? ""); return r.fulfill({ json: { items: [doc()], nextCursor: null } }); });
  await page.goto("/app/sales");
  await expect(page.getByRole("link", { name: "FT/26-27/0001" })).toBeVisible();
  await page.getByRole("button", { name: "Quotations" }).click();
  await expect.poll(() => kinds.at(-1)).toBe("quotation");
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});
