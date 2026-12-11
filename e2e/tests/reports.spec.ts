import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Home, Reports index, Receivable ageing, Sales by design and colour, Stock summary, Ledger. API mocked; figures are reconciled in apps/api/src/reports.int.test.ts.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const day = (i: number) => `2026-12-${String(i).padStart(2, "0")}`;
const dash = {
  salesToday: 126500, salesMonth: 900000, receivable: 334850, payable: 192400, cashAndBank: 2000, negativeStock: 0, invoicesToday: 7, receivableParties: 4, payableParties: 3, stockValue: 4862300,
  trend: Array.from({ length: 30 }, (_, i) => ({ date: day((i % 28) + 1), total: (i + 1) * 5000 })), topDesigns: [], overdue: { amount: 102800, parties: 3 }, dueWeek: { amount: 72000, bills: 1 },
  recent: [{ id: "i1", number: "INV-0451", party: "Shah Textile Traders", total: 38760, status: "due" }, { id: "i2", number: "INV-0450", party: "Rajesh Garments", total: 28640, status: "paid" }],
  low: [{ productId: "p1", name: "Rayon Crepe 44 inch", designNo: "RC", qty: 18, alertBelow: 80, thumbUrl: null, lqip: null }], lowCount: 5,
};
async function boot(page: Page, ch = false) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch, chManager: ch }] }));
}
const shot = async (page: Page, n: string) => { if (process.env.SHOTS) await page.screenshot({ path: `/private/tmp/claude-501/s/133161464381/scratchpad/mine/${n}.png`, fullPage: true }); };
const clean = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
};

test("home shows the four KPIs, quick actions, chart, attention, recent invoices and running low from real data", async ({ page }) => {
  await boot(page, true);
  const books: string[] = [];
  await page.route("**/teams/t1/reports/dashboard*", (r) => { books.push(new URL(r.request().url()).searchParams.get("book") ?? ""); return r.fulfill({ json: dash }); });
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByTestId("sales-today")).toHaveText("₹1,26,500");
  await expect(page.getByText("7 invoices")).toBeVisible();
  await expect(page.getByText("from 4 parties")).toBeVisible();
  await expect(page.getByText("to 3 vendors")).toBeVisible();
  await expect(page.getByTestId("stock-value")).toHaveText("₹48,62,300");
  await expect(page.getByText("at purchase cost")).toBeVisible();
  for (const q of ["New invoice", "Add product", "Receive money", "Print labels", "Add party", "Scan stock"]) await expect(page.getByRole("link", { name: q }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sales, last 7 days" })).toBeVisible();
  await expect(page.getByText("5 designs below minimum")).toBeVisible();
  await expect(page.getByText("₹1,02,800 is overdue")).toBeVisible();
  await expect(page.getByRole("cell", { name: "INV-0451" })).toBeVisible();
  await expect(page.getByText("Alert below 80")).toBeVisible();
  await expect(page.getByText("18 left")).toBeVisible();
  await shot(page, "Dashboard");
  await page.getByRole("button", { name: "CH", exact: true }).click();
  await expect.poll(() => books.at(-1)).toBe("ch");
  await clean(page);
});

test("a team without the CH right sees no Books switch", async ({ page }) => {
  await boot(page, false);
  await page.route("**/teams/t1/reports/dashboard*", (r) => r.fulfill({ json: dash }));
  await page.goto("/app");
  await expect(page.getByTestId("sales-today")).toBeVisible();
  await expect(page.getByRole("group", { name: "Books" })).toHaveCount(0);
});

test("reports index lists the design cards and searches them", async ({ page }) => {
  await boot(page);
  await page.goto("/app/reports");
  for (const h of ["Sales", "Purchase", "Stock", "Money", "Staff and agents"]) await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
  for (const l of ["Sales by design and color", "Stock summary", "Receivable ageing", "Payable ageing", "Profit and loss", "Agent commission"]) await expect(page.getByRole("link", { name: l })).toBeVisible();
  for (const l of ["Sales register", "Purchase register", "Stock ledger", "Roll register", "Slow moving stock", "Day book", "Cash and bank", "GSTR-1", "GSTR-3B", "HSN summary", "Input tax credit"]) await expect(page.getByRole("link", { name: l })).toHaveCount(0);
  await shot(page, "Reports");
  await page.getByLabel("Search reports").fill("ageing");
  await expect(page.getByRole("link", { name: "Receivable ageing" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Profit and loss" })).toHaveCount(0);
  await clean(page);
});

test("receivable ageing merges 0 to 30, totals, exports CSV and compares with last month", async ({ page }) => {
  await boot(page);
  const asOf: string[] = [];
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route("**/teams/t1/reports/ageing*", (r) => { asOf.push(new URL(r.request().url()).searchParams.get("asOf")!); return r.fulfill({ json: [
    { partyId: "a", name: "Mehta Fabrics", notDue: 100000, d1_30: 42500, d31_60: 42000, d61_90: 0, d90: 0, total: 184500 },
    { partyId: "b", name: "Sai Ready-made", notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90: 36800, total: 36800 }] }); });
  await page.goto("/app/reports/ageing");
  await expect(page.getByRole("heading", { name: "Receivable ageing" })).toBeVisible();
  for (const h of ["Party", "0 to 30 days", "31 to 60", "61 to 90", "Over 90", "Total"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "₹1,42,500" }).first()).toBeVisible();
  await expect(page.getByTestId("ageing-total")).toHaveText("₹2,21,300");
  await page.getByRole("button", { name: "Compare with last month" }).click();
  await expect(page.getByRole("columnheader", { name: "Last month" })).toBeVisible();
  expect(new Set(asOf).size).toBe(2);
  await page.getByRole("button", { name: "Export" }).click();
  await shot(page, "ReportAgeing-Export");
  for (const m of ["PDF", "CSV (opens in Excel)", "Email (opens your mail app)"]) await expect(page.getByRole("menuitem", { name: m })).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "CSV" }).click()]);
  const text = await (await import("node:fs/promises")).readFile((await dl.path())!, "utf8");
  expect(text.replace(/^\uFEFF/, "").split("\n")[0]).toBe("Party,0 to 30 days,31 to 60,61 to 90,Over 90,Total");
  await clean(page);
});

test("sales by design and color and stock summary show the design columns", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/masters/*", (r) => r.fulfill({ json: [{ id: "c1", name: "Cotton", sort: 0, archived: false }] }));
  await page.route("**/teams/t1/reports/sales-by-design-colour*", (r) => r.fulfill({ json: [{ designId: "d1", label: "CP · Cotton Poplin Dobby", colour: "Indigo", hex: "#3949AB", qty: 620, amount: 91760, share: 14 }] }));
  await page.route("**/teams/t1/reports/stock-by-category*", (r) => r.fulfill({ json: [{ category: "Cotton", onHand: 5120, value: 1240600, sold30: 2840, days: 54, unit: "Meter", unitCode: "MTR" }, { category: "Rayon", onHand: 3360, value: 672000, sold30: 1260, days: 80, unit: "Meter", unitCode: "MTR" }] }));
  await page.goto("/app/reports/design");
  for (const h of ["Design and color", "Qty", "Amount", "Share"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Cotton Poplin Dobby, Indigo/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: "14%" })).toBeVisible();
  await shot(page, "ReportDesign");
  await clean(page);
  await page.goto("/app/reports/stock");
  for (const h of ["Category", "On hand (m)", "Value", "Sold last 30 days (m)", "Days of stock"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "All categories" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "₹19,12,600" })).toBeVisible();
  await shot(page, "ReportStock");
  await clean(page);
});

test("ledger lists the accounts and the selected account's table", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/reports/ledger-totals*", (r) => r.fulfill({ json: { debtors: 334850, creditors: 192400, cash: 58300, bank: 742100, sales: 642300, purchases: 410000, expenses: 86400, gst: 14200 } }));
  await page.route("**/teams/t1/reports/ledger-group*", (r) => r.fulfill({ json: { head: ["Party", "Billed", "Received", "Balance"], rows: [{ label: "Mehta Fabrics", href: "/app/parties/a", vals: [244500, 60000, 184500] }] } }));
  await page.goto("/app/ledger");
  await expect(page.getByRole("heading", { name: "Ledger" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Customers \(debtors\)/ })).toContainText("₹3,34,850");
  await expect(page.getByRole("button", { name: /GST payable/ })).toContainText("₹14,200");
  await expect(page.getByRole("cell", { name: "₹1,84,500" })).toBeVisible();
  await shot(page, "Ledger");
  await clean(page);
});

test("ledger: a negative balance reads Cr, the rows add up to a total line, and the report has its own printed sheet", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/reports/ledger-totals*", (r) => r.fulfill({ json: { debtors: 1000, creditors: 0, cash: 0, bank: 0, sales: 0, purchases: 0, expenses: 0, gst: 0 } }));
  await page.route("**/teams/t1/reports/ledger-group*", (r) => r.fulfill({ json: { head: ["Party", "Billed", "Received", "Balance"], rows: [{ label: "Mehta Fabrics", vals: [1500, 500, 1000] }, { label: "Old Trader (archived)", vals: [100, 226, -126] }, { label: "Advances and over-payments not set against a bill", vals: [0, 0, 126], adj: true }] } }));
  await page.goto("/app/ledger");
  await expect(page.getByRole("cell", { name: "-₹126 Cr" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "Old Trader (archived)" }).first()).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { name: "Ledger: Customers (debtors)" })).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await clean(page);
});
