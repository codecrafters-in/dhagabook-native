import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { shot } from "./report";

const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
async function boot(page: Page) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "a@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch: false, chManager: false }] }));
}
const clean = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
};

test("reports hub: every tile opens its own page, and nothing points back at the hub", async ({ page }) => {
  await boot(page);
  await page.goto("/app/reports");
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
  const hrefs = await page.locator(".rp-tile").evaluateAll((a) => a.map((x) => (x as HTMLAnchorElement).getAttribute("href")));
  expect(hrefs.length).toBeGreaterThan(10);
  expect(hrefs.filter((h) => h === "/app/reports")).toEqual([]);
  expect(new Set(hrefs).size).toBe(hrefs.length);
  await expect(page.getByRole("link", { name: "Trial balance and balance sheet" })).toHaveAttribute("href", "/app/reports/trial-balance");
  await clean(page);
});

test("sales by party, sales by agent and purchase by supplier show rows, shares and a total", async ({ page }, info) => {
  await boot(page);
  await page.route("**/teams/t1/reports/sales-by?*", (r) => r.fulfill({ json: new URL(r.request().url()).searchParams.get("dim") === "agent" ? [{ label: "Direct (no agent)", qty: 40, amount: 80000 }, { label: "Ramesh Agent", qty: 20, amount: 20000 }] : [{ label: "Rajesh Garments", qty: 30, amount: 60000 }, { label: "Mira Fashion", qty: 30, amount: 40000 }] }));
  await page.route("**/teams/t1/reports/purchase-by-vendor?*", (r) => r.fulfill({ json: [{ label: "Navkar Mills", qty: 100, amount: 20000 }] }));
  await page.goto("/app/reports/sales-by?kind=party");
  await expect(page.getByRole("heading", { name: "Sales by party" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Rajesh Garments" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "60%" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "₹1,00,000" })).toBeVisible();
  await shot(page, info, "sales by party");
  await page.goto("/app/reports/sales-by?kind=agent");
  await expect(page.getByRole("cell", { name: "Direct (no agent)" })).toBeVisible();
  await page.goto("/app/reports/sales-by?kind=vendor");
  await expect(page.getByRole("heading", { name: "Purchase by supplier" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Navkar Mills" })).toBeVisible();
  await clean(page);
});

test("profit and loss shows sales, cost, expenses and the net", async ({ page }, info) => {
  await boot(page);
  await page.route("**/teams/t1/reports/profit-loss?*", (r) => r.fulfill({ json: { from: "2026-12-01", to: "2026-12-10", sales: 100000, cogs: 62000, grossProfit: 38000, expenses: [{ category: "Rent", amount: 12000 }, { category: "Salary", amount: 15000 }], expensesTotal: 27000, net: 11000 } }));
  await page.goto("/app/reports/profit-loss");
  await expect(page.getByTestId("net")).toHaveText("₹11,000");
  await expect(page.getByText("Rent", { exact: true })).toBeVisible();
  await expect(page.getByText("38% of sales")).toBeVisible();
  await shot(page, info, "profit and loss");
  await clean(page);
});
