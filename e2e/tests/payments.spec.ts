import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// S7 UI (S7-AT-04). API mocked; allocation and ledger maths are proven by the API integration tests.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const bill = (id: string, ref: string, date: string, outstanding: number) => ({ target: "opening", id, ref, date, due: date, outstanding });
const pay = (o: object = {}) => ({ id: "pm1", kind: "receipt", book: "gst", number: "FT/RC/0001", partyId: "p1", partyName: "Raj Textiles", accountId: "a1", amount: 5000, deduction: 0, deductionKind: "", advanceLeft: 0, date: "2026-12-07", note: "", status: "confirmed", cancelReason: "", allocations: [{ target: "opening", id: "b1", ref: "B-2000", amount: 2000 }], ...o });

async function boot(page: Page, ch = false) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch, chManager: ch }] }));
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [{ id: "p1", name: "Raj Textiles", kinds: ["customer"], phone: "9", city: "Surat", gstin: "", archived: false }] }));
  await page.route("**/teams/t1/accounts/balances", (r) => r.fulfill({ json: [{ id: "a1", name: "Cash", kind: "cash", book: "gst", balance: 1000 }, { id: "a2", name: "CH cash", kind: "cash", book: "ch", balance: 500 }] }));
  await page.route("**/teams/t1/parties/p1/open-bills*", (r) => r.fulfill({ json: [bill("b1", "B-2000", "2026-01-01", 2000), bill("b2", "B-1500", "2026-02-01", 1500), bill("b3", "B-3000", "2026-03-01", 3000)] }));
}

test("receive payment previews oldest-first application and keeps leftover as advance", async ({ page }) => {
  await boot(page);
  await page.goto("/app/payments/new?kind=receipt");
  await page.getByLabel("Customer").fill("raj");
  await page.getByRole("option", { name: /Raj Textiles/ }).click();
  await page.getByLabel("Amount received").fill("5000");
  const rows = page.getByRole("table", { name: "How it will be applied" }).locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("2,000.00");
  await expect(rows.nth(2)).toContainText("1,500.00");
  await page.getByLabel("Amount received").fill("7000");
  await expect(page.getByText("Advance (kept for later)")).toBeVisible();
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
});

test("a deduction asks what it is and is sent with its kind; a retry sends the same Idempotency-Key", async ({ page }) => {
  await boot(page);
  const sent: { body: Record<string, unknown>; key: string }[] = []; let n = 0;
  await page.route("**/teams/t1/payments", (r) => { if (r.request().method() !== "POST") return r.fallback(); sent.push({ body: r.request().postDataJSON(), key: r.request().headers()["idempotency-key"] ?? "" }); n++; return n === 1 ? r.abort() : r.fulfill({ status: 201, json: pay() }); });
  await page.route("**/teams/t1/payments/pm1", (r) => r.fulfill({ json: pay() }));
  await page.goto("/app/payments/new?kind=receipt");
  await page.getByLabel("Customer").fill("raj");
  await page.getByRole("option", { name: /Raj Textiles/ }).click();
  await page.getByLabel("Amount received").fill("950");
  await page.getByLabel("Deduction").fill("50");
  await page.getByLabel("Kind").selectOption("kasar");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("p[role=alert]")).toContainText(/will not record the payment twice/);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/app\/payments\/pm1$/);
  expect(sent[0]!.body).toMatchObject({ amount: 950, deduction: 50, deductionKind: "kasar", book: "gst" });
  expect(sent[0]!.key).toBe(sent[1]!.key);
});

test("a clerk without CH is not offered the CH book", async ({ page }) => {
  await boot(page, false);
  await page.goto("/app/payments/new?kind=receipt");
  await expect(page.getByLabel("Customer")).toBeVisible();
  await expect(page.getByLabel("Book")).toHaveCount(0);
});

test("ledger shows running balance and the closing line", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/parties/p1/ledger*", (r) => r.fulfill({ json: { rows: [{ date: "2026-01-01", kind: "opening", ref: "B-1000", debit: 1000, credit: 0, balance: 1000 }, { date: "2026-01-05", kind: "receipt", ref: "FT/RC/0001", debit: 0, credit: 950, balance: 50 }, { date: "2026-01-05", kind: "kasar", ref: "FT/RC/0001", debit: 0, credit: 50, balance: 0 }], closing: 0 } }));
  await page.goto("/app/parties/p1/ledger");
  await expect(page.getByText("kasar")).toBeVisible();
  await expect(page.getByTestId("closing")).toHaveText("0.00");
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});

test("payment view: cancel needs a reason and shows a refusal", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/payments/pm1", (r) => r.fulfill({ json: pay() }));
  await page.route("**/teams/t1/payments/pm1/cancel", (r) => r.fulfill({ status: 403, json: { statusCode: 403, message: "Only a CH manager can cancel a CH payment" } }));
  await page.goto("/app/payments/pm1");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByLabel("Reason").fill("entered twice");
  await page.getByRole("button", { name: "Confirm cancel" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Only a CH manager");
});

test("day book lists movements and totals", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/reports/daybook*", (r) => r.fulfill({ json: { rows: [{ date: "2026-12-07", kind: "receipt", ref: "FT/RC/0001", party: "Raj", account: "Cash", accountId: "a1", inAmt: 400, outAmt: 0, book: "gst" }, { date: "2026-12-07", kind: "expense", ref: "Tea", party: "", account: "Cash", accountId: "a1", inAmt: 0, outAmt: 60, book: "gst" }], totalIn: 400, totalOut: 60 } }));
  await page.goto("/app/daybook");
  await expect(page.getByTestId("total-in")).toHaveText("400.00");
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
});
