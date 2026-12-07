import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// S10 UI. API mocked; stock-in, split and debit-note rules are proven by apps/api/src/purchase.int.test.ts.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const bill = (o: object = {}) => ({ id: "b1", kind: "bill", book: "gst", number: "FT/PB/26-27/0001", status: "confirmed", partyId: "v1", partyName: "Surat Mills", date: "2026-12-08", total: 5600, pairId: null, subtotal: 5000, tax: 600, cgst: 300, sgst: 300, igst: 0, roundOff: 0, dueDate: null, placeOfSupply: null, chPercent: null, parentId: null, cancelReason: "", note: "Vendor bill V-1", lines: [{ id: "l1", variantId: "v1", sku: "K1-S", label: "K-1 · S", qty: 10, rate: 500, taxPct: 12, taxable: 5000, tax: 600 }], related: [], credited: {}, ...o });

async function boot(page: Page) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch: false, chManager: false }] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: [{ id: "g1", name: "Main godown", sort: 0, archived: false }] }));
}

test("purchase bill form: vendor search, cost price, vendor bill number, retry-safe save", async ({ page }) => {
  await boot(page);
  const kinds: string[] = [], purchaseFlags: string[] = [], sent: { body: Record<string, unknown>; key: string }[] = []; let n = 0;
  await page.route("**/teams/t1/parties/search*", (r) => { kinds.push(new URL(r.request().url()).searchParams.get("kind") ?? ""); return r.fulfill({ json: [{ id: "v1", name: "Surat Mills", kinds: ["vendor"], phone: "9", city: "Surat", gstin: "", archived: false }] }); });
  await page.route("**/teams/t1/sales/items*", (r) => { purchaseFlags.push(new URL(r.request().url()).searchParams.get("purchase") ?? ""); return r.fulfill({ json: [{ variantId: "v1", sku: "K1-S", label: "K-1 · S", rate: 500, taxPct: 12, stock: 0 }] }); });
  await page.route("**/teams/t1/purchase/bills", (r) => { sent.push({ body: r.request().postDataJSON(), key: r.request().headers()["idempotency-key"] ?? "" }); n++; return n === 1 ? r.abort() : r.fulfill({ status: 201, json: bill() }); });
  await page.route("**/teams/t1/sales/docs/b1", (r) => r.fulfill({ json: bill() }));
  await page.goto("/app/purchase/new");
  await page.getByLabel("Vendor", { exact: true }).fill("surat");
  await page.getByRole("option", { name: /Surat Mills/ }).click();
  await page.getByLabel("Vendor bill number").fill("V-1");
  await page.getByLabel("Add item").fill("k-1");
  await page.getByRole("option", { name: /K-1 · S/ }).click();
  await page.getByLabel("Quantity of K1-S").fill("10");
  await expect(page.getByTestId("total")).toHaveText("5,600.00");
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
  await page.getByRole("button", { name: "Save bill" }).click();
  await expect(page.locator("p[role=alert]")).toContainText(/will not make a second bill/);
  await page.getByRole("button", { name: "Save bill" }).click();
  await expect(page).toHaveURL(/\/app\/sales\/b1$/);
  expect(kinds).toContain("vendor");
  expect(purchaseFlags).toContain("1");
  expect(sent[0]!.body).toMatchObject({ partyId: "v1", vendorBillNo: "V-1", godownId: "g1" });
  expect(sent[0]!.key).toBe(sent[1]!.key);
});

test("a bill page offers Debit note and links back to Purchase", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/sales/docs/b1", (r) => r.fulfill({ json: bill() }));
  await page.goto("/app/sales/b1");
  await expect(page.getByRole("heading", { name: /Purchase bill FT\/PB/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Debit note" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Purchase", exact: true }).first()).toBeVisible();
});

test("purchase list shows bills and switches to debit notes", async ({ page }) => {
  await boot(page);
  const kinds: string[] = [];
  await page.route("**/teams/t1/sales/docs?*", (r) => { kinds.push(new URL(r.request().url()).searchParams.get("kind") ?? ""); return r.fulfill({ json: { items: [bill()], nextCursor: null } }); });
  await page.goto("/app/purchase");
  await expect(page.getByRole("link", { name: "FT/PB/26-27/0001" })).toBeVisible();
  await page.getByRole("button", { name: "Debit notes" }).click();
  await expect.poll(() => kinds.at(-1)).toBe("debit_note");
});
