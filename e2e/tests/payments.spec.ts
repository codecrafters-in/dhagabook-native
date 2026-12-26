import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

// Payments, expenses, day book, cash and bank. API mocked; allocation and ledger maths are proven by the API integration tests.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const bill = (id: string, ref: string, date: string, outstanding: number) => ({ target: "opening", id, ref, date, due: date, outstanding });
const item = { id: "pm1", kind: "receipt", book: "gst", number: "RCT-0191", partyId: "p1", partyName: "Rajesh Garments", amount: 28640, deduction: 0, date: "2026-12-07", status: "confirmed", mode: "upi", reference: "", against: "INV-0450", chequeStatus: null, accountName: "Cash" };
const acc = (id: string, name: string, kind: string, balance: number, last4 = "") => ({ id, name, kind, book: "gst", balance, last4, note: "", lastMatchedAt: null });

async function boot(page: Page) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch: false, chManager: false }] }));
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [{ id: "p1", name: "Raj Textiles", kinds: ["customer"], phone: "9", city: "Surat", gstin: "", archived: false }] }));
  await page.route("**/teams/t1/accounts/balances", (r) => r.fulfill({ json: [acc("a1", "Cash", "cash", 58300), acc("a2", "State Bank", "bank", 592100, "4417")] }));
  await page.route("**/teams/t1/parties/p1/open-bills*", (r) => r.fulfill({ json: [bill("b1", "B-2000", "2026-01-01", 2000), bill("b2", "B-1500", "2026-02-01", 1500), bill("b3", "B-3000", "2026-03-01", 3000)] }));
  await page.route("**/teams/t1/payments-summary*", (r) => r.fulfill({ json: { received: 307450, receivedCount: 26, paid: 186200, paidCount: 9, chequesPending: 42000, chequesPendingCount: 1 } }));
  await page.route("**/teams/t1/payments?*", (r) => (r.request().method() === "GET" ? r.fulfill({ json: { items: [item], nextCursor: null } }) : r.fallback()));
}
/** The app's own dropdown: a button named by its label ("Mode", or "Mode: Cash" with what is chosen) opens a list of options. */
const choose = async (scope: Page | Locator, label: string, option: string | RegExp) => {
  await scope.getByRole("button", { name: new RegExp(`^${label}(:|$)`) }).click();
  await scope.getByRole("listbox", { name: label, exact: true }).getByRole("option", { name: option, exact: true }).click();
};
const clean = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
};

test("payments list shows cards and rows; receive payment previews oldest-first and keeps leftover as advance", async ({ page }) => {
  await boot(page);
  await page.goto("/app/payments");
  await expect(page.getByText("₹3,07,450")).toBeVisible();
  await expect(page.getByRole("cell", { name: /RCT-0191/ }).first()).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: "Receive payment" }).click();
  await page.getByRole("combobox", { name: "Party" }).fill("raj");
  await page.getByRole("option", { name: /Raj Textiles/ }).click();
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("6500"); // starts as all that is owed
  await page.getByLabel("Amount", { exact: true }).fill("5000");
  const rows = page.getByRole("dialog").locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("₹2,000");
  await expect(rows.nth(2)).toContainText("₹1,500");
  await page.getByLabel("Amount", { exact: true }).fill("7000");
  await expect(page.getByText("Advance (kept for later)")).toBeVisible();
  await clean(page);
});

test("a deduction is sent with its kind and mode; a retry sends the same Idempotency-Key", async ({ page }) => {
  await boot(page);
  const sent: { body: Record<string, unknown>; key: string }[] = []; let n = 0;
  await page.route("**/teams/t1/payments", (r) => { if (r.request().method() !== "POST") return r.fallback(); sent.push({ body: r.request().postDataJSON(), key: r.request().headers()["idempotency-key"] ?? "" }); n++; return n === 1 ? r.abort() : r.fulfill({ status: 201, json: { ...item, allocations: [] } }); });
  await page.goto("/app/payments/new");
  await page.getByRole("combobox", { name: "Party" }).fill("raj");
  await page.getByRole("option", { name: /Raj Textiles/ }).click();
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("6500");
  await page.getByLabel("Amount", { exact: true }).fill("950");
  await choose(page.getByRole("dialog"), "Mode", "UPI");
  await page.getByLabel(/Add a deduction/).check();
  await page.getByRole("spinbutton", { name: "Deduction" }).fill("50");
  await choose(page.getByRole("dialog"), "Kind", "kasar");
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /will not record the payment twice/ })).toBeVisible();
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(sent[0]!.body).toMatchObject({ amount: 950, deduction: 50, deductionKind: "kasar", mode: "upi", book: "gst" });
  expect(sent[0]!.key).toBe(sent[1]!.key);
});

test("expenses list with cards and add expense", async ({ page }) => {
  await boot(page);
  let body: Record<string, unknown> = {};
  await page.route("**/teams/t1/expenses-report*", (r) => r.fulfill({ json: { items: [{ id: "e1", book: "gst", date: "2026-12-06", category: "Transport", paidTo: "Shree Roadlines", mode: "cash", note: "Freight", amount: 3200, accountName: "Cash" }], total: 86400, count: 24, biggest: { category: "Wages", amount: 48000 }, categories: ["Transport"] } }));
  await page.route("**/teams/t1/expenses", (r) => { body = r.request().postDataJSON(); return r.fulfill({ status: 201, json: [] }); });
  await page.goto("/app/expenses");
  await expect(page.getByText("₹86,400")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Shree Roadlines", exact: true })).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: "Add expense" }).click();
  const dlg = page.getByRole("dialog", { name: "Add expense" });
  await dlg.getByLabel("Amount").fill("500");
  await dlg.getByRole("button", { name: "Save expense" }).click();
  await expect(dlg.getByRole("alert")).toHaveText("Choose or type what the money was spent on"); // never guessed
  await dlg.getByLabel("Type").fill("Rent");
  await dlg.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(body).toMatchObject({ amount: 500, category: "Rent", mode: "cash" });
});

test("day book lists the day's entries with totals", async ({ page }, info) => {
  await boot(page);
  await page.route("**/teams/t1/reports/day-book*", (r) => r.fulfill({ json: { rows: [
    { time: "10:42", date: "2026-12-07", kind: "invoice", type: "Sale", ref: "INV-0449", party: "Cash sale", inAmt: 3250, outAmt: 0, book: "gst", docId: "x" },
    { time: "14:05", date: "2026-12-07", kind: "bill", type: "Purchase", ref: "BL-0188", party: "Navkar Mills", inAmt: 0, outAmt: 112000, book: "gst", docId: "y" }], totalIn: 3250, totalOut: 112000 } }));
  await page.goto("/app/day-book");
  if (info.project.name === "phone") { // on a phone each entry is a line with its signed amount, not a table row
    await expect(page.locator(".mrow").filter({ hasText: "INV-0449" })).toContainText("+ ₹3,250");
    await expect(page.locator(".mrow").filter({ hasText: "BL-0188" })).toContainText("- ₹1,12,000");
  } else {
    await expect(page.getByRole("cell", { name: "INV-0449", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₹1,12,000", exact: true }).last()).toBeVisible();
  }
  await clean(page);
});

test("cash and bank shows balances and matches a bank entry to a payment", async ({ page }) => {
  await boot(page);
  let matched: Record<string, unknown> = {};
  await page.route("**/teams/t1/bank-entries?*", (r) => r.fulfill({ json: [{ id: "be1", accountId: "a2", date: "2026-12-07", text: "UPI/Rajesh Garments", amount: 28640, matched: false, matchRef: "", candidates: [{ kind: "payment", id: "pm1", ref: "RCT-0191" }] }] }));
  await page.route("**/teams/t1/bank-entries/be1/match", (r) => { matched = r.request().postDataJSON(); return r.fulfill({ json: [] }); });
  await page.goto("/app/cash-bank");
  await expect(page.getByText("₹5,92,100").first()).toBeVisible();
  await expect(page.getByText("State Bank •••• 4417").first()).toBeVisible();
  await clean(page);
  let asked = "";
  page.once("dialog", (d) => { asked = d.message(); void d.accept(); });
  await page.getByLabel("Match UPI/Rajesh Garments").selectOption("pm1");
  await expect.poll(() => matched).toMatchObject({ to: "payment", id: "pm1" });
  expect(asked).toContain('Match "UPI/Rajesh Garments" with RCT-0191?');
});

test("delete expense asks in a designed box, not the browser popup", async ({ page }) => {
  await boot(page);
  let gone = false;
  await page.route("**/teams/t1/expenses-report*", (r) => r.fulfill({ json: { items: [{ id: "e1", book: "gst", date: "2026-12-06", category: "Transport", paidTo: "Shree Roadlines", mode: "cash", note: "Freight", amount: 3200, accountName: "Cash" }], total: 3200, count: 1, biggest: { category: "Transport", amount: 3200 }, categories: ["Transport"] } }));
  await page.route("**/teams/t1/expenses/e1", (r) => { gone = true; return r.fulfill({ status: 204, body: "" }); });
  await page.goto("/app/expenses");
  await page.getByRole("button", { name: "Row actions" }).first().click();
  await page.getByRole("menuitem", { name: "Delete expense" }).click();
  const dlg = page.getByRole("dialog", { name: "Delete this expense?" });
  await expect(dlg).toContainText("Transport expense of ₹3,200");
  await dlg.getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => gone).toBe(true);
});
