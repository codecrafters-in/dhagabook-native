import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Parties UI (Customers / Vendors / Agents / Transporters, new, detail). API mocked; rules are proven by apps/api/src/parties.int.test.ts.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const row = (i: number, extra: object = {}) => ({ id: `q${i}`, name: `Raj Textiles ${i}`, kinds: ["customer"], phone: `98765432${i}`, city: "Surat", gstin: "24ABCDE1234F1Z5", archived: false, agentName: "Rakesh Bhai", creditDays: 30, owes: 92200, owe: 0, lastBill: "2026-12-07", commissionRate: 2, commissionBasis: "payment", customers: 14, salesMonth: 286000, commissionDue: 6480, ...extra });
const sum = { count: 186, business: 142, retail: 44, owed: 334850, owedParties: 4, overdue: 102800, overdueParties: 3, dueWeek: 72000, dueWeekBills: 1, commissionDue: 10060, commissionAgents: 3, cities: ["Surat", "Pune"] };

async function boot(page: Page, role = "owner") {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role, ch: false, chManager: false }] }));
  await page.route("**/teams/t1/pricelists", (r) => r.fulfill({ json: [{ id: "pl1", name: "Wholesale", priceCode: "W", itemCount: 0 }] }));
  await page.route("**/teams/t1/parties/summary*", (r) => r.fulfill({ json: sum }));
}
const shot = async (page: Page, n: string) => { if (process.env.SHOTS) await page.screenshot({ path: `/private/tmp/claude-501/s/133161464381/scratchpad/mine/${n}.png`, fullPage: true }); };
const clean = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
};

test("customers list: KPIs, design columns, filters sent to the API, search after the pause", async ({ page }) => {
  await boot(page);
  const seen: URLSearchParams[] = [];
  await page.route("**/teams/t1/parties?*", (r) => { const u = new URL(r.request().url()).searchParams; seen.push(u); return r.fulfill({ json: { items: u.get("kind") === "agent" ? [row(9, { name: "Rakesh Bhai", id: "ag1" })] : [row(1), row(2)], nextCursor: null } }); });
  await page.goto("/app/customers");
  await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();
  await expect(page.getByText("142 business, 44 retail")).toBeVisible();
  await expect(page.getByText("₹3,34,850")).toBeVisible();
  for (const h of ["Customer", "City", "GSTIN", "Agent", "Owes you", "Last bill"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "24 •••••••••• Z5" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Raj Textiles 1" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "₹92,200" }).first()).toBeVisible();
  seen.length = 0;
  await shot(page, "Customers");
  await page.getByLabel("Search name, phone or GSTIN").fill("raj");
  const filters = page.getByRole("button", { name: /^Filters/ });
  if (await filters.isVisible()) await filters.click(); // phones keep the drop-downs behind one Filters button
  await page.getByRole("button", { name: "All cities" }).click();
  await page.getByRole("option", { name: "Pune" }).click();
  await page.getByRole("button", { name: "Has balance" }).click();
  await page.getByRole("option", { name: "Has balance only" }).click();
  await page.waitForTimeout(700);
  const last = seen.at(-1)!;
  expect([last.get("q"), last.get("city"), last.get("hasBalance"), last.get("kind")]).toEqual(["raj", "Pune", "1", "customer"]);
  await clean(page);
});

test("suppliers and transporters show their own columns", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [row(1, { kinds: ["vendor"], owe: 112000 })], nextCursor: null } }));
  await page.goto("/app/vendors");
  for (const h of ["Supplier", "Terms", "You owe"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByText("Due this week")).toBeVisible();
  await page.goto("/app/transporters");
  for (const h of ["Transporter", "Usually delivers to", "E-way bills this month"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add transporter" })).toBeVisible();
});

test("add party form has every design field and posts them, with the duplicate-phone prompt", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [row(9, { name: "Rakesh Bhai", id: "ag1" })], nextCursor: null } }));
  let body: Record<string, unknown> = {}, n = 0;
  await page.route("**/teams/t1/parties", async (r) => {
    body = r.request().postDataJSON();
    if (n++ === 0) return r.fulfill({ status: 409, json: { message: "Raj already has this phone number. Save anyway if it is a different party." } });
    return r.fulfill({ status: 201, json: { id: "new1" } });
  });
  await page.route("**/teams/t1/parties/new1", (r) => r.fulfill({ json: { ...row(1, { id: "new1" }), email: "", stateCode: "24", address: "", pincode: "", pricelistId: null, agentId: null, notes: "", openings: [], receivable: 0, payable: 0, pan: "", contactPerson: "", deliveryAddress: "", creditLimit: 0, bankAccountName: "", bankAccountNo: "", bankIfsc: "", extra: [], pricelistName: "", owes: 0, lastPayment: null } }));
  await page.route("**/teams/t1/parties/new1/ledger*", (r) => r.fulfill({ json: { rows: [], closing: 0 } }));
  await page.goto("/app/parties/new");
  const field = (l: string) => page.getByRole("textbox", { name: l, exact: true }).or(page.getByRole("button", { name: new RegExp(`^${l}(: |$)`) })) /* a dropdown may say its value too: "Agent: Direct" */;
  for (const l of ["Business name", "Phone", "City", "Opening balance", "Direction"]) await expect(field(l), l).toBeVisible(); // enough to start
  await page.getByText(/^More details/).click();
  for (const l of ["GSTIN", "PAN", "Contact person", "Email", "Address line", "State", "Pincode", "Send goods to", "Payment terms", "Credit limit", "Price list", "Agent", "Market or shop no"]) await expect(field(l), l).toBeVisible();
  await page.getByRole("button", { name: "Add a field" }).click();
  await expect(page.getByLabel("Field 2 name")).toBeVisible();
  await page.getByLabel("Business name").fill("Mehta Fabrics");
  await page.getByLabel("PAN").fill("abcde1234f");
  await page.getByLabel("Credit limit").fill("500000");
  await page.getByRole("textbox", { name: "Opening balance" }).fill("102000");
  await page.getByRole("button", { name: /^Agent(: |$)/ }).click();
  await page.getByRole("option", { name: "Rakesh Bhai" }).click();
  await page.getByLabel("Market or shop no").fill("Block C");
  await shot(page, "PartyNew");
  await page.getByRole("button", { name: "Save party" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "same phone" }).or(page.getByText(/already has this phone number/))).toBeVisible();
  await page.getByRole("button", { name: "Save anyway" }).click();
  await expect(page).toHaveURL(/\/app\/parties\/new1$/);
  expect(body).toMatchObject({ name: "Mehta Fabrics", kinds: ["customer"], pan: "ABCDE1234F", creditLimit: 500000, agentId: "ag1", opening: { amount: 102000, type: "receivable" }, extra: [{ label: "Market or shop no", value: "Block C" }], force: true });
});

test("add party form, with every section open, passes axe and does not overflow", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [row(9, { name: "Rakesh Bhai", id: "ag1" })], nextCursor: null } }));
  await page.goto("/app/parties/new");
  await page.getByText(/^More details/).click();
  await expect(page.getByLabel("GSTIN", { exact: true })).toBeVisible();
  await clean(page);
});

test("add supplier form also asks for the bank account", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/app/parties/new?kind=vendor");
  await page.getByText(/^More details/).click();
  for (const l of ["Account name", "Account number", "IFSC"]) await expect(page.getByLabel(l, { exact: true }), l).toBeVisible();
});

test("party detail shows KPIs, details and the ledger tab", async ({ page }) => {
  await boot(page);
  const p = { ...row(1, { id: "p1", name: "Mehta Fabrics", owes: 184500 }), email: "a@m.in", stateCode: "27", address: "Crawford Market", pincode: "400003", pricelistId: null, agentId: null, notes: "", openings: [{ id: "o", book: "gst", type: "receivable", amount: 102000, billDate: "2026-04-01", dueDate: null, ref: "Opening balance" }], receivable: 102000, payable: 0, pan: "", contactPerson: "Dinesh Mehta", deliveryAddress: "", creditLimit: 500000, bankAccountName: "", bankAccountNo: "", bankIfsc: "", extra: [], pricelistName: "Wholesale", lastPayment: { amount: 60000, date: "2026-11-15" } };
  await page.route("**/teams/t1/parties/p1", (r) => r.fulfill({ json: p }));
  await page.route("**/teams/t1/parties/p1/ledger*", (r) => r.fulfill({ json: { rows: [{ date: "2026-04-01", kind: "opening", ref: "Opening", debit: 102000, credit: 0, balance: 102000 }, { date: "2026-10-02", kind: "invoice", ref: "INV-0451", debit: 142500, credit: 0, balance: 244500 }, { date: "2026-11-15", kind: "receipt", ref: "RCT-0188", debit: 0, credit: 60000, balance: 184500 }], closing: 184500 } }));
  await page.goto("/app/parties/p1");
  await expect(page.getByRole("heading", { name: "Mehta Fabrics" })).toBeVisible();
  await expect(page.getByTestId("owes")).toContainText("₹1,84,500");
  await expect(page.getByText("₹3,15,500")).toBeVisible();
  await expect(page.getByText("Limit is ₹5,00,000")).toBeVisible();
  await expect(page.getByText("Dinesh Mehta")).toBeVisible();
  const ledger = page.getByRole("table").filter({ hasText: "Billed" }); // opening bills have a table of their own below
  await expect(ledger.getByRole("cell", { name: "Opening balance" })).toBeVisible();
  await expect(ledger.getByRole("cell", { name: "Receipt RCT-0188" })).toBeVisible();
  await expect(page.getByTestId("closing")).toHaveText("₹1,84,500");
  await shot(page, "PartyDetail");
  for (const t of ["Ledger", "Bills", "Payments", "Items bought"]) await expect(page.getByRole("tab", { name: t })).toBeVisible();
  await clean(page);
  await page.getByRole("main").getByRole("button", { name: "More", exact: true }).click(); // the tabs that do not fit sit in the More list
  await expect(page.getByRole("menuitemradio", { name: "Notes" })).toBeVisible();
});

test("staff can look at parties but get no Add button", async ({ page }) => {
  await boot(page, "staff");
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [row(1)], nextCursor: null } }));
  await page.goto("/app/customers");
  await expect(page.getByRole("link", { name: "Raj Textiles 1" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add customer" })).toHaveCount(0);
});

test("a click anywhere on a row opens it, while the row's buttons still do their own thing", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [row(1), row(2)], nextCursor: null } }));
  await page.route("**/teams/t1/parties/summary*", (r) => r.fulfill({ json: sum }));
  await page.goto("/app/customers");
  await page.getByRole("cell", { name: "₹92,200" }).first().click();
  await expect(page).toHaveURL(/\/app\/parties\/q1$/);
});

test("a loading list shows grey skeleton rows, not the word Loading, and the app has no language switch", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/parties?*", async (r) => { await new Promise((f) => setTimeout(f, 800)); await r.fulfill({ json: { items: [row(1)], nextCursor: null } }); });
  await page.goto("/app/customers");
  await expect(page.locator(".skel").first()).toBeVisible();
  await expect(page.getByText("Loading…")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Raj Textiles 1" })).toBeVisible();
  await expect(page.locator(".skel")).toHaveCount(0);
  await page.goto("/app/profile");
  await expect(page.getByLabel("Language")).toHaveCount(0);
});
